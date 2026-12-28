import {createHmac} from "node:crypto";
import {exactProviderCents,isProviderId} from "./bank-provider-contract.js";
import {readBankJson} from "./bank-json-response.js";
import {assertBankChargeAttestationReady,assertGuideProviderWriteAccess,readStoredGuide,persistGuideCharge,type StoredGuide} from "./guide-persistence.js";
import {assertProductionBankIssueAllowed} from "./mercadopago-payer.js";
import {resolveMercadoPagoMunicipalAccessToken} from "./municipal-payment.js";
import {callDataApiRpc,type ApiReq} from "./municipal-storage.js";

const record=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const terminal=new Set(["failed","canceled","rejected"]);
const safeCode=(value:unknown)=>typeof value==="string"&&/^[A-Za-z][A-Za-z0-9_-]{0,99}$/.test(value)?value:"";

/** Only codes, never raw provider messages (which may include payer data). */
export function bankFailureCodes(payload:unknown):string[]{
 const result=new Set<string>();
 function visit(value:unknown,depth:number){
  if(depth>7||result.size>=12)return;
  if(Array.isArray(value)){value.slice(0,20).forEach(v=>visit(v,depth+1));return;}
  const row=record(value);
  for(const key of ["code","error","status_detail","statusDetail"]){
   const code=safeCode(row[key]);if(code&&!["failed","rejected","status_detail","canceled"].includes(code))result.add(code);
  }
  for(const key of ["errors","cause","causes","details","data","transactions","payments","order"])visit(row[key],depth+1);
 }
 visit(payload,0);return [...result].slice(0,8);
}
export function describeBankFailure(codes:string[],requestId?:string):string{
 const hints= codes.flatMap(code=>{
  if(/same_payer|payer.*collector|collector.*payer|self.payment|payer.*seller/i.test(code))return ["O banco não permite pagar utilizando a mesma conta que recebe. Use uma conta pagadora distinta e não altere o CPF do contribuinte."];
  if(/invalid.*(cpf|identification|payer|email)|invalid_customer/i.test(code))return ["Confira o cadastro verdadeiro do titular."];
  if(/pix.*key|key.*pix|pix.*not.*(enabled|registered)/i.test(code))return ["A conta recebedora precisa ter Pix habilitado e uma chave Pix cadastrada."];
  if(/amount.*(min|limit)|minimum.*amount/i.test(code))return ["O valor da taxa não atende ao limite aceito pelo banco; o setor financeiro deve verificar a configuração."];
  if(/processing_error|internal_error|internal_server_error/i.test(code))return ["O banco encontrou erro de processamento. Consulte a tentativa antes de emitir novamente."];
  return [];
 });
 return ["O Mercado Pago não disponibilizou uma cobrança pagável.",...new Set(hints),
  codes.length?"Motivo informado pelo banco: "+codes.join(", ")+".":"O banco não informou a causa específica.",
  requestId?"Protocolo de atendimento bancário: "+requestId+".":"",
 ].filter(Boolean).join(" ");
}
export function verifiedTerminalFailure(payload:unknown,guide:StoredGuide){
 const o=record(payload), tx=record(o.transactions), list=tx.payments;
 if(!isProviderId(o.id)||o.external_reference!==guide.guide_number||
    exactProviderCents(o.total_amount)!==exactProviderCents(guide.amount)||
    !terminal.has(String(o.status))||!Array.isArray(list)||list.length!==1)return null;
 const p=record(list[0]), m=record(p.payment_method);
 if(!isProviderId(p.id)||!terminal.has(String(p.status))||
    exactProviderCents(p.amount)!==exactProviderCents(guide.amount)||
    m.id!==guide.provider_issue_method||m.type!==(guide.provider_issue_method==="pix"?"bank_transfer":"ticket")||
    [m.qr_code,m.qr_code_base64,m.barcode_content,m.digitable_line,m.ticket_url].some(Boolean)||
    (p.paid_amount!=null&&Number(p.paid_amount)!==0)||(o.paid_amount!=null&&Number(o.paid_amount)!==0))return null;
 return {orderId:o.id,status:String(o.status),detail:safeCode(p.status_detail)||safeCode(o.status_detail)||"terminal_failure",codes:bankFailureCodes(o)};
}
export function signFailedAttempt(guide:StoredGuide,proof:NonNullable<ReturnType<typeof verifiedTerminalFailure>>){
 if(!guide.provider_issue_reserved_at||!guide.provider_issue_method)throw Error("Reserva não localizada.");
 const epoch=String(Math.floor(Date.now()/1000)), generation=String(guide.provider_attempt_generation??0);
 const reservedAt=guide.provider_issue_reserved_at,method=guide.provider_issue_method;
 const fields=["sigapro-failed-attempt-v258",guide.municipality_id,guide.id,guide.guide_number,generation,reservedAt,method,proof.orderId,proof.status,proof.detail,epoch];
 if(fields.some(f=>/[\r\n]/.test(f)))throw Error("Comprovação inválida.");
 const mac=createHmac("sha256",Buffer.from(assertBankChargeAttestationReady(),"hex")).update(fields.join("\n")).digest("hex");
 return {orderId:proof.orderId,status:proof.status,detail:proof.detail,generation,reservedAt,method,epoch,mac};
}
async function bankGet(path:string,token:string){
 const response=await fetch("https://api.mercadopago.com"+path,{method:"GET",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000),headers:{Accept:"application/json",Authorization:"Bearer "+token}});
 const data=await readBankJson(response).catch(()=>null);
 if(!response.ok||!data)throw Error("O banco não confirmou a consulta da tentativa anterior (HTTP "+response.status+"). Nenhuma nova cobrança foi criada.");
 return data;
}
/** Read-only bank reconciliation. Never sends a create POST or abandons an
 * ambiguous order. A fresh attempt requires a new explicit user instruction. */
