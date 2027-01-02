import { createHmac } from "node:crypto";
import { callDataApiRpc, type ApiReq } from "./municipal-storage.js";
import type { MercadoPagoGuideBoletoResult } from "./mercadopago.js";
import { isBankPixPayloadForAmount } from "../src/lib/pix.js";
import { normalizeOfficialBanking } from "../src/lib/bankCodes.js";

export type StoredGuide = {
  id: string;
  municipality_id: string;
  process_id: string;
  guide_number: string;
  /** Immutable payer identity, persisted on the guide by Neon. */
  contribuinte_nome?: string;
  contribuinte_cpf?: string;
  owner_name_snapshot?: string;
  owner_document_snapshot?: string;
  amount: number;
  due_date: string;
  created_at: string;
  status: string;
  paid?: boolean;
  document_snapshot?: unknown;
  original_pdf_key?: string;
  original_pdf_sha256?: string;
  bank_reference?: string;
  bank_payment_id?: string;
  bank_status?: string;
  bank_status_detail?: string;
  bank_authenticated_at?: string;
  payment_provider?: string;
  provider_environment?: "test" | "production";
  pix_code?: string;
  payment_method?: string;
  provider_issue_method?: "boleto" | "pix";
  provider_issue_reserved_at?: string;
  provider_attempt_generation?: number;
  barcode?: string;
  digitable_line?: string;
  ticket_url?: string;
  collection_mode_snapshot?: "sigapro" | "municipal_system";
  collection_provider_snapshot?: string;
};

export async function readStoredGuide(req: ApiReq, municipalityId: string | undefined, guideCode: string) {
  if (!municipalityId || !guideCode) throw new Error("Prefeitura e número da guia são obrigatórios.");
  const result = await callDataApiRpc<StoredGuide>(req, "get_payment_guide_original_v1", {
    _municipality_id: municipalityId, _guide_code: guideCode,
  });
  if (!result.ok || !result.payload?.id) {
    throw new Error(result.error || "Guia não encontrada ou acesso não autorizado.");
  }
  const guide=result.payload;
  if(guide.municipality_id!==municipalityId||guide.guide_number!==guideCode||
    typeof guide.process_id!=="string"||!guide.process_id||guideCents(guide.amount)===null)
    throw Error("Guia inconsistente com a Prefeitura, processo ou valor no Neon.");
  return {...guide,amount:Number(guide.amount)};
}

function assertPayableGuide(guide: StoredGuide) {
  if (guide.paid === true || ['compensada','pago','paid','confirmed','confirmado'].includes(String(guide.status||'').trim().toLowerCase())) throw new Error('Guia já compensada não permite vincular outra cobrança.');
  if (!['pendente','pending','aguardando_pagamento'].includes(String(guide.status||'').trim().toLowerCase())) throw new Error('Guia não está pendente e não admite nova cobrança bancária.');
}

export async function assertGuideProviderWriteAccess(req: ApiReq, guide: StoredGuide, sandboxOnly = false) {
  assertPayableGuide(guide);
  if (guide.collection_mode_snapshot === "municipal_system") {
    throw new Error("Esta guia pertence ao sistema próprio de arrecadação da Prefeitura; o SIGAPRO não emitirá outra cobrança.");
  }
  const result = await callDataApiRpc(req, sandboxOnly
    ? "qa_authorize_payment_guide_charge_v1"
    : "authorize_payment_guide_charge_v1", {
    _municipality_id: guide.municipality_id, _guide_code: guide.guide_number,
  });
  if (!result.ok || result.payload !== true) throw new Error(result.error || "Sem permissão para preparar cobrança desta guia.");
}

export async function assertGuideProviderSyncAccess(req: ApiReq, guide: StoredGuide, sandboxOnly = false) {
  if (!guide.bank_reference) throw new Error("A guia não possui cobrança bancária vinculada.");
  const result = await callDataApiRpc(req, sandboxOnly
    ? "qa_authorize_payment_guide_provider_sync_v1"
    : "authorize_payment_guide_provider_sync_v1", {
    _municipality_id: guide.municipality_id,
    _guide_code: guide.guide_number,
    _bank_reference: guide.bank_reference,
  });
  if (!result.ok || result.payload !== true) throw new Error(result.error || "Sem permissão para atualizar a cobrança desta guia.");
}

