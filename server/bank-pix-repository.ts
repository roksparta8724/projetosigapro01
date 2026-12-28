/** Dedicated future bank worker repository. Only the three restricted SQL
 * functions are used; no table access or browser-facing settlement route. */
import type {BankPixConnection,BankPixGuide,BankPixRepository,ReconciliationResult} from "./bank-pix-reconciliation.js";
import {pixCentsToMoney} from "./standard-pix-collection.js";
type Db={query(sql:string,args:unknown[]):Promise<{rows:Array<Record<string,unknown>>}>};
export function createBankPixRepository(db:Db):BankPixRepository{
 async function find<T>(sql:string,args:unknown[]):Promise<T|null>{
  const r=await db.query(sql,args);
  if(r.rows.length!==1||r.rows[0].value==null)return null;
  const v=r.rows[0].value;
  if(typeof v!=="object"||Array.isArray(v))throw Error("BANK_PIX_DB_CONTRACT_INVALID");
  return v as T;
 }
 return {
  loadGuide:(municipalityId,guideId)=>find<BankPixGuide>("SELECT sigapro_private.get_bank_pix_guide_v264($1::uuid,$2::uuid) AS value",[municipalityId,guideId]),
  loadConnection:(municipalityId,connectionId)=>find<BankPixConnection>("SELECT sigapro_private.get_bank_pix_connection_v264($1::uuid,$2::uuid) AS value",[municipalityId,connectionId]),
  async settleVerifiedReceipt(e){
   const r=await find<ReconciliationResult>(`SELECT sigapro_private.settle_bank_pix_receipt_v264(
    $1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::text,$9::text,$10::numeric,
    $11::timestamptz,$12::timestamptz,$13::text,$14::text) AS value`,
    [e.municipalityId,e.guideId,e.connectionId,e.credentialVersion,e.bankCode,e.beneficiaryDocument,e.pixKey,e.txid,e.endToEndId,
     pixCentsToMoney(e.amountCents),e.receivedAt,e.observedAt,e.evidenceSha256,e.originalPdfSha256]);
   if(!r||typeof r.status!=="string"||typeof r.settled!=="boolean"||
      (r.settled!==["settled","already_settled"].includes(r.status)))throw Error("BANK_PIX_SETTLEMENT_UNCONFIRMED");
   return r;
  },
 };
}
