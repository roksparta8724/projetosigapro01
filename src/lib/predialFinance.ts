export type PredialFeePolicy={required:boolean;amountCents?:number|null;source:string};
export type PredialGuide={reference:string;amountCents:number;dueDate:string;method:string;attachmentId:string;documentHash:string};
export type PredialReview={status:"documented_payment"|"exempt"|"rejected";reference:string;note:string;reviewerName:string};
export type PredialFinanceFields={fee_snapshot_v140?:PredialFeePolicy|null;fee_guide_v140?:PredialGuide|null;fee_review_v140?:PredialReview|null};
export const predialMoney=(cents:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(cents/100);
export const predialFeeClosed=(r:PredialFinanceFields)=>["documented_payment","exempt"].includes(r.fee_review_v140?.status??"");
export const predialCompletionAllowed=(r:PredialFinanceFields)=>r.fee_snapshot_v140?.required!==true||predialFeeClosed(r);
export function predialFeeLabel(r:PredialFinanceFields){
 if(!r.fee_snapshot_v140)return "Sem cobrança registrada";
 if(!r.fee_snapshot_v140.required)return r.fee_snapshot_v140.source.startsWith("Sem política de cobrança cadastrada")?"Cobrança não configurada":"Sem cobrança prevista";
 if(r.fee_review_v140?.status==="documented_payment")return "Pagamento conferido documentalmente";
 if(r.fee_review_v140?.status==="exempt")return "Dispensa fundamentada";
 if(r.fee_review_v140?.status==="rejected")return "Conferência pendente";
 return r.fee_guide_v140?"Aguardando pagamento / conferência":"Aguardando guia oficial";
}
