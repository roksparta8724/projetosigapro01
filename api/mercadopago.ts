import {
  checkMercadoPagoConnection,
  createMercadoPagoGuideBoleto,
  getMercadoPagoGuideBoletoStatus,
} from "../server/mercadopago.js";
import {
  type MunicipalPaymentConnection,
  decryptPaymentAccessToken,
  encryptPaymentAccessToken,
  encryptPaymentWebhookSecret,
  getMunicipalPaymentSecretAdmin,
  paymentCredentialFingerprint,
  paymentWebhookFingerprint,
  testMercadoPagoToken,
} from "../server/municipal-payment.js";
import { callDataApiRpc } from "../server/municipal-storage.js";
import handleQaMpWebhook from "../server/mp-qa-webhook.js";
import {assertProdBankReconciliationReady} from "../server/mp-prod-webhook.js";
import {assertIsolatedQaBankRuntime} from "../server/qa-hosted-bank-guard.js";
import {qaMercadoPagoPix} from "../server/qa-mercadopago-pix.js";
import { assertMunicipalCredentialSave, assertMunicipalCredentialActivation } from "../server/municipal-payment-credential-validation.js";
import { assertMunicipalPaymentRuntimeEnvironment, assertProductionMunicipalSetupRuntime, assertProductionMunicipalActivationRuntime, municipalPaymentSetupProof } from "../server/municipal-payment-setup-proof.js";

type Req = import("http").IncomingMessage & {
  method?: string;
  body?: Record<string, unknown>;
};
type Res = import("http").ServerResponse;

function json(res: Res, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: Req) {
  if (req.body && typeof req.body === "object") return req.body;
  return await new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function municipalityIdFrom(body: Record<string, unknown>) {
  const id = typeof body.municipalityId === "string" ? body.municipalityId.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("Prefeitura inválida.");
  }
  return id;
}

async function rpcOrThrow<T>(
  req: Req,
  fn: string,
  body: Record<string, unknown>,
) {
  const result = await callDataApiRpc<T>(req, fn, body);
  if (!result.ok) {
    throw new Error(result.error || "Operação de pagamento não autorizada.");
  }
  return result.payload;
}

