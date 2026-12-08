export type ProtocolModule="servicos"|"licencas";
export type ProtocolFeeRecord={module:ProtocolModule;request_id:string;kind:string;applicant:string;amount_cents:number;status:string;guide_reference?:string;guide_attachment_id?:string;due_date?:string;official_protocol?:string;settlement_reference?:string;review_note?:string;source:string};
export type ProtocolFeeQuote={configured:boolean;required:boolean;ready:boolean;amountCents:number|null;source?:string;record?:ProtocolFeeRecord|null};
export const feeCurrency=(cents:number|null|undefined)=>cents==null?"Não definido":new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(cents/100);
export const feeStatus=(status:string)=>({awaiting_guide:"Aguardando guia oficial",awaiting_payment:"Aguardando pagamento e conferência",documented_payment:"Pagamento conferido documentalmente",exempt:"Dispensa fundamentada",not_due:"Sem incidência prevista"}[status]??"Não confirmado");
export function feeAllowsSubmit(quote:ProtocolFeeQuote|null){return quote?.ready===true;}