export function storedGuideCharge(guide: StoredGuide): MercadoPagoGuideBoletoResult {
  const banking = normalizeOfficialBanking(guide.barcode, guide.digitable_line);
  const pix = Boolean(guide.provider_environment==="production" && guide.bank_payment_id && guide.payment_method==="pix" && isBankPixPayloadForAmount(guide.pix_code,guideCents(guide.amount)||0) && !banking.barcode && !banking.digitableLine);
  const complete = Boolean(
    guide.bank_reference && guide.payment_provider === "mercado_pago" &&
    (guide.provider_environment === "test" || guide.provider_environment === "production") &&
    (pix || (banking.barcode && banking.digitableLine)),
  );
  return {
    ok: complete, environment: guide.provider_environment || "test",
    externalReference: guide.guide_number, amount: Number(guide.amount).toFixed(2),
    orderId: guide.bank_reference, paymentId: guide.bank_payment_id,
    paymentMethod: pix || guide.provider_issue_method==="pix" ? "pix" : "boleto",
    qrCode: pix ? guide.pix_code : undefined,
    status: guide.bank_status, statusDetail: guide.bank_status_detail,
    authenticatedAt: guide.bank_authenticated_at, barcodeContent: banking.barcode,
    digitableLine: banking.digitableLine, ticketUrl: guide.ticket_url,
    error: complete ? undefined : "Os dados bancários persistidos da guia ainda estão incompletos ou inconsistentes.",
  };
}

/** Strict centavos conversion. Bank/provider money is an exact decimal, not
 * a float that may silently round fractions of a cent into a real payment. */
export function exactChargeCents(value:unknown):number|null{
  if(typeof value!=="string"||!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(value))
    return null;
  const parts=value.split(".");
  const cents=Number(parts[0])*100+Number((parts[1]||"").padEnd(2,"0"));
  return Number.isSafeInteger(cents)&&cents>0?cents:null;
}
function guideCents(value:unknown):number|null{
  if(typeof value==="string")return exactChargeCents(value);
  if(typeof value!=="number"||!Number.isFinite(value)||value<=0)return null;
  const cents=Math.round(value*100);
  return Number.isSafeInteger(cents)&&
    Math.abs(value*100-cents)<0.000001?cents:null;
}

/**
 * Independent server-side check; neither a client response nor a test webhook
 * may bind an unrelated amount, environment or order to a municipal guide.
 * Persistence in Neon remains the final authoritative validation.
 */
export function assertProviderChargeMatchesGuide(
  guide: StoredGuide,
  charge: MercadoPagoGuideBoletoResult,
  sandboxOnly = false,
): void {
  if (guide.collection_mode_snapshot === "municipal_system") {
    throw new Error("Cobrança pertence ao sistema bancário próprio da Prefeitura.");
  }
  assertPayableGuide(guide);
  if (!charge.ok || !guide.guide_number || !charge.orderId ||
      charge.externalReference !== guide.guide_number) {
    throw new Error("Somente cobrança bancária confirmada e vinculada à guia original pode ser persistida.");
  }
  if (charge.environment !== "test" && charge.environment !== "production") {
    throw new Error("Ambiente bancário inválido.");
  }
  if (sandboxOnly && charge.environment !== "test") {
    throw new Error("Homologação isolada não aceita credencial ou retorno bancário de produção.");
  }
  if (guide.provider_environment && guide.provider_environment !== charge.environment) {
    throw new Error("Ambiente da cobrança não corresponde ao ambiente bancário da guia.");
  }
  if (guide.bank_reference && guide.bank_reference !== charge.orderId) {
    throw new Error("Guia já vinculada a outra cobrança; é proibido trocar a ordem bancária.");
  }
  if (guide.bank_payment_id && guide.bank_payment_id !== charge.paymentId) {
    throw Error("Guia já vinculada a outro pagamento bancário.");
  }
  const method=charge.paymentMethod||"boleto";
  if(guide.provider_issue_method && guide.provider_issue_method!==method)
    throw Error("Modalidade bancária divergente da reserva da guia.");
  if(method==="pix"){
    if(sandboxOnly||charge.environment!=="production"||guide.provider_issue_method!=="pix"||
       guide.barcode||guide.digitable_line||charge.barcodeContent||charge.digitableLine)
      throw Error("Pix não corresponde à modalidade oficial reservada.");
    if(charge.qrCode&&(!charge.paymentId||!isBankPixPayloadForAmount(charge.qrCode,guideCents(guide.amount)||0)))throw Error("QR Pix bancário inválido.");
    if(guide.pix_code && guide.pix_code!==charge.qrCode)throw Error("QR Pix original não pode ser substituído.");
  }
  const amount = exactChargeCents(charge.amount);
  const original = guideCents(guide.amount);
  if (amount===null || original===null || amount!==original) {
    throw new Error("Valor da cobrança não corresponde ao valor imutável da guia.");
  }
}