export default async function handler(req: Req, res: Res) {
  const requestUrl = new URL(req.url || "/api/mercadopago", "https://sigapro.local");
  const action = requestUrl.searchParams.get("action") || "health";

  // Reuse the existing Mercado Pago serverless function: the Vercel Hobby
  // project has a 12-function limit. The QA callback retains its own
  // fail-closed Preview/branch/role/HMAC gate in the isolated handler.
  if (action === "qa-protocol-fee-bank") {
    if(req.method!=="POST")return json(res,405,{ok:false,sandboxOnly:true,error:"Método não permitido."});
    try{
      const body=await readJsonBody(req);
      if(body.module!=="servicos"&&body.module!=="licencas")return json(res,400,{ok:false,sandboxOnly:true,error:"Módulo inválido."});
      const {protocolFeeSandboxBank}=await import("../server/protocol-fee-sandbox-bank.js");
      const result=await protocolFeeSandboxBank(req,{municipalityId:String(body.municipalityId||""),requestId:String(body.requestId||""),module:body.module,action:String(body.action||""),method:String(body.method||"")});
      return json(res,200,{ok:true,...result});
    }catch(error){return json(res,403,{ok:false,sandboxOnly:true,error:error instanceof Error?error.message:"Ensaio bancário indisponível."});}
  }
  if (action === "qa-license-bank") {
    if(req.method!=="POST")return json(res,405,{ok:false,sandboxOnly:true,error:"Método não permitido."});
    try{const body=await readJsonBody(req);const {municipalLicenseSandboxBank}=await import("../server/municipal-license-sandbox-bank.js");const result=await municipalLicenseSandboxBank(req,{municipalityId:String(body.municipalityId||""),requestId:String(body.requestId||""),action:String(body.action||""),method:String(body.method||"")});return json(res,200,{ok:true,...result});}catch(error){return json(res,403,{ok:false,sandboxOnly:true,error:error instanceof Error?error.message:"Operação bancária de teste indisponível."});}
  }
  if (action === "qa-webhook") {
    return handleQaMpWebhook(req, res);
  }

  if (action === "qa-pix") {
    if(req.method!=="POST")return json(res,405,{ok:false,sandboxOnly:true,error:"Método não permitido."});
    try{
      assertIsolatedQaBankRuntime();
      const body=await readJsonBody(req);
      if(body.action!=="get"&&body.action!=="issue")
        return json(res,400,{ok:false,sandboxOnly:true,error:"Ação PIX QA inválida."});
      const result=await qaMercadoPagoPix(req,{
        municipalityId:String(body.municipalityId||""),
        guideCode:String(body.guideCode||""),
        action:body.action,
      });
      return json(res,result.ok?200:422,result);
    }catch(error){
      return json(res,403,{ok:false,sandboxOnly:true,
        error:error instanceof Error?error.message:"PIX de homologação não autorizado."});
    }
  }

  if (action === "qa-boleto") {
    if (req.method!=="POST") return json(res,405,{ok:false,sandboxOnly:true,error:"Método não permitido."});
    try {
      assertIsolatedQaBankRuntime();
      const body=await readJsonBody(req);
      const result=await createMercadoPagoGuideBoleto({
        municipalityId:body.municipalityId?String(body.municipalityId):undefined,
        guideCode:String(body.guideCode||""),
        amount:Number(body.amount||0),
        description:"SIGAPRO — boleto de HOMOLOGAÇÃO, NÃO PAGAR",
      },req,{isolatedSandboxOnly:true});
      return json(res,result.ok?200:422,{...result,sandboxOnly:true});
    }catch(error){
      return json(res,403,{ok:false,sandboxOnly:true,
        error:error instanceof Error?error.message:"Emissão de boleto QA não autorizada."});
    }
  }

  if (action === "health") {
    if (req.method !== "GET") {
      json(res, 405, { ok: false, error: "Método não permitido." });
      return;
    }

    const municipalityId = requestUrl.searchParams.get("municipalityId");
    const result = await checkMercadoPagoConnection(req, municipalityId);
    json(res, result.ok ? 200 : result.configured ? 502 : 503, result);
    return;
  }

  if (action === "guide-status") {
    if (req.method !== "POST") {
      json(res, 405, { ok: false, error: "Método não permitido." });
      return;
    }

    try {
      const body = await readJsonBody(req);
      const guideCode = String(body.guideCode || "");
      const result = await getMercadoPagoGuideBoletoStatus(
        {
          municipalityId: body.municipalityId ? String(body.municipalityId) : undefined,
          orderId: String(body.orderId || ""),
          guideCode,
          amount: Number(body.amount || 0),
        },
        req,
      );

      // The provider helper has already validated and persisted this charge
      // through the municipality-scoped signed v2 RPC. A second legacy v1
      // write is unscoped, lacks bank attestation, and is forbidden in Neon.
      json(res, result.ok ? 200 : 400, result);
    } catch (error) {
      json(res, 400, {
        ok: false,
        error: error instanceof Error ? error.message : "Requisição inválida.",
      });
    }
    return;
  }

  if (action === "payment-connection") {
    if (req.method !== "POST") {
      json(res, 405, { error: "Método não permitido." });
      return;
    }

    try {
      const body = await readJsonBody(req);
      const subaction = typeof body.action === "string" ? body.action : "get";
      const municipalityId = municipalityIdFrom(body);

      if (subaction === "get") {
        const connection = await rpcOrThrow<MunicipalPaymentConnection>(
          req,
          "get_municipal_payment_connection_v1",
          { _municipality_id: municipalityId },
        );
        let productionRuntimeReady=false;
        try { assertProductionMunicipalActivationRuntime(); productionRuntimeReady=true; } catch { /* readiness only; no credentials exposed */ }
        json(res, 200, {...(connection || {}),productionRuntimeReady});
        return;
      }

      if (subaction === "save") {
        const provider = String(body.provider || "manual").trim();
        const environment = String(body.environment || "test").trim();
        assertMunicipalPaymentRuntimeEnvironment(environment);
        const accessToken = String(body.accessToken || "").trim();
        const webhookSecret = String(body.webhookSecret || "").trim();
        if ((body.accessToken != null && typeof body.accessToken !== "string") ||
            (body.webhookSecret != null && typeof body.webhookSecret !== "string"))
          throw new Error("Credenciais inválidas: informe texto nos campos protegidos.");
        // Read the scoped public status first; no secret is returned to the browser.
        const saved = await rpcOrThrow<MunicipalPaymentConnection>(
          req, "get_municipal_payment_connection_v1",
          { _municipality_id: municipalityId },
        );
        assertMunicipalCredentialSave({provider,environment,accessToken,webhookSecret},saved);
        if(environment==="production" && provider==="mercado_pago") assertProductionMunicipalSetupRuntime();

        let accessCiphertext: string | null = null;
        let accessFingerprint: string | null = null;
        let webhookCiphertext: string | null = null;
        let webhookFingerprint: string | null = null;

        if (accessToken) {
          accessCiphertext = encryptPaymentAccessToken(accessToken);
          accessFingerprint = paymentCredentialFingerprint(accessToken);
        }
        if (webhookSecret) {
          webhookCiphertext = encryptPaymentWebhookSecret(webhookSecret);
          webhookFingerprint = paymentWebhookFingerprint(webhookSecret);
        }

        const connection = await rpcOrThrow<MunicipalPaymentConnection>(
          req,
          "save_municipal_payment_connection_v1",
          {
            _municipality_id: municipalityId,
            _provider: provider,
            _environment: environment,
            _credentials_ciphertext: accessCiphertext,
            _credential_fingerprint: accessFingerprint,
            _webhook_secret_ciphertext: webhookCiphertext,
            _webhook_fingerprint: webhookFingerprint,
          },
        );
        if (connection?.municipality_id !== municipalityId || connection.provider !== provider ||
            connection.environment !== environment ||
            (provider === "mercado_pago" && (!connection.credentials_configured ||
              (environment === "production" && !connection.webhook_configured))))
          throw new Error("O banco de dados não confirmou a gravação da conexão desta Prefeitura. Consulte o cadastro antes de repetir.");
        json(res, 200, connection);
        return;
      }

      if (subaction === "test") {
        const secretConfig = await getMunicipalPaymentSecretAdmin(req, municipalityId);
        assertMunicipalPaymentRuntimeEnvironment(secretConfig.environment);
        if (secretConfig.provider !== "mercado_pago") {
          throw new Error("O teste automático atual está disponível para Mercado Pago.");
        }
        if (!secretConfig.credentials_ciphertext) {
          throw new Error("Salve o Access Token da Prefeitura antes de testar.");
        }

        if(secretConfig.environment==="production") assertProductionMunicipalSetupRuntime();
        let result: Awaited<ReturnType<typeof testMercadoPagoToken>>;
        try {
          result = await testMercadoPagoToken(decryptPaymentAccessToken(secretConfig.credentials_ciphertext));
        } catch {
          await rpcOrThrow<MunicipalPaymentConnection>(req,"mark_municipal_payment_test_v2",
            municipalPaymentSetupProof(secretConfig,municipalityId,"test",false,false,false)).catch(()=>null);
          json(res,422,{error:"O provedor não confirmou a credencial ou os meios de pagamento. Confira a conta e tente novamente.",testOk:false});
          return;
        }
        // Persist only the response for the exact encrypted credentials that were tested.
        // Concurrent edits fail closed; a late response never validates a replacement token.
        const connection = await rpcOrThrow<MunicipalPaymentConnection>(req,"mark_municipal_payment_test_v2",
          municipalPaymentSetupProof(secretConfig,municipalityId,"test",true,result.boletoAvailable,result.pixAvailable));
        if(connection?.municipality_id!==municipalityId || connection.last_test_status!=="ok")
          throw new Error("O banco não confirmou o teste da configuração atual.");
        json(res,200,{...connection,testOk:true,boletoAvailable:result.boletoAvailable,pixAvailable:result.pixAvailable});
        return;
      }

      if (subaction === "activate") {
        const prior = await rpcOrThrow<MunicipalPaymentConnection>(
          req, "get_municipal_payment_connection_v1",
          { _municipality_id: municipalityId },
        );
        assertMunicipalPaymentRuntimeEnvironment(prior?.environment);
        assertMunicipalCredentialActivation(prior);
        let connection: MunicipalPaymentConnection | null;
        if(prior?.provider==="mercado_pago" && prior.environment==="production"){
          assertProductionMunicipalActivationRuntime();
          const bank=await rpcOrThrow<Record<string,unknown>>(req,"get_municipal_collection_bank_details_v1",{_municipality_id:municipalityId});
          if(!/^\d{14}$/.test(String(bank?.bankBeneficiaryDocument||"").replace(/\D/g,""))||!String(bank?.beneficiarioArrecadacao||"").trim())
            throw Error("Informe o beneficiário e o CNPJ oficiais da conta arrecadadora em Guias e Arrecadação antes de ativar a conexão real.");
          try { await assertProdBankReconciliationReady(); }
          catch { throw Error("A infraestrutura de conciliação bancária ainda não foi validada. Nenhuma nova conexão foi ativada."); }
          const exact=await getMunicipalPaymentSecretAdmin(req,municipalityId);
          connection=await rpcOrThrow<MunicipalPaymentConnection>(req,"activate_municipal_payment_connection_v2",
            municipalPaymentSetupProof(exact,municipalityId,"activate",true,false,false));
        }else{
          connection=await rpcOrThrow<MunicipalPaymentConnection>(req,"activate_municipal_payment_connection_v1",{_municipality_id:municipalityId});
        }
        if(connection?.municipality_id!==municipalityId || connection.status!=="active")
          throw new Error("O banco não confirmou a ativação da Prefeitura.");
        json(res,200,connection);
        return;
      }

      json(res, 400, { error: "Ação de pagamento inválida." });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Falha ao configurar pagamentos.";
      const message = /query returned no rows/i.test(detail) ? "Conexão bancária ainda não cadastrada. Salve as credenciais no cartão de conexão antes de validar ou ativar." : detail;
      console.warn("[SIGAPRO][MunicipalPayment] configuração não confirmada");
      json(res, 400, { error: message });
    }
    return;
  }

  if(action==="guide-attempt-review"){
    if(req.method!=="POST")return json(res,405,{ok:false,error:"Método não permitido."});
    try{
      const body=await readJsonBody(req);
      const {reviewFailedBankAttempt}=await import("../server/bank-attempt-recovery.js");
      const result=await reviewFailedBankAttempt(req,municipalityIdFrom(body),String(body.guideCode||""));
      return json(res,200,result);
    }catch(error){return json(res,409,{ok:false,error:error instanceof Error?error.message:"Conferência bancária não confirmada."});}
  }

  if (action === "guide-boleto") {
    if (req.method !== "POST") {
      json(res, 405, { ok: false, error: "Método não permitido." });
      return;
    }

    try {
      const body = await readJsonBody(req);
      const guideCode = String(body.guideCode || "");
      const result = await createMercadoPagoGuideBoleto(
        {
          municipalityId: body.municipalityId ? String(body.municipalityId) : undefined,
          guideCode,
          amount: Number(body.amount || 0),
          dueDate: body.dueDate ? String(body.dueDate) : undefined,
          description: body.description ? String(body.description) : undefined,
          // Treated as untrusted until the backend binds CPF/CNPJ and name
          // to the canonical Neon guide, then validates email + address.
          payer: body.payer,
          paymentMethod: body.paymentMethod === undefined ? "boleto" : body.paymentMethod === "pix" ? "pix" : body.paymentMethod === "boleto" ? "boleto" : (()=>{throw Error("Modalidade inválida.");})(),
        },
        req,
      );

      // The provider helper has already validated and persisted this charge
      // through the municipality-scoped signed v2 RPC. A second legacy v1
      // write is unscoped, lacks bank attestation, and is forbidden in Neon.
      json(res, result.ok ? 201 : 400, result);
    } catch (error) {
      json(res, 400, {
        ok: false,
        error: error instanceof Error ? error.message : "Requisição inválida.",
      });
    }
    return;
  }

  json(res, 404, { ok: false, error: "Ação Mercado Pago não encontrada." });
}
