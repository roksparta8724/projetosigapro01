import {readBankJson} from "./bank-json-response.js";
/** Read-only, fail-closed, bank-confirmed Orders observation for production. */
export type MpOrderObservation = {
  fetched:boolean;status:string;reference:string;currency:string;amount:number|null;
  statusDetail?:string;paidAmount?:number|null;paymentId?:string;
  transactionStatus?:string;transactionStatusDetail?:string;
  transactionAmount?:number|null;transactionPaidAmount?:number|null;
  accredited?:boolean;paymentMethod?:string;
};
function money(value:unknown):number|null {
 const raw=typeof value==="string"||typeof value==="number"?String(value):"";
 if(!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(raw))return null;
 const [whole,fraction=""]=raw.split(".");
 const cents=Number(whole)*100+Number(fraction.padEnd(2,"0"));
 // Municipal guide amounts must be exactly representable as cents.
 return Number.isSafeInteger(cents)&&cents<=999_999_999_999?cents/100:null;
}
function sameCents(...values:(number|null)[]):boolean {
 return values.length>0 && values.every(v=>v!==null&&v>0&&Math.round(v*100)===Math.round(values[0]! *100));
}
export async function fetchMunicipalMpOrder(orderId:string,token:string):Promise<MpOrderObservation>{
 const response=await fetch("https://api.mercadopago.com/v1/orders/"+encodeURIComponent(orderId),{
  method:"GET",headers:{Accept:"application/json",Authorization:`Bearer ${token}`},
  redirect:"error",cache:"no-store",signal:AbortSignal.timeout(6500),
 });
 if(!response.ok) return {fetched:false,status:"provider_http_"+response.status,reference:"",currency:"",amount:null};
 const raw=await readBankJson(response).catch(()=>null) as Record<string,unknown>|null;
 if(!raw||String(raw.id||"").toLowerCase()!==orderId.toLowerCase()) return {fetched:false,status:"provider_order_mismatch",reference:"",currency:"",amount:null};
 const amount=money(raw.total_amount);
 const paidAmount=money(raw.total_paid_amount);
 // Orders v1 returns "currency" (e.g. BRL). Older provider shapes may
 // use "currency_id". Reject contradictory values rather than guess a unit.
 const officialCurrency=typeof raw.currency==="string"?raw.currency.trim():"";
 const legacyCurrency=typeof raw.currency_id==="string"?raw.currency_id.trim():"";
 const currency=officialCurrency&&legacyCurrency&&officialCurrency!==legacyCurrency
  ?"":officialCurrency||legacyCurrency;
 const status=String(raw.status||"").slice(0,96);
 const statusDetail=String(raw.status_detail||"").slice(0,96);
 const transactions=raw.transactions && typeof raw.transactions==="object"
  ?raw.transactions as Record<string,unknown>:null;
 const payments=transactions?.payments;
 const chargebacks=transactions?.chargebacks;
 const refunds=transactions?.refunds;
 // A municipal guide has ONE provider-issued PIX payment. Missing transaction
 // evidence, partial refunds and chargebacks must never trigger officialization.
 const single=Array.isArray(payments)&&payments.length===1 &&
   payments[0]&&typeof payments[0]==="object"
   ?payments[0] as Record<string,unknown>:null;
 const method=single?.payment_method && typeof single.payment_method==="object"
  ?single.payment_method as Record<string,unknown>:null;
 // Orders API can omit currency; an online Brazilian PIX bank transfer
 // is BRL. This exception MUST NOT apply to boleto, cards or missing evidence.
 const verifiedCurrency=currency || (!officialCurrency && !legacyCurrency &&
   raw.country_code==="BRA" && raw.type==="online" &&
   method?.id==="pix" && method?.type==="bank_transfer"?"BRL":"");
 const paymentId=single&&typeof single.id==="string"?single.id.slice(0,100):"";
 const transactionStatus=String(single?.status||"").slice(0,96);
 const transactionStatusDetail=String(single?.status_detail||"").slice(0,96);
 const transactionAmount=money(single?.amount);
 const transactionPaidAmount=money(single?.paid_amount);
 const absentOrEmpty=(value:unknown)=>value==null||(Array.isArray(value)&&value.length===0);
 const noChargeback=[chargebacks,raw.chargebacks,single?.chargebacks].every(absentOrEmpty);
 const noRefund=[refunds,raw.refunds,single?.refunds].every(absentOrEmpty)&&
   [raw.total_refunded_amount,single?.refunded_amount,single?.amount_refunded].every(v=>v===undefined||money(v)===0);
 // Only the two supported municipal collection methods may credit a guide.
 // They must also match the original order/payment, exact cents and any
 // reversal checks. Cards and other transfer methods remain unrecognized.
 const verifiedMethod=(method?.id==="pix"&&method?.type==="bank_transfer") ||
   (method?.id==="boleto"&&method?.type==="ticket");
 const accredited=status==="processed"&&statusDetail==="accredited" &&
   transactionStatus==="processed"&&transactionStatusDetail==="accredited" &&
   verifiedMethod && verifiedCurrency==="BRL"&&(!raw.country_code||raw.country_code==="BRA") &&
   /^[A-Za-z0-9_-]{6,100}$/.test(paymentId) &&
   sameCents(amount,paidAmount,transactionAmount,transactionPaidAmount) &&
   noChargeback&&noRefund;
 return {fetched:true,status,statusDetail,reference:String(raw.external_reference||"").slice(0,160),
  currency:verifiedCurrency.slice(0,12),amount,paidAmount,paymentId,transactionStatus,
  transactionStatusDetail,transactionAmount,transactionPaidAmount,accredited,paymentMethod:verifiedMethod?String(method?.id):undefined};
}