/** Only the API server signs a bank/provider reply. Browsers never receive the signing key. */
export function assertBankChargeAttestationReady(): string {
  const secret = String(process.env.SIGAPRO_BANK_CHARGE_SIGNING_SECRET || "").trim();
  if (!/^[a-f0-9]{64}$/.test(secret)) {
    throw new Error("Assinatura bancária segura não configurada no servidor. A cobrança não será criada.");
  }
  return secret;
}

export function signVerifiedBankCharge(guide: StoredGuide, charge: MercadoPagoGuideBoletoResult) {
  assertProviderChargeMatchesGuide(guide, charge);
  const secret = assertBankChargeAttestationReady();
  const stamp = String(Math.floor(Date.now() / 1000));
  const fields = [
    charge.paymentMethod==="pix" ? "sigapro-pix-charge-v254" : "sigapro-charge-v1", guide.municipality_id, guide.guide_number,
    String(charge.externalReference || ""), String(charge.amount || ""),
    String(charge.orderId || ""), String(charge.environment || ""),
    String(charge.paymentId || ""), String(charge.status || ""),
    String(charge.statusDetail || ""), String(charge.authenticatedAt || ""),
    ...(charge.paymentMethod==="pix" ? [String(charge.qrCode || "")] : [String(charge.barcodeContent || ""), String(charge.digitableLine || "")]),
    String(charge.ticketUrl || ""), stamp,
  ];
  if (fields.some((value) => /[\r\n]/.test(value))) {
    throw new Error("Retorno bancário contém caracteres de controle inválidos.");
  }
  const signature = createHmac("sha256", Buffer.from(secret, "hex"))
    .update(fields.join("\n"), "utf8").digest("hex");
  return { ...charge, __receipt_epoch: stamp, __receipt_mac: signature };
}

export async function persistGuideCharge(req: ApiReq, guide: StoredGuide, charge: MercadoPagoGuideBoletoResult, sandboxOnly = false) {
  assertProviderChargeMatchesGuide(guide, charge, sandboxOnly);
  const saved = await callDataApiRpc(req, sandboxOnly
    ? "qa_persist_payment_guide_provider_charge_v1"
    : charge.paymentMethod==="pix" ? "persist_payment_guide_provider_pix_v254" : "persist_payment_guide_provider_charge_v2", {
    _municipality_id: guide.municipality_id, _guide_code: guide.guide_number,
    _charge: sandboxOnly ? charge : signVerifiedBankCharge(guide, charge),
  });
  if (!saved.ok) throw new Error(`Falha ao salvar dados bancários no Neon. ${saved.error}`);
  const persisted = saved.payload as StoredGuide | null;
  if (!persisted?.id || persisted.id !== guide.id || persisted.municipality_id !== guide.municipality_id ||
      persisted.guide_number !== guide.guide_number || persisted.bank_reference !== charge.orderId ||
      persisted.payment_provider !== "mercado_pago" || persisted.provider_environment !== charge.environment ||
      persisted.process_id!==guide.process_id ||
      (charge.paymentId && persisted.bank_payment_id!==charge.paymentId) ||
      (charge.paymentMethod==="pix" && (persisted.payment_method!=="pix" || (charge.qrCode && persisted.pix_code!==charge.qrCode))) ||
      guideCents(persisted.amount)===null || guideCents(persisted.amount)!==guideCents(guide.amount)) {
    throw new Error("O Neon não confirmou a persistência da cobrança na guia original.");
  }
  return storedGuideCharge(persisted);
}
