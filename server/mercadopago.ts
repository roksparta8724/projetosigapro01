import {exactProviderCents,isProviderId,parseMercadoPagoMethods,assertProviderBoletoAmount} from "./bank-provider-contract.js";
import {readBankJson} from "./bank-json-response.js";
import { isPersistedGuideSettled } from "./guide-settlement.js";
import { createHash } from "node:crypto";
import {callDataApiRpc, type ApiReq} from "./municipal-storage.js";
import { resolveMercadoPagoMunicipalAccessToken } from "./municipal-payment.js";
import { assertBankChargeAttestationReady, assertGuideProviderSyncAccess, assertGuideProviderWriteAccess, persistGuideCharge, readStoredGuide, storedGuideCharge } from "./guide-persistence.js";
import { isValidPixPayload, isBankPixPayloadForAmount } from "../src/lib/pix.js";
import { normalizeOfficialBanking } from "../src/lib/bankCodes.js";
import { buildProductionBoletoPayer, buildProductionPixPayer, assertProductionBankIssueAllowed } from "./mercadopago-payer.js";
import {bankFailureCodes,describeBankFailure} from "./bank-attempt-recovery.js";
import {assertIsolatedQaBankRuntime} from "./qa-hosted-bank-guard.js";
type MercadoPagoEnvironment = "test" | "production";

export type MercadoPagoConnectionCheck = {
  ok: boolean;
  configured: boolean;
  environment: MercadoPagoEnvironment;
  boletoAvailable: boolean;
  pixAvailable: boolean;
  availableMethods: Array<{
    id: string;
    name: string;
    type: string;
  }>;
  error?: string;
  errorCode?: string;
  errorDetails?: string[];
};

