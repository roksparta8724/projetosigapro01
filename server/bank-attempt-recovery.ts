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
/** Every known order must be returned and remain terminal. An incomplete,
 * duplicated or mismatched bank result cannot authorize release. */
export function parseCompleteOrderSearch(payload:unknown,reference:string,known:string[]){
 const search=record(payload),rows=search.data,paging=record(search.paging);
 // Orders API documents paging totals as decimal strings. Never coerce null,
 // empty strings, booleans, fractional values or other ambiguous metadata.
 const count=(raw:unknown):number=>typeof raw==="number"?raw:typeof raw==="string"&&/^(0|[1-9][0-9]{0,15})$/.test(raw)?Number(raw):NaN;
 const total=count(paging.total);
 const incomplete=" A reserva foi preservada.";
 if(!Array.isArray(rows))throw Error("O banco não retornou uma lista de ordens reconhecível."+incomplete);
 if(!Number.isSafeInteger(total)||total<0)throw Error("O banco não retornou um total de ordens válido."+incomplete);
 if(total!==rows.length||rows.length>100)throw Error("O banco retornou "+rows.length+" de "+total+" ordens informadas. A consulta está incompleta."+incomplete);
 if(("offset" in paging&&count(paging.offset)!==0)||("total_pages" in paging&&(![0,1].includes(count(paging.total_pages))||(total>0&&count(paging.total_pages)!==1))))throw Error("A paginação bancária não confirmou uma consulta completa."+incomplete);
 const matches=rows.map(record),ids=matches.map(o=>String(o.id));
 if(matches.some(o=>o.external_reference!==reference||!isProviderId(o.id))||new Set(ids).size!==ids.length||new Set(known).size!==known.length)throw Error("Retorno da busca divergente da guia municipal.");
 const previous=new Set(known);
 if(known.some(id=>!matches.some(o=>o.id===id&&terminal.has(String(o.status)))))throw Error("O banco não confirmou todas as tentativas anteriores encerradas. Encaminhe ao financeiro.");
 return matches.filter(o=>!previous.has(String(o.id)));
}
export function signAbsentAttempt(guide:StoredGuide,knownOrderIds:string[]){
 if(!guide.provider_issue_reserved_at||!guide.provider_issue_method||knownOrderIds.some(id=>!isProviderId(id)))throw Error("Reserva ou histórico inválidos.");
 const epoch=String(Math.floor(Date.now()/1000)),generation=String(guide.provider_attempt_generation??0),reservedAt=guide.provider_issue_reserved_at,method=guide.provider_issue_method;
 const fields=["sigapro-absent-attempt-v261",guide.municipality_id,guide.id,guide.guide_number,generation,reservedAt,method,knownOrderIds.join(","),"2",epoch];
 if(fields.some(f=>/[\r\n]/.test(f)))throw Error("Comprovação inválida.");
 const mac=createHmac("sha256",Buffer.from(assertBankChargeAttestationReady(),"hex")).update(fields.join("\n")).digest("hex");
 return {generation,reservedAt,method,knownOrderIds,searchCount:2,epoch,mac};
}
async function bankGet(path:string,token:string){
 let response:Response;
 try { response=await fetch("https://api.mercadopago.com"+path,{method:"GET",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000),headers:{Accept:"application/json",Authorization:"Bearer "+token}}); }
 catch { throw Error("O Mercado Pago não respondeu à consulta no prazo. A guia e a reserva foram preservadas. Tente Conferir tentativa anterior novamente; não crie outro processo."); }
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
 const history=await callDataApiRpc<Array<{generation:number;orderId:string|null}>>(req,"get_bank_attempt_history_v261",{_municipality_id:municipalityId,_guide_code:guideCode});
 if(!history.ok||!Array.isArray(history.payload)||history.payload.length!==(guide.provider_attempt_generation??0)||history.payload.some((row,i)=>!row||row.generation!==i||(row.orderId!==null&&!isProviderId(row.orderId))))throw Error("Histórico bancário não confirmado.");
 const known=history.payload.flatMap(row=>row.orderId===null?[]:[row.orderId]);
 const searchOrders=async()=>{
  const params=new URLSearchParams({begin_date:new Date(created-60000).toISOString(),end_date:new Date().toISOString(),external_reference:guide.guide_number,page:"1",page_size:"100"});
  return parseCompleteOrderSearch(await bankGet("/v1/orders?"+params.toString(),resolved.token),guide.guide_number,known);
 };
 const pending=await searchOrders();
 if(pending.length===0){
  // A lost create response may be indexed late. Do not release an immediate
  // empty search. All historical orders must be present and terminal in both
  // authenticated complete responses, with no unknown order in either.
  if(now-reserved<30*60000)throw Error("Nenhuma nova ordem localizada. Aguarde 30 minutos desde a tentativa para a confirmação segura; não gere outro processo.");
  const checked=await searchOrders();
  if(checked.length!==0)throw Error("Uma nova ordem foi localizada durante a conferência. Consulte a mesma guia novamente.");
  const proof=signAbsentAttempt(guide,known);
  const released=await callDataApiRpc<{released:boolean;guideId:string;generation:number}>(req,"release_absent_payment_attempt_v261",{_municipality_id:municipalityId,_guide_code:guideCode,_proof:proof});
  if(!released.ok||released.payload?.released!==true||released.payload.guideId!==guide.id||released.payload.generation!==(guide.provider_attempt_generation??0)+1)
   throw Error("Não foi possível registrar a conferência de ausência de ordem. "+(released.error||""));
  return {ok:true,outcome:"released",message:"O Mercado Pago confirmou em duas consultas completas que não há nova ordem para esta guia. A reserva foi liberada; use a mesma guia para escolher Pix ou boleto."};
 }
 if(pending.length!==1)throw Error("Há mais de uma ordem para a mesma guia. A conferência financeira é necessária.");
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
