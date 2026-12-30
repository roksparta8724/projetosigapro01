import {toast} from "sonner";

/** A notification represents an explicit user operation, never an inferred database write.
 * Only call success after the operation's authoritative response/read-back has been checked. */
export function beginActionFeedback(pending="Processando solicitação…") {
 const id=toast.loading(pending,{description:"Aguarde a conclusão antes de repetir a ação.",duration:Infinity});
 let settled=false;
 const finish=(variant:"success"|"error"|"warning"|"info",title:string,description?:string)=>{
  if(settled)return;
  settled=true;
  toast[variant](title,{id,description,duration:variant==="error"||variant==="warning"?10000:6500,closeButton:true});
 };
 return {
  success:(title:string,description?:string)=>finish("success",title,description),
  error:(title="Operação não confirmada",description="Confira a mensagem na tela e consulte a situação antes de repetir.")=>finish("error",title,description),
  warning:(title:string,description?:string)=>finish("warning",title,description),
  // Used for reads or an operation without a specific independently verified outcome.
  complete:(title="Confira o resultado da operação",description="Veja os dados na tela. Se não houver confirmação, consulte antes de repetir.")=>finish("info",title,description),
  dismiss:()=>{if(!settled){settled=true;toast.dismiss(id);}}
 };
}
export function validationFeedback(message="Confira os campos indicados antes de continuar.") {
 toast.warning("Preenchimento necessário",{id:"sigapro-form-validation",description:message,duration:7000,closeButton:true});
}
