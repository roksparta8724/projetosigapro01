import {useId,useRef,useState} from "react";
import {ShieldCheck} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {ActionFeedbackNotice,type ActionFeedbackState} from "./ActionFeedbackNotice";
import {beginActionFeedback,validationFeedback} from "@/lib/actionFeedback";

export type LicenseUnitPermission = {
 departmentId:string;departmentName:string;canConsult:boolean;authorityId:string|null;legalBasis:string|null;
 updatedAt:string|null;authorityEligible:boolean;candidates:{id:string;name:string}[];
};
export type LicenseUnitPermissionChange = {departmentId:string;canConsult:boolean;authorityId:string|null;legalBasis:string;expectedUpdatedAt:string|null};
export class PermissionSaveUncertain extends Error {}
export function confirmedUnitPermission(units:LicenseUnitPermission[]|undefined,change:LicenseUnitPermissionChange){
 const unit=units?.find(x=>x.departmentId===change.departmentId);
 return unit&&unit.updatedAt&&unit.updatedAt!==change.expectedUpdatedAt&&unit.canConsult===change.canConsult&&unit.authorityId===change.authorityId&&unit.legalBasis===change.legalBasis?unit:null;
}
export function LicenseUnitPermissions({units,busy,onSave,onRefresh}:{units:LicenseUnitPermission[];busy:boolean;onSave:(value:LicenseUnitPermissionChange)=>Promise<void>|void;onRefresh?:()=>Promise<void>}){
 const [selected,setSelected]=useState("");
 const unit=units.find(x=>x.departmentId===selected);
 return <div className="ml97-stack">
  <p className="text-sm text-muted-foreground">Defina o acesso por unidade, inclusive Fiscalização. As permissões adicionais começam desabilitadas e não alteram as atribuições existentes de Urbanismo, Protocolo ou Financeiro.</p>
  <label className="ml97-field">Unidade municipal<select value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">Selecione a unidade responsável</option>{units.map(x=><option key={x.departmentId} value={x.departmentId}>{x.departmentName}{x.canConsult||x.authorityId?" · configurada":""}</option>)}</select></label>
  {unit&&<PermissionEditor key={unit.departmentId+":"+unit.updatedAt} unit={unit} busy={busy} onSave={onSave} onRefresh={onRefresh}/>}
  {!units.length&&<p role="status" className="ml97-note">Nenhuma unidade operacional elegível. Confira o organograma municipal.</p>}
 </div>;
}
function PermissionEditor({unit,busy,onSave,onRefresh}:{unit:LicenseUnitPermission;busy:boolean;onSave:(value:LicenseUnitPermissionChange)=>Promise<void>|void;onRefresh?:()=>Promise<void>}){
 const [consult,setConsult]=useState(unit.canConsult);
 const [issue,setIssue]=useState(!!unit.authorityId);
 const [authority,setAuthority]=useState(unit.authorityId??"");
 const [basis,setBasis]=useState(unit.legalBasis??"");
 const [attempted,setAttempted]=useState(false);
 const [state,setState]=useState<ActionFeedbackState|null>(null);
 const lock=useRef(false),basisRef=useRef<HTMLTextAreaElement>(null);
 const feedbackId=useId(),basisErrorId=useId();
 const eligible=unit.candidates.some(x=>x.id===authority);
 const basisValid=basis.trim().length>=5&&basis.trim().length<=2000;
 const changed=consult!==unit.canConsult||(issue?authority:null)!==unit.authorityId||basis.trim()!==(unit.legalBasis??"");
 const pending=state?.kind==="pending";
 const disabled=busy||pending;
 const uncertain=state?.kind==="warning";
 const missingBasis=attempted&&!basisValid;
 const savedDate=unit.updatedAt?new Date(unit.updatedAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}):"";
 const status:ActionFeedbackState=state??(changed?{kind:"dirty",title:"Alterações ainda não salvas",description:issue&&!eligible?"Selecione o servidor designado antes de salvar.":!basisValid?"Preencha o fundamento da autorização ou revogação para salvar.":"Salve para aplicar as novas permissões."}:unit.updatedAt?{kind:"success",title:"Permissões salvas no banco",description:"Última atualização: "+savedDate+". "+(unit.authorityId&&!unit.authorityEligible?"A designação não está ativa; confira o servidor.":"As opções exibidas correspondem à configuração registrada.")}:{kind:"idle",title:"Nenhuma autorização adicional registrada",description:"Selecione as permissões desejadas e salve a configuração."});
 function edit(){setAttempted(false);if(!uncertain)setState(null);}
 async function save(){
  if(lock.current||disabled||!changed||uncertain)return;
  setAttempted(true);
  if(!basisValid||issue&&!eligible){
   validationFeedback(!basisValid?"Informe o fundamento da autorização ou revogação (mínimo de 5 caracteres).":"Selecione um fiscal ou supervisor ativo.");
   if(!basisValid)basisRef.current?.focus();
   return;
  }
  lock.current=true;setState({kind:"pending",title:"Salvando permissões…",description:"Aguardando confirmação do banco institucional."});
  const feedback=beginActionFeedback("Salvando permissões da unidade…");
  try{
   const result=onSave({departmentId:unit.departmentId,canConsult:consult,authorityId:issue?authority:null,legalBasis:basis.trim(),expectedUpdatedAt:unit.updatedAt});
   // A callback without a confirmation promise cannot prove a write.
   if(!result){feedback.dismiss();setState(null);return;}
   await result;
   feedback.success("Permissões salvas com sucesso","Configuração confirmada no banco institucional.");
   setState({kind:"success",title:"Permissões salvas com sucesso",description:"A configuração foi confirmada no banco institucional."});
  }catch(error){
   const message=error instanceof Error?error.message:"Não foi possível confirmar a configuração.";
   if(error instanceof PermissionSaveUncertain){
    setState({kind:"warning",title:"Confirmação pendente",description:message});
    feedback.warning("Confirmação pendente","Consulte novamente antes de repetir o salvamento.");
   }else{
    setState({kind:"error",title:"Não foi possível salvar as permissões",description:message});
    feedback.error("Permissões não confirmadas","Confira o motivo no formulário. Suas alterações foram mantidas.");
   }
  }finally{lock.current=false;}
 }
 async function consultAgain(){
  if(!onRefresh||lock.current||busy)return;
  lock.current=true;
  setState({kind:"pending",title:"Consultando permissões registradas…",description:"Aguarde a leitura da configuração institucional."});
  const feedback=beginActionFeedback("Consultando permissões registradas…");
  try{await onRefresh();setState(null);feedback.complete("Consulta atualizada");}
  catch{feedback.error("Consulta não confirmada");setState({kind:"warning",title:"Consulta não confirmada",description:"Tente consultar novamente antes de salvar."});}
  finally{lock.current=false;}
 }
 return <form noValidate aria-busy={pending} aria-describedby={feedbackId} className={"ml97-stack rounded-xl border p-4 "+(status.kind==="success"?"border-emerald-300 dark:border-emerald-700":status.kind==="dirty"||status.kind==="warning"?"border-amber-300 dark:border-amber-700":status.kind==="error"?"border-red-300 dark:border-red-700":status.kind==="pending"?"border-sky-300 dark:border-sky-700":"border-border")} onSubmit={e=>{e.preventDefault();void save();}}>
  <div className="flex items-center gap-2"><ShieldCheck size={20}/><h3 className="ml97-heading">{unit.departmentName}</h3></div>
  <ActionFeedbackNotice state={status} id={feedbackId}/>
  <label className="ml97-check"><input type="checkbox" checked={consult} disabled={disabled||uncertain} onChange={e=>{edit();setConsult(e.target.checked);}}/> Consultar alvarás publicados</label>
  <p className="text-sm text-muted-foreground">Permite aos servidores lotados na unidade verificar alvarás publicados e abrir o PDF oficial, sem acesso aos anexos internos de outras unidades.</p>
  <label className="ml97-check"><input type="checkbox" checked={issue} disabled={disabled||uncertain} onChange={e=>{edit();setIssue(e.target.checked);}}/> Autorizar decisão e emissão de alvarás</label>
  {issue&&<label className="ml97-field">Servidor designado<select disabled={disabled||uncertain} required value={authority} onChange={e=>{edit();setAuthority(e.target.value);}}><option value="">Selecione um fiscal ou supervisor ativo</option>{unit.candidates.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}{authority&&!eligible&&<option value={authority}>Designação atual indisponível</option>}</select></label>}
  {issue&&!eligible&&<p className="text-sm text-muted-foreground">Escolha um servidor habilitado. A emissão permanece bloqueada se a lotação, o perfil ou a designação não estiverem ativos.</p>}
  <p className="text-sm text-muted-foreground">A autorização permite selecionar o servidor como autoridade na modalidade ou no modelo simplificado. Não transfere expedientes existentes nem dispensa parecer, pagamento quando exigido, separação de funções ou assinatura pessoal.</p>
  <label className="ml97-field">Fundamento da autorização ou revogação<Textarea ref={basisRef} required minLength={5} maxLength={2000} rows={3} placeholder="Ato municipal, competência ou justificativa administrativa" value={basis} disabled={disabled||uncertain} aria-invalid={missingBasis||undefined} aria-describedby={missingBasis?basisErrorId:undefined} className={missingBasis?"border-destructive focus-visible:ring-destructive":undefined} onChange={e=>{edit();setBasis(e.target.value);}}/></label>
  {missingBasis&&<p id={basisErrorId} role="alert" className="text-sm font-medium text-destructive">Informe o fundamento da alteração (mínimo de 5 caracteres).</p>}
  <div className="flex flex-wrap items-center gap-2">
   <Button className="flex-1" type="submit" aria-busy={pending} disabled={disabled||!changed||uncertain||issue&&!eligible}>{pending?"Salvando permissões…":!changed&&unit.updatedAt?"Permissões salvas":"Salvar permissões da unidade"}</Button>
   {(uncertain||state?.kind==="error")&&onRefresh&&<Button type="button" variant="outline" disabled={disabled} onClick={()=>void consultAgain()}>Consultar configuração</Button>}
  </div>
 </form>;
}
