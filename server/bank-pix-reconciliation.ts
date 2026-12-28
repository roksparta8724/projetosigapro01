/**
 * Shared API Pix receipt reconciliation. An adapter is installed by the server
 * after bank-specific homologation; neither an arbitrary URL nor the caller
 * can select credentials or attest a receipt. Webhooks are only wake-up signals.
 */
import {createHash} from "node:crypto";
import {inspectStandardPixCharge,pixMoneyToCents,type PixGuideExpectation} from "./standard-pix-collection.js";

export type BankPixConnection = {
  id:string; municipalityId:string; bankCode:string; adapterCode:string;
  environment:"production"|"test"; status:"active"|"pending"|"disabled";
  beneficiaryDocument:string; pixKey:string; credentialVersion:string;
};
export type BankPixGuide = PixGuideExpectation & {
  connectionId:string; bankCode:string; beneficiaryDocument:string;
  environment:"production"|"test"; mode:"static"|"dynamic"; issuedAt:string;
  originalPdfSha256:string|null;
};
export type BankPixAdapter = {
  readonly code:string;
  readonly bankCode:string;
  /** Use the bank's verified API with the tenant-scoped credential version.
   * Verify account/key ownership; for static Pix query GET /pix/{endToEndId};
   * for dynamic additionally GET /cob/{txid}. Never echo a webhook body. */
  queryReceipt(connection:BankPixConnection, guide:BankPixGuide, endToEndId:string):Promise<{
    receipt:unknown; charge?:unknown;
    verifiedAccount:{bankCode:string;beneficiaryDocument:string;pixKey:string};
  }>;
};
export type VerifiedPixReceipt = {
  municipalityId:string; guideId:string; connectionId:string; credentialVersion:string;
  bankCode:string; beneficiaryDocument:string; pixKey:string; txid:string;
  endToEndId:string; amountCents:number; receivedAt:string; observedAt:string;
  evidenceSha256:string; originalPdfSha256:string;
};
export type ReconciliationResult = {status:string;settled:boolean};
export type BankPixRepository = {
  /** Both lookups MUST be from the DB, not request data. */
  loadGuide(municipalityId:string,guideId:string):Promise<BankPixGuide|null>;
  loadConnection(municipalityId:string,connectionId:string):Promise<BankPixConnection|null>;
  /** Restricted worker RPC; atomically locks connection + guide, repeats identity,
   * amount and original PDF checks, claims the globally unique E2E, records
   * evidence and marks paid. Existing officialization/triage triggers execute.
   * Must be idempotent, never apply a receipt to a different guide. */
  settleVerifiedReceipt(evidence:VerifiedPixReceipt):Promise<ReconciliationResult>;
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const e2e=/^E[A-Za-z0-9]{31}$/;
const sha=/^[a-f0-9]{64}$/;
const doc=/^(?:[0-9]{11}|[0-9]{14})$/;
const bank=/^[0-9]{3}$/;
const object=(x:unknown):Record<string,unknown>|null=>x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:null;
const instant=(x:unknown)=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)?Date.parse(x):NaN;
const deny=(status:string):ReconciliationResult=>({status,settled:false});