export async function reviewFailedBankAttempt(req:ApiReq,municipalityId:string,guideCode:string){
 const guide=await readStoredGuide(req,municipalityId,guideCode);
 await assertGuideProviderWriteAccess(req,guide);
 assertProductionBankIssueAllowed(guide);
 if(!guide.provider_issue_method||!guide.provider_issue_reserved_at||guide.bank_reference||guide.bank_payment_id||guide.original_pdf_key||guide.document_snapshot)
  throw Error("A guia não possui uma tentativa sem vínculo para conferir.");
 const reserved=Date.parse(guide.provider_issue_reserved_at),now=Date.now(),created=Date.parse(guide.created_at);
 if(!Number.isFinite(reserved)||!Number.isFinite(created)||now-reserved<60000||now-created>29*86400000)
  throw Error("Aguarde um minuto após a última tentativa ou solicite conferência ao financeiro para guias antigas.");
 const resolved=await resolveMercadoPagoMunicipalAccessToken(req,municipalityId);
 if(resolved.environment!=="production")throw Error("Consulta exige a credencial municipal de produção.");
 const params=new URLSearchParams({begin_date:new Date(created-60000).toISOString(),end_date:new Date(now).toISOString(),external_reference:guide.guide_number,page:"1",page_size:"100"});
 const search=record(await bankGet("/v1/orders?"+params.toString(),resolved.token));
 const rows=search.data,paging=record(search.paging),total=Number(paging.total);
 if(!Array.isArray(rows)||!Number.isSafeInteger(total)||total!==rows.length||total>100)
  throw Error("O banco não confirmou a lista completa de ordens. A reserva foi preservada.");
 const matches=rows.map(record);
 if(matches.some(o=>o.external_reference!==guide.guide_number||!isProviderId(o.id)))throw Error("Retorno da busca divergente da guia municipal.");
 const history=await callDataApiRpc<string[]>(req,"get_reviewed_bank_attempts_v258",{_municipality_id:municipalityId,_guide_code:guideCode});
 if(!history.ok||!Array.isArray(history.payload)||history.payload.length!==(guide.provider_attempt_generation??0)||history.payload.some(id=>!isProviderId(id)))throw Error("Histórico bancário não confirmado.");
 const previous=new Set(history.payload);
 if(matches.some(o=>previous.has(String(o.id))&&!terminal.has(String(o.status))))throw Error("Uma tentativa anterior mudou de situação no banco. Encaminhe ao financeiro.");
 const pending=matches.filter(o=>!previous.has(String(o.id)));
 if(pending.length!==1)throw Error(pending.length===0?"O banco não encontrou uma ordem para esta referência. A reserva foi preservada; nenhuma nova cobrança foi criada.":"Há mais de uma ordem para a mesma guia. A conferência financeira é necessária.");
 const order=pending[0];
 const full=await bankGet("/v1/orders/"+encodeURIComponent(String(order.id)),resolved.token);
 if(record(full).id!==order.id)throw Error("O identificador bancário não corresponde à consulta.");
 const failure=verifiedTerminalFailure(full,guide);
 if(failure){
  const proof=signFailedAttempt(guide,failure);
  const released=await callDataApiRpc<{released:boolean;guideId:string;generation:number}>(req,"release_failed_payment_attempt_v258",{_municipality_id:municipalityId,_guide_code:guideCode,_proof:proof});
  if(!released.ok||released.payload?.released!==true||released.payload.guideId!==guide.id||released.payload.generation!==(guide.provider_attempt_generation??0)+1)
   throw Error("Não foi possível liberar a reserva com segurança. "+(released.error||""));
  return {ok:true,outcome:"released",message:describeBankFailure(failure.codes.length?failure.codes:[failure.detail])+" A tentativa anterior foi encerrada pelo banco. A mesma guia pode ser emitida novamente, por Pix ou boleto."};
 }
 // Existing valid order is recovered and attested, never replaced.
 const {extractMercadoPagoGuideResult}=await import("./mercadopago.js");
 const result=extractMercadoPagoGuideResult(full,"production",guide.guide_number,Number(guide.amount).toFixed(2),guide.provider_issue_method);
 if(result.ok&&result.orderId&&!terminal.has(String(result.status))){
  await persistGuideCharge(req,guide,result);
  return {ok:true,outcome:"registered",message:"A ordem anterior foi localizada e vinculada à guia. Consulte o documento bancário existente."};
 }
 throw Error(describeBankFailure(bankFailureCodes(full))+" A reserva permanece protegida até a conferência financeira.");
}
