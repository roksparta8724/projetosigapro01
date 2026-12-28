export type ProtocolModule="servicos"|"licencas";
export type ProtocolFeeRecord={module:ProtocolModule;request_id:string;kind:string;applicant:string;amount_cents:number;status:string;guide_reference?:string;guide_display_number?:string;guide_attachment_id?:string;due_date?:string;official_protocol?:string;settlement_reference?:string;review_note?:string;source:string};
export type ProtocolFeeQuote={configured:boolean;required:boolean;ready:boolean;amountCents:number|null;source?:string;record?:ProtocolFeeRecord|null};
export const feeCurrency=(cents:number|null|undefined)=>cents==null?"Não definido":new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(cents/100);
export const feeStatus=(status:string)=>({awaiting_guide:"Aguardando guia oficial",awaiting_payment:"Aguardando pagamento e conferência",documented_payment:"Pagamento conferido documentalmente",bank_confirmed:"Pagamento confirmado pelo banco",exempt:"Dispensa fundamentada",not_due:"Sem incidência prevista"}[status]??"Não confirmado");
export function feeAllowsSubmit(quote:ProtocolFeeQuote|null){return quote?.ready===true;}

/** Treat a missing, malformed or out-of-scope finance response as unavailable. */
export function confirmedFeeQuote(value:unknown,module:ProtocolModule,id:string):ProtocolFeeQuote {
 const q=value as ProtocolFeeQuote|null;
 if(!q||typeof q.configured!=="boolean"||typeof q.required!=="boolean"||typeof q.ready!=="boolean"||
   (q.amountCents!==null&&(!Number.isSafeInteger(q.amountCents)||q.amountCents<0))||
   (q.record!=null&&(q.record.module!==module||q.record.request_id!==id||!Number.isSafeInteger(q.record.amount_cents)||q.record.amount_cents<0)))
  throw Error("Consulta financeira não confirmada para este expediente.");
 if(q.required&&q.ready&&(!q.record||!["documented_payment","bank_confirmed","exempt","not_due"].includes(q.record.status)&&!q.record.official_protocol))
  throw Error("Liberação financeira sem registro confirmado.");
 return q;
}
export function confirmedFeeMutation(value:unknown,module:ProtocolModule,id:string):ProtocolFeeRecord {
 const result=value as {ok?:boolean;record?:ProtocolFeeRecord}|null;
 if(result?.ok!==true||!result.record||result.record.module!==module||result.record.request_id!==id)
  throw Error("Resultado da operação não confirmado. Consulte novamente antes de repetir.");
 return result.record;
}

export function protocolFeeBankReference(module:ProtocolModule,id:string){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error("Expediente inválido.");return "SIGAPRO-AVULSO-V154-"+module+"-"+id.toLowerCase().replace(/-/g,"");}
