import { backendClient } from "@/integrations/backend/databaseClient";
import { isBankPixPayloadForAmount } from "@/lib/pix";
import { normalizeOfficialBanking } from "@/lib/bankCodes";

export type MercadoPagoGuideCharge = {
  ok: boolean;
  environment: "test" | "production";
  orderId?: string;
  paymentMethod?: "boleto" | "pix";
  qrCode?: string;
  paymentId?: string;
  externalReference?: string;
  status?: string;
  statusDetail?: string;
  amount?: string;
  ticketUrl?: string;
  barcodeContent?: string;
  digitableLine?: string;
  financialInstitution?: string;
  authenticatedAt?: string;
  error?: string;
  errorCode?: string;
  errorDetails?: string[];
};

export type QaPixCharge = {
  ok: boolean;
  sandboxOnly: true;
  environment?: "test";
  orderId?: string;
  paymentId?: string;
  qrCode?: string;
  status?: string;
  error?: string;
};

/** The browser NEVER receives Access Tokens or a raw municipal PIX key. */
export async function requestQaPixCharge(input: {
  municipalityId: string; guideCode: string; action: "issue" | "get";
}): Promise<QaPixCharge> {
  if (import.meta.env.VITE_SIGAPRO_NEON_ISOLATED !== "true")
    throw new Error("PIX de homologação indisponível fora do ambiente isolado.");
  const sessionResult=await backendClient.auth.getSession();
  const session=sessionResult?.data?.session;
  const token=session?.access_token || session?.accessToken || session?.token || "";
  if(!token) throw new Error("Entre novamente para autenticar o teste PIX.");
  const response=await fetch("/api/qa/mercadopago/guide-pix",{
    method:"POST",
    headers:{Accept:"application/json","Content-Type":"application/json",Authorization:`Bearer ${token}`},
    body:JSON.stringify(input),
  });
  const result=(await response.json().catch(()=>null)) as QaPixCharge | null;
  if(!response.ok || !result?.ok || !result.sandboxOnly){
    if (input.action==="get" && result?.error?.includes("ainda não emitido"))
      return {ok:false,sandboxOnly:true};
    throw new Error(result?.error||"Não foi possível consultar o PIX de teste.");
  }
  return result;
}

/** Reconciliation is not a fake payment confirmation: the server requires
 * an authenticated municipal guide, an archived original DAM, a previously
 * HMAC-verified bank notification and a fresh provider GET with exact values.
 * This never issues a new PIX order.
 */
export async function reconcileQaPixAfterPdf(input: {
 municipalityId:string;guideCode:string;
}):Promise<{code:string;settled:boolean}>{
 if(import.meta.env.VITE_SIGAPRO_NEON_ISOLATED!=="true")
   throw Error("Conciliação QA indisponível fora do ambiente isolado.");
 const sessionResult=await backendClient.auth.getSession();
 const session=sessionResult?.data?.session;
 const token=session?.access_token||session?.accessToken||session?.token||"";
 if(!token)throw Error("Entre novamente para conferir a conciliação do banco.");
 const resp=await fetch("/api/mercadopago?action=qa-webhook&mode=post-archive-reconcile",{
   method:"POST",
   headers:{Accept:"application/json","Content-Type":"application/json",Authorization:"Bearer "+token},
   body:JSON.stringify(input),
   cache:"no-store",
 });
 const data=await resp.json().catch(()=>({})) as {
   code?:string;automaticallySettled?:boolean;ok?:boolean;
 };
 if(resp.status===409 && data.code==="SIGNED_BANK_EVENT_REQUIRED")
   return {code:"SIGNED_BANK_EVENT_REQUIRED",settled:false};
 if(!resp.ok)throw Error(
   data.code==="IMMUTABLE_ORIGINAL_REQUIRED"
     ? "O PDF original da guia ainda não está arquivado com integridade."
     : "Conciliação bancária não confirmada: "+String(data.code||resp.status),
 );
 return {code:String(data.code||"manual_review"),settled:data.automaticallySettled===true};
}

/** Explicit post-archive reconciliation; never creates another bank order.
 * Only the production worker may settle, after signed bank evidence + GET. */