function cleanEnv(value: unknown) {
  return typeof value === "string"
    ? value.trim().replace(/^['"]|['"]$/g, "").trim()
    : "";
}

export function getMercadoPagoEnvironment(): MercadoPagoEnvironment {
  return cleanEnv(process.env.MERCADOPAGO_ENV).toLowerCase() === "production"
    ? "production"
    : "test";
}

export function getMercadoPagoAccessToken() {
  const environment = getMercadoPagoEnvironment();
  if (environment === "production") {
    return cleanEnv(process.env.MERCADOPAGO_ACCESS_TOKEN_PROD);
  }
  return cleanEnv(process.env.MERCADOPAGO_ACCESS_TOKEN_TEST);
}

export async function checkMercadoPagoConnection(
  req?: ApiReq,
  municipalityId?: string | null,
): Promise<MercadoPagoConnectionCheck> {
  let resolved: { token: string; environment: MercadoPagoEnvironment };
  try {
    resolved = req
      ? await resolveMercadoPagoMunicipalAccessToken(req, municipalityId)
      : {
          token: getMercadoPagoAccessToken(),
          environment: getMercadoPagoEnvironment(),
        };
  } catch (error) {
    // Health checks must report a missing municipal provider, not crash or
    // query a globally configured Mercado Pago account.
    return {
      ok: false,
      configured: false,
      environment: "test",
      boletoAvailable: false,
      pixAvailable: false,
      availableMethods: [],
      error: error instanceof Error ? error.message : "Conexão municipal indisponível.",
    };
  }
  const environment: MercadoPagoEnvironment = resolved.environment === "production" ? "production" : "test";
  const token = resolved.token;

  if (!token) {
    return {
      ok: false,
      configured: false,
      environment,
      boletoAvailable: false,
      pixAvailable: false,
      availableMethods: [],
      error:
        environment === "production"
          ? "Access Token de produção não configurado."
          : "Access Token de teste não configurado.",
    };
  }

  try {
    const response = await fetch("https://api.mercadopago.com/v1/payment_methods", {
      method: "GET",
      redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    const payload = await readBankJson(response).catch(() => null);

    if (!response.ok) {
      const message =
        payload && typeof payload === "object"
          ? String(
              (payload as Record<string, unknown>).message ||
                (payload as Record<string, unknown>).error ||
                `HTTP ${response.status}`,
            )
          : `HTTP ${response.status}`;

      return {
        ok: false,
        configured: true,
        environment,
        boletoAvailable: false,
        pixAvailable: false,
        availableMethods: [],
        error: `Mercado Pago recusou a credencial: ${message}`,
      };
    }

    const {methods,boletoAvailable,pixAvailable}=parseMercadoPagoMethods(payload);
    const availableMethods=methods.slice(0,80);
    if(!boletoAvailable&&!pixAvailable)return {
      ok:false,configured:true,environment,boletoAvailable,pixAvailable,availableMethods,
      error:"Nenhum meio de arrecadação suportado foi confirmado pelo provedor.",
    };

    return {
      ok: true,
      configured: true,
      environment,
      boletoAvailable,
      pixAvailable,
      availableMethods,
    };
  } catch (error) {
    return {
      ok: false,
      configured: true,
      environment,
      boletoAvailable: false,
      pixAvailable: false,
      availableMethods: [],
      error:
        error instanceof Error
          ? `Falha de rede ao consultar o Mercado Pago: ${error.message}`
          : "Falha de rede ao consultar o Mercado Pago.",
    };
  }
}


export type MercadoPagoGuideBoletoInput = {
  municipalityId?: string;
  guideCode: string;
  amount: number;
  dueDate?: string;
  description?: string;
  payer?: unknown;
  paymentMethod?: "boleto" | "pix";
};

export type MercadoPagoGuideBoletoResult = {
  ok: boolean;
  environment: MercadoPagoEnvironment;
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

function stableUuidFromText(value: string) {
  const hex = createHash("sha256").update(value).digest("hex").slice(0, 32).split("");
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const normalized = hex.join("");
  return [
    normalized.slice(0, 8),
    normalized.slice(8, 12),
    normalized.slice(12, 16),
    normalized.slice(16, 20),
    normalized.slice(20, 32),
  ].join("-");
}

function normalizeGuideCode(value: unknown) {
  return String(value || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

export function extractMercadoPagoGuideResult(
  payload: unknown,
  environment: MercadoPagoEnvironment,
  externalReference: string,
  amountText: string,
  method: "boleto" | "pix" = "boleto",
): MercadoPagoGuideBoletoResult {
  const source =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};
  const transactions =
    source.transactions && typeof source.transactions === "object"
      ? (source.transactions as Record<string, unknown>)
      : {};
  const payments = Array.isArray(transactions.payments)
    ? transactions.payments
    : [];
  const payment =
    payments[0] && typeof payments[0] === "object"
      ? (payments[0] as Record<string, unknown>)
      : {};
  const paymentMethod =
    payment.payment_method && typeof payment.payment_method === "object"
      ? (payment.payment_method as Record<string, unknown>)
      : {};

  const expectedCents=exactProviderCents(amountText);
  const validOrder=isProviderId(source.id)&&source.external_reference===externalReference&&
    expectedCents!==null&&exactProviderCents(source.total_amount)===expectedCents&&
    Array.isArray(transactions.payments)&&payments.length<=1;
  // A processing order may legitimately have no payment yet. Once a payment
  // appears, its identity, exact amount and method must be confirmed.
  const validPayment=payments.length===0
    ? source.status==="processing"
    : isProviderId(payment.id)&&exactProviderCents(payment.amount)===expectedCents&&
      (method==="pix" ? paymentMethod.id==="pix"&&paymentMethod.type==="bank_transfer" : paymentMethod.id==="boleto"&&paymentMethod.type==="ticket");
  if(!validOrder||!validPayment){
    return {ok:false,environment,errorCode:"PROVIDER_ORDER_CONTRACT_MISMATCH",
      error:"O retorno bancário não confirmou a referência, o valor ou a modalidade da guia original."};
  }
  const status = String(source.status || payment.status || "");
  const statusDetail = String(source.status_detail || payment.status_detail || "");
  const paid =
    status.toLowerCase() === "processed" &&
    statusDetail.toLowerCase() === "accredited";
  const authenticatedAt = paid
    ? String(
        payment.date_approved ||
          payment.date_last_updated ||
          source.last_updated_date ||
          source.date_last_updated ||
          source.updated_at ||
          "",
      )
    : "";
  const banking = method==="boleto" ? normalizeOfficialBanking(String(paymentMethod.barcode_content || ""), String(paymentMethod.digitable_line || "")) : {barcode:undefined,digitableLine:undefined};
  const rawPix = typeof paymentMethod.qr_code==="string" ? paymentMethod.qr_code.trim() : "";
  const qrCode = method==="pix" && expectedCents!==null && isBankPixPayloadForAmount(rawPix,expectedCents) ? rawPix : undefined;
  return {
    ok: true,
    environment,
    paymentMethod: method, qrCode,
    orderId: String(source.id || ""),
    paymentId: String(payment.id || ""),
    externalReference: String(source.external_reference),
    status,
    statusDetail,
    amount: String(source.total_amount),
    ticketUrl: String(paymentMethod.ticket_url || ""),
    barcodeContent: banking.barcode,
    digitableLine: banking.digitableLine,
    financialInstitution: String(
      paymentMethod.financial_institution || "Mercado Pago",
    ),
    authenticatedAt: authenticatedAt || undefined,
  };
}

function hasCompleteGuideBankingData(result: MercadoPagoGuideBoletoResult) {
  if(result.paymentMethod==="pix")return Boolean(result.paymentId&&isValidPixPayload(result.qrCode));
  const lineDigits = String(result.digitableLine || "").replace(/\D/g, "");
  const barcodeDigits = String(result.barcodeContent || "").replace(/\D/g, "");
  return (
    (lineDigits.length === 47 || lineDigits.length === 48) &&
    barcodeDigits.length === 44
  );
}

async function refetchMercadoPagoOrder(
  orderId: string,
  token: string,
  environment: MercadoPagoEnvironment,
  externalReference: string,
  amountText: string,
  method: "boleto" | "pix" = "boleto",
) {
  if (!orderId) return null;
  const response = await fetch(
    `https://api.mercadopago.com/v1/orders/${encodeURIComponent(orderId)}`,
    {
      method: "GET",
      redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    },
  );
  const payload = await readBankJson(response).catch(() => null);
  if (!response.ok) return null;
  return extractMercadoPagoGuideResult(
    payload,
    environment,
    externalReference,
    amountText, method,
  );
}

function extractMercadoPagoError(
  source: Record<string, unknown>,
  status: number,
) {
  const rawErrors = Array.isArray(source.errors)
    ? source.errors
    : Array.isArray(source.cause)
      ? source.cause
      : [];
  const errorDetails = rawErrors
    .map((item) => {
      if (!item || typeof item !== "object") return String(item || "");
      const detail = item as Record<string, unknown>;
      const code = String(detail.code || detail.error || "").trim();
      const message = String(
        detail.message || detail.description || detail.detail || "",
      ).trim();
      const path = String(
        detail.path || detail.property || detail.field || "",
      ).trim();
      return [code, path, message].filter(Boolean).join(" · ");
    })
    .filter(Boolean);

  const errorCode = String(source.code || source.error || "").trim();
  const topMessage = String(source.message || source.detail || "").trim();

  return {
    errorCode: errorCode || undefined,
    errorDetails,
    message:
      errorDetails[0] ||
      topMessage ||
      errorCode ||
      `HTTP ${status}`,
  };
}

export async function getMercadoPagoGuideBoletoStatus(
  input: { municipalityId?: string; orderId: string; guideCode: string; amount: number },
  req?: ApiReq,
  options?: { isolatedSandboxOnly?: boolean },
): Promise<MercadoPagoGuideBoletoResult> {
  const stored = req ? await readStoredGuide(req, input.municipalityId, input.guideCode) : null;
  if (stored) {
    if (stored.collection_mode_snapshot === "municipal_system" ||
      (stored.payment_provider && stored.payment_provider !== "mercado_pago") ||
      (stored.bank_reference && !stored.payment_provider)) {
      throw new Error("Cobrança bancária sem provedor SIGAPRO confirmado: consulta bloqueada.");
    }
    if (isPersistedGuideSettled(stored)) return storedGuideCharge(stored);
    if (!stored.bank_reference || stored.bank_reference !== input.orderId) {
      throw new Error("Cobrança não vinculada à guia original.");
    }
    input = { ...input, guideCode: stored.guide_number, amount: Number(stored.amount) };
    await assertGuideProviderSyncAccess(req!, stored, options?.isolatedSandboxOnly);
  }
  const resolved = req
    ? await resolveMercadoPagoMunicipalAccessToken(req, input.municipalityId)
    : { token: getMercadoPagoAccessToken(), environment: getMercadoPagoEnvironment() };
  const environment: MercadoPagoEnvironment = resolved.environment === "production" ? "production" : "test";
  const token = resolved.token;
  if (!token) {
    return { ok: false, environment, error: "Credencial do Mercado Pago não configurada." };
  }
  if (!input.orderId) {
    return { ok: false, environment, error: "Order do Mercado Pago não informado." };
  }
  if(exactProviderCents(input.amount)===null)return {ok:false,environment,error:"Valor original da guia inválido."};
  const amountText = Number(input.amount).toFixed(2);
  const result = await refetchMercadoPagoOrder(
    input.orderId,
    token,
    environment,
    stored ? stored.guide_number : normalizeGuideCode(input.guideCode),
    amountText,
    stored?.provider_issue_method === "pix" || (stored?.pix_code && stored?.payment_method==="pix") ? "pix" : "boleto",
  );
  if (!result) {
    return { ok: false, environment, error: "Não foi possível consultar a situação da cobrança no Mercado Pago." };
  }
  if (!result.ok) return result;
  if (result.orderId !== input.orderId || (stored?.bank_payment_id && result.paymentId !== stored.bank_payment_id)) {
    return { ...result, ok: false, error: "Ordem bancária retornada não corresponde à guia original." };
  }
  if (!result.ok) return result;
  return stored && req ? persistGuideCharge(req, stored, result, options?.isolatedSandboxOnly) : result;
}
/**
 * QA sandbox billing is only allowed for an already-existing, authorized
 * unpaid guide in the isolated Neon database. This optional guard MUST be
 * enforced before ANY external order request. Production uses the old route.
 */
export async function createMercadoPagoGuideBoleto(
  input: MercadoPagoGuideBoletoInput,
  req?: ApiReq,
  options?: { isolatedSandboxOnly?: boolean },
): Promise<MercadoPagoGuideBoletoResult> {
  const method = input.paymentMethod || "boleto";
  if(method!=="boleto"&&method!=="pix")throw Error("Modalidade de cobrança inválida.");
  if(method==="pix" && (options?.isolatedSandboxOnly || !req))throw Error("Pix de produção exige guia autenticada.");
  if (options?.isolatedSandboxOnly) {
    if(!req)throw new Error("Emissão QA exige sessão autenticada.");
    assertIsolatedQaBankRuntime();
    const sandboxConnection = await resolveMercadoPagoMunicipalAccessToken(req, input.municipalityId);
    if (sandboxConnection.environment !== "test") {
      throw new Error("Conta de produção bloqueada: utilize exclusivamente as credenciais de homologação do Mercado Pago.");
    }
  }
  let stored = req ? await readStoredGuide(req, input.municipalityId, input.guideCode) : null;
  if (stored) {
    if (stored.collection_mode_snapshot === "municipal_system" ||
      (stored.payment_provider && stored.payment_provider !== "mercado_pago") ||
      (stored.bank_reference && !stored.payment_provider)) {
      throw new Error("Guia vinculada à arrecadação municipal ou sem provedor bancário confirmado.");
    }
    if(stored.provider_issue_method && stored.provider_issue_method!==method)
      throw Error("Esta guia já está reservada para outra modalidade. Consulte a cobrança existente.");
    const persistedBank=normalizeOfficialBanking(stored.barcode,stored.digitable_line);
    const persistedInstrument=Boolean(stored.bank_reference &&
      ((persistedBank.barcode && persistedBank.digitableLine) ||
        (stored.bank_payment_id && stored.provider_environment==="production" && isBankPixPayloadForAmount(stored.pix_code,exactProviderCents(stored.amount)||0))));
    if (isPersistedGuideSettled(stored) || persistedInstrument) {
      return storedGuideCharge(stored);
    }
    if (stored.bank_reference) {
      return getMercadoPagoGuideBoletoStatus({
        municipalityId: stored.municipality_id, guideCode: stored.guide_number,
        orderId: stored.bank_reference, amount: Number(stored.amount),
      }, req, options);
    }
    // The signed Neon bank-charge RPC refuses a guide whose original document
    // was frozen before binding a bank order. Do not create a provider order
    // that could never be persisted (or paid off through the webhook).
    if (stored.document_snapshot != null || stored.original_pdf_key) {
      throw new Error("Guia com documento original já congelado sem cobrança bancária vinculada. Não será criada uma ordem órfã; encaminhe para conferência financeira.");
    }
    input = { ...input, guideCode: stored.guide_number, amount: Number(stored.amount), dueDate: stored.due_date };
    await assertGuideProviderWriteAccess(req!, stored, options?.isolatedSandboxOnly);
    if (!options?.isolatedSandboxOnly) assertBankChargeAttestationReady();
  }
  const resolved = req
    ? await resolveMercadoPagoMunicipalAccessToken(req, input.municipalityId)
    : {
        token: getMercadoPagoAccessToken(),
        environment: getMercadoPagoEnvironment(),
      };
  const environment: MercadoPagoEnvironment = resolved.environment === "production" ? "production" : "test";
  if (options?.isolatedSandboxOnly && (!stored || environment !== "test")) {
    throw new Error("Somente guia pré-existente do Neon isolado e credencial de TESTE podem emitir boleto de homologação.");
  }
  if(req && !options?.isolatedSandboxOnly && process.env.VERCEL_ENV==="production" && environment!=="production") {
    throw new Error("A conta bancária municipal ainda não está configurada para emissão real. Nenhuma cobrança foi criada.");
  }
  if(method==="pix"&&environment!=="production")throw Error("Pix oficial exige credencial municipal de produção.");
  const token = resolved.token;
  const guideCode = stored ? stored.guide_number : normalizeGuideCode(input.guideCode);
  const amount = Number(input.amount);

  if (!token) {
    return {
      ok: false,
      environment,
      error:
        environment === "production"
          ? "Access Token de produção não configurado."
          : "Access Token de teste não configurado.",
    };
  }

  if (!guideCode) {
    return {
      ok: false,
      environment,
      error: "A guia do SIGAPRO não possui número válido para vincular à cobrança.",
    };
  }

  if (exactProviderCents(input.amount)===null) {
    return {
      ok: false,
      environment,
      error: "A guia do SIGAPRO não possui valor válido para cobrança.",
    };
  }

  const amountText = amount.toFixed(2);
  const externalReference = guideCode;

  // Read the actual live account limits BEFORE any payer bind or bank reservation.
  if(environment==="production" && method==="boleto"){
    let methodsResponse:Response;
    try { methodsResponse=await fetch("https://api.mercadopago.com/v1/payment_methods",{
      method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
      headers:{Accept:"application/json",Authorization:`Bearer ${token}`},
    }); } catch {throw Error("O Mercado Pago não respondeu à consulta de limites do boleto. Nenhuma cobrança foi iniciada.");}
    const methodsPayload=await readBankJson(methodsResponse).catch(()=>null);
    if(!methodsResponse.ok||!methodsPayload)throw Error("O Mercado Pago não confirmou os meios de pagamento desta conta. Nenhuma cobrança foi iniciada.");
    assertProviderBoletoAmount(methodsPayload, amount);
  }


  const payment: Record<string, unknown> = {
    amount: amountText,
    payment_method: {
      id: method,
      type: method==="pix" ? "bank_transfer" : "ticket",
    },
  };
  // Never submit a fictional buyer to a production bank order. Live payer
  // identification comes from the persisted municipal guide. Only address
  // and email are filled explicitly by the user in the real checkout form.
  if (environment === "production") {
    assertProductionBankIssueAllowed(stored || undefined);
    assertBankChargeAttestationReady();
    if(!req||!stored)throw Error("Guia autenticada obrigatória para emitir boleto.");
    const ctx=await callDataApiRpc<{payerName:string;payerDocument:string;bankReady:boolean}>(req,"get_payment_guide_payer_v251",{_municipality_id:stored.municipality_id,_guide_code:stored.guide_number});
    if(!ctx.ok||!ctx.payload?.payerName||!ctx.payload?.payerDocument)throw Error(ctx.error||"Cadastro do titular não confirmado.");
    if(ctx.payload.bankReady!==true)throw Error("A Prefeitura ainda não habilitou a arrecadação bancária oficial e a compensação automática. Nenhuma cobrança foi emitida.");
    stored={...stored,owner_name_snapshot:ctx.payload.payerName,owner_document_snapshot:ctx.payload.payerDocument};
  }
  const payer = environment === "test"
    ? {
        email: "test@testuser.com",
        first_name: "John",
        last_name: "Doe",
        identification: {type:"CPF",number:"99999999999"},
        address: {
          street_name:"Av. das Nacoes Unidas",street_number:"3003",
          zip_code:"06233903",neighborhood:"Bonfim",state:"SP",city:"Osasco",
        },
      }
    : method==="pix" ? buildProductionPixPayer(stored!,input.payer) : buildProductionBoletoPayer(stored!,input.payer);
  if(environment==="production" && req && stored){
    const bound=await callDataApiRpc<typeof stored>(req,"bind_payment_guide_payer_v251",{
      _municipality_id:stored.municipality_id,_guide_code:stored.guide_number,
      _contact:{paymentMethod:method,email:payer.email,...(method==="boleto" && "address" in payer ? payer.address : {})},
    });
    if(!bound.ok||!bound.payload||bound.payload.id!==stored.id||bound.payload.process_id!==stored.process_id||
       bound.payload.municipality_id!==stored.municipality_id||bound.payload.guide_number!==stored.guide_number||
       Number(bound.payload.amount)!==Number(stored.amount)||
       bound.payload.owner_document_snapshot?.replace(/\D/g,"")!==payer.identification.number)
      throw Error(bound.error||"O banco municipal não confirmou a identidade do titular. Nenhuma cobrança foi emitida.");
    stored=bound.payload;
    // Reserve the one canonical instrument atomically BEFORE contacting the bank.
    const reserved=await callDataApiRpc<typeof stored>(req,"reserve_payment_guide_instrument_v254",{
      _municipality_id:stored.municipality_id,_guide_code:stored.guide_number,_method:method,
    });
    if(!reserved.ok||!reserved.payload||reserved.payload.id!==stored.id||
      reserved.payload.guide_number!==stored.guide_number||reserved.payload.municipality_id!==stored.municipality_id||
      reserved.payload.process_id!==stored.process_id||Number(reserved.payload.amount)!==Number(stored.amount)||
      reserved.payload.provider_issue_method!==method||reserved.payload.collection_mode_snapshot!=="sigapro")
      throw Error(reserved.error||"A reserva segura da guia não foi confirmada. Nenhuma cobrança foi iniciada.");
    stored=reserved.payload;
  }

  const generation=stored?.provider_attempt_generation??0;
  const idempotencyKey=stableUuidFromText(`sigapro|${input.municipalityId || "test"}|${environment}|${stored?.id || guideCode}|v5${generation>0?"|attempt:"+generation:""}`);
  const body: Record<string, unknown> = {
    type: "online",
    external_reference: externalReference,
    processing_mode: "automatic",
    total_amount: amountText,
    description:
      String(input.description || `SIGAPRO - ${guideCode}`).slice(0, 120),
    payer,
    ...(environment==="production" && method==="boleto" && "address" in payer ? {config:{location:{state_id:"BR-"+payer.address.state}}} : {}),
    transactions: {
      payments: [payment],
    },
  };

  let providerAcceptedOrder = false;
  try {
    const response = await fetch("https://api.mercadopago.com/v1/orders", {
      method: "POST",
      redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(body),
    });

    const payload = await readBankJson(response).catch(() => null);
    const source =
      payload && typeof payload === "object"
        ? (payload as Record<string, unknown>)
        : {};

    if (!response.ok) {
      const parsedError = extractMercadoPagoError(source, response.status);
      const codes=bankFailureCodes(source);
      const rawRequestId=response.headers.get("x-request-id")||"";
      const requestId=/^[A-Za-z0-9_-]{6,100}$/.test(rawRequestId)?rawRequestId:undefined;
      if(environment==="production")return {ok:false,environment,externalReference,errorCode:parsedError.errorCode,errorDetails:codes,error:describeBankFailure(codes,requestId)+(response.status===402?" Consulte a tentativa anterior na guia antes de emitir novamente.":"")};
      return {
        ok: false,
        environment,
        externalReference,
        errorCode: parsedError.errorCode,
        errorDetails: parsedError.errorDetails,
        error: `Mercado Pago recusou a cobrança da guia: ${parsedError.message}`,
      };
    }

    // Once the provider accepts the request, subsequent failures may come
    // from Neon persistence or from a status lookup, NOT from initial network.
    providerAcceptedOrder = true;
    let result = extractMercadoPagoGuideResult(
      source,
      environment,
      externalReference,
      amountText, method,
    );

    // Persist even an incomplete response: a retry must query this order,
    // never issue another charge because the bank has not supplied the bars yet.
    if (!result.ok || !result.orderId) {
      return { ...result, ok:false, errorCode:"PROVIDER_ACCEPTED_UNVERIFIED_ORDER" };
    }
    let persistedResult = stored && req ? await persistGuideCharge(req, stored, result, options?.isolatedSandboxOnly) : result;

    if (!hasCompleteGuideBankingData(result) && result.orderId) {
      const refreshed = await refetchMercadoPagoOrder(
        result.orderId,
        token,
        environment,
        externalReference,
        amountText, method,
      );
      if (refreshed?.ok && refreshed.orderId === result.orderId) {
        result = refreshed;
        persistedResult = stored && req ? await persistGuideCharge(req, stored, result, options?.isolatedSandboxOnly) : result;
      }
    }

    if (!hasCompleteGuideBankingData(result)) {
      return {
        ...result,
        ok: false,
        error:
          method==="pix" ? "O banco registrou a cobrança, mas o QR Pix ainda não foi confirmado. Consulte a mesma guia." : "O Mercado Pago criou a cobrança, mas não devolveu linha digitável e código de barras em formato bancário completo.",
      };
    }

    return stored && req ? persistedResult : result;
  } catch (error) {
    const details = error instanceof Error ? error.message : "Falha desconhecida.";
    return {
      ok: false,
      environment,
      externalReference,
      errorCode: providerAcceptedOrder
        ? "PROVIDER_ACCEPTED_PERSISTENCE_OR_SYNC_FAILED"
        : "PROVIDER_REQUEST_FAILED",
      error: providerAcceptedOrder
        ? `O Mercado Pago respondeu à emissão, mas o SIGAPRO não conseguiu concluir a gravação ou consulta no Neon: ${details}. Utilize a mesma guia e a mesma ação; o identificador de idempotência permanece fixo para evitar duplicação.`
        : `Não foi possível concluir a comunicação com o Mercado Pago: ${details}. A mesma guia conserva a chave de idempotência em uma nova tentativa.`,
    };
  }
}
