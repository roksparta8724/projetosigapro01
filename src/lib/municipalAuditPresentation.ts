export type MunicipalAuditEvent={id:string;actor_name?:string;actor_role?:string;folder?:string;action?:string;record_id?:string;changes?:unknown;created_at?:string};
type Dict=Record<string,unknown>;
type Fact={label:string;value:string};
const object=(v:unknown):Dict=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Dict:{};
const str=(v:unknown)=>typeof v==="string"?v.trim():"";
const folders:Record<string,string>={servidores:"Gestão de usuários",organograma:"Organograma municipal",historico:"Histórico administrativo",comunicacoes:"Comunicações oficiais",permissoes:"Permissões de acesso",contatos_institucionais:"Contatos institucionais",identidade_visual:"Paleta institucional",diagnostico_integracoes:"Diagnóstico de integrações",incidentes_tecnicos:"Incidentes técnicos"};
const actions:Record<string,string>={delegacao_operacional_padrao:"Liberação de acesso operacional",delegacao:"Alteração de permissão",update:"Atualização de cadastro",update_record:"Atualização de cadastro",gestao_cadastro_compartilhado:"Atualização de servidor",lotacao_compartilhada:"Alteração de lotação",gestao_unidade_compartilhada:"Atualização de unidade administrativa",rascunho:"Criação de rascunho",doc_sign:"Assinatura de documento",doc_send:"Encaminhamento de documento",doc_receive:"Recebimento de documento",doc_issue:"Emissão de documento",doc_deliver:"Registro de expedição",config_update:"Atualização de configuração institucional",incident_created:"Registro de incidente técnico",incident_transition:"Movimentação de incidente técnico"};
const roles:Record<string,string>={prefeitura_admin:"Administrador da Prefeitura",prefeitura_supervisor:"Diretor / supervisor municipal",analista:"Analista técnico",financeiro:"Financeiro",fiscal:"Fiscalização",setor_intersetorial:"Administrativo / Protocolo",master_admin:"Administrador da plataforma",master_ops:"Operações da plataforma",profissional_externo:"Profissional externo",property_owner:"Proprietário",proprietario_consulta:"Proprietário (consulta)",system:"Sistema",sistema:"Sistema"};
const statuses:Record<string,string>={active:"Ativo",blocked:"Bloqueado",inactive:"Inativo",draft:"Rascunho",sent:"Encaminhado",received:"Recebido",issued:"Emitido",delivered:"Expedição registrada",signed:"Assinado"};
const kinds:Record<string,string>={memorando:"Memorando",oficio:"Ofício",despacho:"Despacho"};
const lookup=(map:Record<string,string>,value:unknown,fallback:string)=>Object.prototype.hasOwnProperty.call(map,str(value))?map[str(value)]:fallback;
const reference=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function permission(v:unknown):string{
 if(v===null)return "Sem concessão anterior registrada";
 const x=object(v);
 if(x.active===false)return "Sem acesso";
 if(x.active===true&&typeof x.can_edit==="boolean")return x.can_edit?"Consulta e operação":"Somente consulta";
 return "Não informado";
}
export function describeMunicipalAudit(event:MunicipalAuditEvent){
 const c=object(event.changes),facts:Fact[]=[],refs:Fact[]=[];
 const add=(label:string,value:string)=>{if(value)facts.push({label,value});};
 const ref=(label:string,v:unknown)=>{if(reference.test(str(v)))refs.push({label,value:str(v)});};
 const folder=lookup(folders,event.folder,"Área administrativa");
 const affected=lookup(folders,c.folder,"Pasta administrativa");
 const action=lookup(actions,event.action,"Movimentação administrativa");
 const automated=event.action==="delegacao_operacional_padrao"&&Boolean(str(c.migration));
 const actor=str(event.actor_name)||"Responsável não identificado no registro";
 const actorRole=automated?"Rotina de migração do sistema":lookup(roles,event.actor_role,"");
 let summary="Movimentação registrada no histórico da Prefeitura.";
 if(event.action==="delegacao_operacional_padrao"){
  const access=typeof c.can_edit==="boolean"?(c.can_edit?"Consulta e operação":"Somente consulta"):"Modalidade não informada";
  summary=affected+" — "+access+".";
  add("Pasta liberada",affected);add("Acesso concedido",access);
  if(automated)add("Origem","Adequação de uma delegação já existente pelo sistema");
 }else if(event.action==="delegacao"){
  summary=affected+" — "+permission(c.depois)+".";
  add("Pasta",affected);add("Antes",permission(c.antes));add("Depois",permission(c.depois));
 }else{
  if(typeof c.role==="string")add("Perfil registrado",lookup(roles,c.role,"Perfil não identificado"));
  if(typeof c.status==="string")add("Situação registrada",lookup(statuses,c.status,"Situação não identificada"));
  if(typeof c.account_status==="string")add("Situação da conta",lookup(statuses,c.account_status,"Situação não identificada"));
  if(typeof c.is_active==="boolean")add("Unidade",c.is_active?"Ativa":"Inativa");
  if(typeof c.active==="boolean")add("Situação",c.active?"Ativa":"Inativa");
  if(typeof c.kind==="string")add("Tipo de documento",lookup(kinds,c.kind,"Documento oficial"));
  if(event.action==="config_update"){const before=object(c.antes),after=object(c.depois);for(const [key,label] of Object.entries({email:"E-mail oficial",phone:"Telefone",site:"Site institucional",primary_color:"Cor principal",secondary_color:"Cor secundária",accent_color:"Cor de destaque"})){if(Object.prototype.hasOwnProperty.call(after,key)&&before[key]!==after[key]){add(label+" (antes)",str(before[key])||"Não informado");add(label+" (depois)",str(after[key])||"Não informado");}}}
  if(event.action==="incident_created"||event.action==="incident_transition"){add("Incidente",str(c.title));const states:Record<string,string>={open:"Aberto",in_progress:"Em atendimento",resolved:"Resolvido"};if(str(c.status))add("Situação",lookup(states,c.status,"Não classificada"));if(str(c.antes))add("Antes",lookup(states,c.antes,"Não classificada"));if(str(c.depois))add("Depois",lookup(states,c.depois,"Não classificada"));}
  if(str(c.name))add("Nome registrado",str(c.name));
  if(str(c.full_name))add("Nome registrado",str(c.full_name));
  if(str(c.department)||str(c.department_id)){const dep=str(c.department)||str(c.department_id);add("Lotação",reference.test(dep)?"Unidade vinculada (referência no detalhe)":dep);ref("Referência da unidade",dep);}
  if(facts.length)summary=facts.slice(0,2).map(f=>f.label+": "+f.value).join(" · ")+".";
 }
 ref("Referência do registro afetado",event.record_id);
 ref("Referência do autorizador original",c.delegation_granted_by);
 const date=event.created_at&&Number.isFinite(Date.parse(event.created_at))?new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"medium",timeZone:"America/Sao_Paulo"}).format(new Date(event.created_at)):"Data não registrada";
 return {actor,actorRole,folder,action,summary,facts,refs,date,automated};
}