export async function reconcileProductionAfterPdf(input:{municipalityId:string;guideCode:string}):Promise<{code:string;settled:boolean}>{
 if(import.meta.env.VITE_SIGAPRO_NEON_ISOLATED==="true")throw Error("Conciliação de produção indisponível na homologação.");
 const sessionResult=await backendClient.auth.getSession();
 const session=sessionResult?.data?.session;
 const token=session?.access_token||session?.accessToken||session?.token||"";
 if(!token)throw Error("Entre novamente para consultar a compensação.");
 const response=await fetch("/api/mercadopago-webhook?mode=post-archive-reconcile",{
   method:"POST",headers:{Accept:"application/json","Content-Type":"application/json",Authorization:"Bearer "+token},
   body:JSON.stringify(input),cache:"no-store",signal:AbortSignal.timeout(25000),
 });
 const result=await response.json().catch(()=>null) as {ok?:boolean;code?:string;status?:string;settled?:boolean}|null;
 if(response.status===409&&result?.code==="SIGNED_BANK_EVENT_REQUIRED")return {code:"SIGNED_BANK_EVENT_REQUIRED",settled:false};
 if(!response.ok||result?.ok!==true||typeof result.status!=="string"||typeof result.settled!=="boolean")
   throw Error("A compensação ainda não foi confirmada pelo servidor. Consulte novamente sem emitir outra cobrança.");
 return {code:result.status,settled:result.settled===true};
}

/** Collected explicitly by the payer; never cache or log these private fields. */
export type BoletoPayerForm = {
  email:string;
  street_name:string;
  street_number:string;
  zip_code:string;
  neighborhood:string;
  city:string;
  state:string;
};

export type BoletoPayerContext = {payerName:string;contact:Partial<BoletoPayerForm>};
export async function readBoletoPayerContext(municipalityId:string,guideCode:string):Promise<BoletoPayerContext>{
  if(!backendClient||!municipalityId||!guideCode)throw Error("Não foi possível identificar a guia.");
  const {data,error}=await backendClient.rpc("get_payment_guide_payer_v251",{_municipality_id:municipalityId,_guide_code:guideCode});
  if(error||!data?.payerName||!data?.contact)throw Error(error?.message||"Cadastro do titular indisponível.");
  if(data.bankReady!==true)throw Error("A Prefeitura ainda não habilitou a arrecadação bancária oficial. A prévia da guia está disponível e o processo foi preservado. Aguarde a configuração pelo setor responsável; não é necessário preencher dados de pagamento agora.");
  const raw=data.contact as Record<string,unknown>;
  const contact:Partial<BoletoPayerForm>={};
  for(const key of ["email","street_name","street_number","zip_code","neighborhood","city","state"] as const)
    if(typeof raw[key]==="string")contact[key]=String(raw[key]).trim();
  return {payerName:String(data.payerName),contact};
}

export type MercadoPagoGuideChargeInput = {
  municipalityId?: string | null;
  guideCode: string;
  amount: number;
  dueDate?: string;
  description?: string;
  payer?: BoletoPayerForm;
  paymentMethod?: "boleto" | "pix";
};

function cacheKey(input: MercadoPagoGuideChargeInput) {
  return [
    "sigapro",
    "mercadopago",
    "guide-v5",
    input.municipalityId || "fallback",
    input.guideCode,
    Number(input.amount || 0).toFixed(2),
    input.dueDate || "",
  ].join(":");
}

function readCachedCharge(input: MercadoPagoGuideChargeInput) {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(cacheKey(input));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MercadoPagoGuideCharge;
    const lineDigits = String(parsed?.digitableLine || "").replace(/\D/g, "");
    const barcodeDigits = String(parsed?.barcodeContent || "").replace(/\D/g, "");
    const validLine = lineDigits.length === 47 || lineDigits.length === 48;
    const validBarcode =
      barcodeDigits.length >= 40 &&
      barcodeDigits.length <= 48 &&
      barcodeDigits.length % 2 === 0;
    return parsed?.ok && validLine && validBarcode ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedCharge(
  input: MercadoPagoGuideChargeInput,
  charge: MercadoPagoGuideCharge,
) {
  if (typeof window === "undefined" || !charge.ok) return;
  try {
    window.sessionStorage.setItem(cacheKey(input), JSON.stringify(charge));
  } catch {
    // Cache é apenas conveniência local; a guia continua funcionando sem ele.
  }
}

async function refreshMercadoPagoGuideCharge(
  input: MercadoPagoGuideChargeInput,
  cached: MercadoPagoGuideCharge,
) {
  if (!cached.orderId) return cached;

  let authorization = "";
  try {
    const sessionResult = await backendClient?.auth?.getSession?.();
    const session = sessionResult?.data?.session ?? null;
    authorization =
      session?.access_token ||
      session?.accessToken ||
      session?.token ||
      "";
  } catch {
    authorization = "";
  }

  try {
    const response = await fetch("/api/mercadopago/guide-status", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(authorization ? { Authorization: `Bearer ${authorization}` } : {}),
      },
      body: JSON.stringify({
        municipalityId: input.municipalityId,
        orderId: cached.orderId,
        guideCode: input.guideCode,
        amount: input.amount,
      }),
    });
    const payload = (await response.json().catch(() => null)) as MercadoPagoGuideCharge | null;
    if (!response.ok || !payload?.ok) return cached;
    writeCachedCharge(input, payload);
    return payload;
  } catch {
    return cached;
  }
}