export async function reconcileBankPix(
  repositories:BankPixRepository,
  installedAdapters:ReadonlyMap<string,BankPixAdapter>,
  input:{municipalityId:string;guideId:string;endToEndId:string},
  now=Date.now,
):Promise<ReconciliationResult>{
  if(!uuid.test(input.municipalityId)||!uuid.test(input.guideId)||!e2e.test(input.endToEndId))return deny("invalid_reference");
  const guide=await repositories.loadGuide(input.municipalityId,input.guideId);
  if(!guide||guide.municipalityId!==input.municipalityId||guide.guideId!==input.guideId||
     guide.environment!=="production"||!uuid.test(guide.connectionId)||!bank.test(guide.bankCode)||
     !doc.test(guide.beneficiaryDocument)||!guide.pixKey||guide.pixKey.length>77||guide.pixKey.trim()!==guide.pixKey||
     !["static","dynamic"].includes(guide.mode)||
     !Number.isSafeInteger(guide.amountCents)||guide.amountCents<=0||guide.amountCents>999_999_999_999||
     !(guide.mode==="static"?/^[A-Za-z0-9]{1,25}$/:/^[A-Za-z0-9]{26,35}$/).test(guide.txid)||
     !Number.isFinite(instant(guide.issuedAt)))return deny("guide_mismatch");
  if(!guide.originalPdfSha256||!sha.test(guide.originalPdfSha256))return deny("awaiting_original_pdf");
  const connection=await repositories.loadConnection(guide.municipalityId,guide.connectionId);
  if(!connection||connection.id!==guide.connectionId||connection.municipalityId!==guide.municipalityId||
     connection.bankCode!==guide.bankCode||connection.environment!=="production"||connection.status!=="active"||
     connection.beneficiaryDocument!==guide.beneficiaryDocument||connection.pixKey!==guide.pixKey||
     !connection.credentialVersion)return deny("bank_not_active");
  const adapter=installedAdapters.get(connection.adapterCode);
  if(!adapter||adapter.code!==connection.adapterCode||adapter.bankCode!==connection.bankCode)return deny("adapter_not_homologated");
  let observed:Awaited<ReturnType<BankPixAdapter["queryReceipt"]>>;
  try{observed=await adapter.queryReceipt(connection,guide,input.endToEndId)}
  catch{return deny("bank_query_unavailable")}
  const account=observed?.verifiedAccount;
  if(!account||account.bankCode!==guide.bankCode||account.beneficiaryDocument!==guide.beneficiaryDocument||
     account.pixKey!==guide.pixKey)return deny("beneficiary_mismatch");
  const receipt=object(observed.receipt);
  if(!receipt||receipt.endToEndId!==input.endToEndId||receipt.txid!==guide.txid||
     (receipt.chave!==undefined&&receipt.chave!==guide.pixKey))return deny("receipt_mismatch");
  if(pixMoneyToCents(receipt.valor)!==guide.amountCents)return deny("amount_mismatch");
  if(receipt.devolucoes!==undefined&&(!Array.isArray(receipt.devolucoes)||receipt.devolucoes.length!==0))
    return deny("refund_or_invalid_receipt");
  const received=instant(receipt.horario);
  const observedAt=now();
  if(!Number.isFinite(received)||!Number.isFinite(observedAt)||received<instant(guide.issuedAt)||received>observedAt+300_000)
    return deny("receipt_time_mismatch");
  if(guide.mode==="dynamic"){
    const candidate=inspectStandardPixCharge(observed.charge,guide);
    // Require the exact single full receipt; partial or multiple credits are
    // exceptions, not a licence to automatically cancel or refund a tax.
    if(!candidate.candidate||candidate.endToEndIds.length!==1||candidate.endToEndIds[0]!==input.endToEndId)
      return deny("charge_not_fully_settled");
  }
  const evidenceSha256=createHash("sha256").update(JSON.stringify({
    bankCode:guide.bankCode,connectionId:connection.id,credentialVersion:connection.credentialVersion,
    beneficiaryDocument:guide.beneficiaryDocument,txid:guide.txid,endToEndId:input.endToEndId,
    amount:receipt.valor,receivedAt:new Date(received).toISOString(),originalPdfSha256:guide.originalPdfSha256,
  })).digest("hex");
  return repositories.settleVerifiedReceipt({
    municipalityId:guide.municipalityId,guideId:guide.guideId,connectionId:connection.id,
    credentialVersion:connection.credentialVersion,bankCode:guide.bankCode,
    beneficiaryDocument:guide.beneficiaryDocument,pixKey:guide.pixKey,txid:guide.txid,
    endToEndId:input.endToEndId,amountCents:guide.amountCents,receivedAt:new Date(received).toISOString(),
    observedAt:new Date(observedAt).toISOString(),evidenceSha256,originalPdfSha256:guide.originalPdfSha256,
  });
}
