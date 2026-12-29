import {useState} from "react";
import {ShieldCheck} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";

export type LicenseUnitPermission = {
 departmentId:string;departmentName:string;canConsult:boolean;authorityId:string|null;legalBasis:string|null;
 updatedAt:string|null;authorityEligible:boolean;candidates:{id:string;name:string}[];
};
export type LicenseUnitPermissionChange = {departmentId:string;canConsult:boolean;authorityId:string|null;legalBasis:string;expectedUpdatedAt:string|null};
export function LicenseUnitPermissions({units,busy,onSave}:{units:LicenseUnitPermission[];busy:boolean;onSave:(value:LicenseUnitPermissionChange)=>void}){
 const [selected,setSelected]=useState("");
 const unit=units.find(x=>x.departmentId===selected);
 return <div className="ml97-stack">
  <p className="text-sm text-muted-foreground">Defina o acesso por unidade, inclusive Fiscalização. As permissões adicionais começam desabilitadas e não alteram as atribuições existentes de Urbanismo, Protocolo ou Financeiro.</p>
  <label className="ml97-field">Unidade municipal<select value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">Selecione a unidade responsável</option>{units.map(x=><option key={x.departmentId} value={x.departmentId}>{x.departmentName}{x.canConsult||x.authorityId?" · configurada":""}</option>)}</select></label>
  {unit&&<PermissionEditor key={unit.departmentId+":"+unit.updatedAt} unit={unit} busy={busy} onSave={onSave}/>}
  {!units.length&&<p role="status" className="ml97-note">Nenhuma unidade operacional elegível. Confira o organograma municipal.</p>}
 </div>;
}
function PermissionEditor({unit,busy,onSave}:{unit:LicenseUnitPermission;busy:boolean;onSave:(value:LicenseUnitPermissionChange)=>void}){
 const [consult,setConsult]=useState(unit.canConsult);
 const [issue,setIssue]=useState(!!unit.authorityId);
 const [authority,setAuthority]=useState(unit.authorityId??"");
 const [basis,setBasis]=useState(unit.legalBasis??"");
 const eligible=unit.candidates.some(x=>x.id===authority);
 const changed=consult!==unit.canConsult||(issue?authority:null)!==unit.authorityId||basis.trim()!==(unit.legalBasis??"");
 return <form className="ml97-stack rounded-lg border border-border p-4" onSubmit={e=>{e.preventDefault();if(busy||!changed||basis.trim().length<5||issue&&!eligible)return;onSave({departmentId:unit.departmentId,canConsult:consult,authorityId:issue?authority:null,legalBasis:basis.trim(),expectedUpdatedAt:unit.updatedAt});}}>
  <div className="flex items-center gap-2"><ShieldCheck size={20}/><h3 className="ml97-heading">{unit.departmentName}</h3></div>
  <label className="ml97-check"><input type="checkbox" checked={consult} disabled={busy} onChange={e=>setConsult(e.target.checked)}/> Consultar alvarás publicados</label>
  <p className="text-sm text-muted-foreground">Permite aos servidores lotados na unidade verificar alvarás publicados e abrir o PDF oficial, sem acesso aos anexos internos de outras unidades.</p>
  <label className="ml97-check"><input type="checkbox" checked={issue} disabled={busy} onChange={e=>setIssue(e.target.checked)}/> Autorizar decisão e emissão de alvarás</label>
  {issue&&<label className="ml97-field">Servidor designado<select disabled={busy} required value={authority} onChange={e=>setAuthority(e.target.value)}><option value="">Selecione um fiscal ou supervisor ativo</option>{unit.candidates.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}{authority&&!eligible&&<option value={authority}>Designação atual indisponível</option>}</select></label>}
  {issue&&!eligible&&<p className="text-sm text-muted-foreground">Escolha um servidor habilitado. A emissão permanece bloqueada se a lotação, o perfil ou a designação não estiverem ativos.</p>}
  <p className="text-sm text-muted-foreground">A autorização permite selecionar o servidor como autoridade na modalidade ou no modelo simplificado. Não transfere expedientes existentes nem dispensa parecer, pagamento quando exigido, separação de funções ou assinatura pessoal.</p>
  <label className="ml97-field">Fundamento da autorização ou revogação<Textarea required minLength={5} maxLength={2000} rows={3} placeholder="Ato municipal, competência ou justificativa administrativa" value={basis} disabled={busy} onChange={e=>setBasis(e.target.value)}/></label>
  <Button type="submit" disabled={busy||!changed||basis.trim().length<5||issue&&!eligible}>Salvar permissões da unidade</Button>
 </form>;
}