export async function ensureMercadoPagoGuideCharge(
  input: MercadoPagoGuideChargeInput,
  options?: { isolatedSandboxOnly?: boolean },
): Promise<MercadoPagoGuideCharge> {
  // Always resolve the canonical Neon record. Browser storage is not proof
  // of persistence and must never bypass a paid/original-guide check.

  if (!input.municipalityId?.trim() || !input.guideCode.trim()) {
    throw new Error("Confirme a prefeitura e a guia antes de emitir o boleto.");
  }
  const sessionResult = await backendClient?.auth?.getSession?.().catch(() => null);
  const session = sessionResult?.data?.session;
  const authorization = session?.access_token || session?.accessToken || session?.token;
  if (sessionResult?.error || typeof authorization !== "string" || !authorization.trim()) {
    throw new Error("Sessão não confirmada. Entre novamente antes de emitir o boleto.");
  }

  const response = await fetch(
    options?.isolatedSandboxOnly
      ? "/api/qa/mercadopago/guide-boleto"
      : "/api/mercadopago/guide-boleto", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${authorization}`,
    },
    body: JSON.stringify(input),
  });

  const payload = (await response.json().catch(() => null)) as MercadoPagoGuideCharge | null;
  if (!payload) {
    throw new Error(`Resposta inválida do Mercado Pago (HTTP ${response.status}).`);
  }
  if (!response.ok || !payload.ok) {
    throw new Error(payload.error || "Mercado Pago recusou a cobrança da guia.");
  }
  if(input.paymentMethod==="pix"){
    if(payload.environment!=="production" || payload.paymentMethod!=="pix" || !payload.orderId || !payload.paymentId ||
      payload.externalReference!==input.guideCode || Number(payload.amount)!==input.amount ||
      !isBankPixPayloadForAmount(payload.qrCode,Math.round(input.amount*100)))
      throw Error("O banco ainda não confirmou o Pix da guia original. Consulte a mesma cobrança.");
    return payload;
  }
  const banking = normalizeOfficialBanking(payload.barcodeContent, payload.digitableLine);
  if (!banking.barcode || !banking.digitableLine) {
    throw new Error(
      "Mercado Pago criou a cobrança, mas não retornou linha digitável e código de barras completos.",
    );
  }

  payload.barcodeContent = banking.barcode;
  payload.digitableLine = banking.digitableLine;

  writeCachedCharge(input, payload);
  return payload;
}

/** Refresh an incomplete registered order without creating another charge. */
export async function recoverRegisteredGuideCharge(input:{municipalityId:string;guideCode:string;orderId:string;amount:number}){
  const session=(await backendClient.auth.getSession())?.data?.session;
  const token=session?.access_token||session?.accessToken||session?.token;
  if(!token)throw Error("Entre novamente para consultar a cobrança registrada.");
  const response=await fetch("/api/mercadopago/guide-status",{method:"POST",cache:"no-store",
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(input)});
  const result=await response.json().catch(()=>null) as MercadoPagoGuideCharge|null;
  if(!response.ok||!result?.ok||result.environment!=="production"||result.orderId!==input.orderId||
    result.externalReference!==input.guideCode||Number(result.amount)!==input.amount)
    throw Error(result?.error||"A cobrança permanece em conferência no banco. Não emita outra guia.");
  return result;
}

/** Consults the previous real provider order; never creates a new charge. */
export async function reviewBankAttempt(input:{municipalityId:string;guideCode:string}):Promise<{outcome:"released"|"registered";message:string}>{
 const session=(await backendClient.auth.getSession())?.data?.session;
 const token=session?.access_token||session?.accessToken||session?.token;
 if(!token)throw Error("Entre novamente para conferir a tentativa bancária.");
 const response=await fetch("/api/mercadopago?action=guide-attempt-review",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(input)});
 const result=await response.json().catch(()=>null) as {ok?:boolean;outcome?:"released"|"registered";message?:string;error?:string}|null;
 if(!response.ok||result?.ok!==true||!result.outcome||!result.message)throw Error(result?.error||"A tentativa permanece em conferência. Nenhuma nova cobrança foi criada.");
 return {outcome:result.outcome,message:result.message};
}
