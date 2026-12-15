import {SignatureReceipt} from "@/components/platform/SignatureReceipt";
import {databaseClient as db} from "@/integrations/backend/databaseClient";
import {CaseWorkspaceMarkers,CaseWorkspaceFollowMenu,CaseUnitTabs,type CaseWorkspaceMeta} from "@/components/platform/CaseWorkspaceControls";
import {MunicipalDocumentList} from "@/components/platform/MunicipalDocumentList";
import {InstitutionalFeeTreatmentCard,InstitutionalFeePolicy} from "@/components/platform/InstitutionalFeeTreatment";
import {CaseManifestations} from "@/components/platform/CaseManifestations";
import {usePlanEntitlements} from "@/hooks/usePlanEntitlements";
import {useCallback,useRef,useState} from "react";
import {Link,useLocation,useSearchParams} from "react-router-dom";
import {Building2,FileText,Plus,RefreshCw,ArrowLeft,ClipboardCheck,Paperclip,ShieldCheck} from "lucide-react";
import {PortalFrame} from "@/components/platform/PortalFrame";
import {PageShell} from "@/components/platform/PageShell";
import {MunicipalRecordRegistry,RegistryOpenButton} from "@/components/platform/MunicipalRecordRegistry";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {useScopedSilentResource} from "@/hooks/useScopedSilentResource";
import {municipalReurb,transferMunicipalServicePdf} from "@/integrations/backend/platform";
import {canRetainMunicipalQueue} from "@/lib/municipalRpcRecovery";
import {validateMunicipalPdfBatch,validateMunicipalPdfContents} from "@/lib/municipalServiceQueue";
import {reurbPhases,reurbDocumentLabels,reurbFeeLabels,reurbStages,reurbModality,reurbMoney,reurbRequiredFor} from "@/lib/municipalReurb";
import "./municipal-reurb-v157.css";

type Policy={authority_id:string;charge_specific:boolean;legal_basis:string;intake_extra?:string[];require_committee?:boolean};
type Context={mode:"admin"|"externo"|"habitacao"|"protocolo"|"financeiro";configured:boolean;unitRegistered:boolean;parents:{id:string;name:string;code:string|null}[];policy:Policy|null;authorities:{id:string;name:string}[]};
type CaseRow={workspace?:CaseWorkspaceMeta;id:string;applicant:string;nucleus:string;address:string;requested_modality:string;modality?:string|null;phase:string;protocol_number?:string|null;fee_state:string;updated_at:string};
type ReurbCase=CaseRow&{registry_ref?:string;fee_cents?:number|null;fee_basis?:string|null;guide_reference?:string|null;registry_number?:string|null;registry_date?:string|null;classification_basis?:string|null;decision_basis?:string|null;intake_required?:string[];classification_required?:string[];title_instrument?:string|null};
type Attachment={id:string;filename:string;document_kind:string;size_bytes:number;sha256:string};
type Detail={crfReceipt?:{id:string;attachmentId:string;hash:string;name:string;signedAt:string;method:string}|null;request:ReurbCase;canSubmit:boolean;canReview:boolean;canDecide:boolean;canFinance:boolean;canUpload:boolean;allowedUploadKinds:string[];attachments:Attachment[];events:{id:number;actor_name:string;action:string;detail:string;created_at:string}[]};
type Mutation={ok:boolean;id?:string};
const initial={applicant:"",nucleus:"",address:"",registryRef:"",requestedModality:"a_classificar"};
const selectStyle="w-full min-w-0 rounded-md border border-border bg-background p-2 text-sm";
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const displayDate=(value:string)=>{const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString("pt-BR"):"—";};
function safeSnapshot<T>(r:{data?:T;error:string}){return !r.error||canRetainMunicipalQueue(Error(r.error))?r.data:undefined;}

export function MunicipalReurbPage(){
 const {session}=usePlatformSession();const {pathname}=useLocation();const m=session.municipalityId||session.tenantId||"";
 return <ReurbWorkspace key={[m,session.id,session.role,session.department,pathname].join(":")} m={m} scope={[m,session.id,session.role,session.department].join(":")}/>;
}
function ReurbWorkspace({m,scope}:{m:string;scope:string}){
 const [params,setParams]=useSearchParams();const {pathname}=useLocation();const external=pathname.startsWith("/externo/");
 const selected=params.get("id")||"";const id=UUID.test(selected)?selected:"";const creating=params.get("novo")==="1"&&!id;
 const [query,setQuery]=useState(""),[search,setSearch]=useState(""),[offset,setOffset]=useState(0),[form,setForm]=useState(initial),[unitArchive,setUnitArchive]=useState(false);
 const [error,setError]=useState(""),[success,setSuccess]=useState(""),[busy,setBusy]=useState(false),[progress,setProgress]=useState("");
 const lock=useRef(false),clientKey=useRef("");
 const rpc=useCallback(<T,>(a:string,payload:Record<string,unknown>={})=>municipalReurb<T>(m,a,payload),[m]);
 const context=useScopedSilentResource(m?scope+":context":null,async()=>{const r=await rpc<Context>("context");if(!["admin","externo","habitacao","protocolo","financeiro"].includes(r.mode)||typeof r.configured!=="boolean"||typeof r.unitRegistered!=="boolean"||!Array.isArray(r.parents)||!Array.isArray(r.authorities))throw Error("Acesso à Habitação não confirmado.");return r;},30000);
 const ctx=safeSnapshot(context);
 const list=useScopedSilentResource(ctx?scope+":list:"+JSON.stringify([search,offset,unitArchive]):null,async()=>{const r=await rpc<{rows:CaseRow[]}>("list",{search,offset,unitArchived:unitArchive});if(!Array.isArray(r.rows))throw Error("Consulta não confirmada.");return r;},30000);
 const detailResource=useScopedSilentResource(ctx&&id?scope+":detail:"+id:null,async()=>{const r=await rpc<Detail>("detail",{id});if(r.request?.id!==id||!Array.isArray(r.attachments)||!Array.isArray(r.events)||!Array.isArray(r.allowedUploadKinds))throw Error("Expediente não confirmado.");return r;},30000);
 const visible=safeSnapshot(list)?.rows??[];const detail=safeSnapshot(detailResource);
 const blocked=busy||!!context.error||!ctx;const detailBlocked=blocked||!!detailResource.error||!detail;
 const plan=usePlanEntitlements();
 const licensed=plan.canUseModule("Habitação e REURB");
 const canCreate=licensed&&ctx?.configured&&["externo","habitacao","protocolo"].includes(ctx.mode);
 const open=(next:string)=>{setError("");setSuccess("");setParams(next?{id:next}:{},{preventScrollReset:true});};
 const run=async(task:()=>Promise<void>)=>{if(lock.current)return;lock.current=true;setBusy(true);setError("");setSuccess("");try{await task();}catch(e){setError(e instanceof Error?e.message:"Operação não confirmada.");}finally{lock.current=false;setBusy(false);setProgress("");}};
 const refresh=async()=>{await Promise.all([context.refresh(),list.refresh(),detailResource.refresh()]);};
 const action=async(a:string,payload:Record<string,unknown>={})=>{const r=await rpc<Mutation>(a,{id,...payload});if(r.ok!==true)throw Error("Gravação não confirmada.");await refresh();setSuccess("Operação registrada no expediente.");};
 const upload=(kind:string,files:File[])=>{if(detailBlocked||!detail||!files.length)return;void run(async()=>{const issue=validateMunicipalPdfBatch(files,detail.attachments.length,60);if(issue)throw Error(issue);await validateMunicipalPdfContents(files);let n=0;try{for(const file of files){setProgress("Enviando "+(n+1)+"/"+files.length+"…");await transferMunicipalServicePdf(m,id,"upload",file,kind,"reurb");n++;}}finally{await detailResource.refresh();}setSuccess(n+" documento(s) armazenado(s).");});};
 const download=(doc:Attachment,save=false)=>{if(detailBlocked)return;const tab=save?null:window.open("","_blank");if(tab)tab.opener=null;void run(async()=>{try{const result=await transferMunicipalServicePdf(m,id,"read",doc.id,"complementar","reurb");if(!(result instanceof Blob))throw Error("PDF não confirmado.");const url=URL.createObjectURL(result);if(tab)tab.location.href=url;else{const a=document.createElement("a");a.href=url;a.download=doc.filename;a.click();}window.setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){tab?.close();throw e;}});};
 return <PortalFrame eyebrow="Gestão territorial" title="Habitação e Regularização Fundiária" hideSectionHeader><PageShell><main className="reurb-workspace" data-content-flow="page">
 <header className="reurb-header"><div className="reurb-heading"><span className="reurb-icon"><Building2 size={24}/></span><div><p className="reurb-kicker">Gestão municipal de Habitação</p><h1>Regularização fundiária</h1><p>REURB-S e REURB-E · Do requerimento ao registro imobiliário.</p></div></div><div className="reurb-actions"><Button variant="outline" size="sm" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={16}/> Atualizar consulta</Button>{!external&&<Button asChild variant="outline" size="sm"><Link to="/prefeitura/comunicacoes">Comunicações oficiais</Link></Button>}</div></header>
 {context.error&&<p className="reurb-alert" role="alert">{context.error}</p>}
 {error&&<p className="reurb-alert" role="alert">{error}</p>}{success&&<p className="reurb-message" role="status">{success}</p>}{progress&&<p role="status" className="reurb-message">{progress}</p>}
 {!ctx&&<section className="reurb-panel reurb-static" aria-busy={context.loading}>{context.loading?"Consultando competência municipal…":"Acesso não confirmado. Utilize Atualizar consulta."}</section>}
 {ctx?.mode==="admin"&&!id&&!creating&&!ctx.unitRegistered&&<HousingUnitSetup parents={ctx.parents} disabled={blocked} save={parentId=>void run(()=>action("create_unit",{parentId}))}/>}
 {ctx?.mode==="admin"&&!id&&!creating&&<InstitutionalFeePolicy m={m}/>}
 {ctx?.mode==="admin"&&!id&&!creating&&ctx.unitRegistered&&<PolicyEditor key={ctx.policy?.authority_id??"unconfigured"} context={ctx} disabled={blocked} save={payload=>void run(()=>action("save_policy",payload))}/>}
 {ctx&&!ctx.configured&&<section className="reurb-panel"><strong>Configuração municipal pendente</strong><p>O administrador precisa cadastrar a unidade HAB, designar a autoridade e registrar a base legal antes de abrir novos expedientes.</p>{ctx.mode==="admin"&&<Button asChild variant="outline" size="sm"><Link to="/prefeitura/organograma">Abrir organograma institucional</Link></Button>}</section>}
 {ctx&&creating&&!licensed&&<section className="reurb-panel"><p role="status">A abertura de REURB exige o módulo contratado.</p><Button variant="outline" onClick={()=>open("")}>Voltar aos expedientes</Button></section>}
 {ctx&&creating&&canCreate&&<section className="reurb-panel"><div className="reurb-section-head"><h2>Novo requerimento de instauração</h2><Button variant="outline" size="sm" onClick={()=>open("")} disabled={blocked}><ArrowLeft size={16}/> Voltar</Button></div><p>Informe o núcleo urbano informal. A modalidade indicada é uma solicitação; somente a autoridade municipal pode classificá-la.</p><form className="reurb-fields" onSubmit={e=>{e.preventDefault();void run(async()=>{if(!licensed)throw Error("Habitação e REURB não contratado.");if(!clientKey.current)clientKey.current=crypto.randomUUID();const r=await rpc<Mutation>("create",{...form,clientKey:clientKey.current});if(!r.ok||!r.id||!UUID.test(r.id))throw Error("Rascunho não confirmado.");setForm(initial);clientKey.current="";open(r.id);await list.refresh();});}}>
 <label>Requerente ou entidade legitimada<Input required minLength={3} maxLength={300} value={form.applicant} onChange={e=>setForm({...form,applicant:e.target.value})}/></label>
 <label>Núcleo urbano / área objeto<Input required minLength={3} maxLength={300} value={form.nucleus} onChange={e=>setForm({...form,nucleus:e.target.value})}/></label>
 <label className="reurb-wide">Endereço ou localização<Input required minLength={3} maxLength={500} value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></label>
 <label>Matrícula / referência cadastral<Input maxLength={300} value={form.registryRef} onChange={e=>setForm({...form,registryRef:e.target.value})}/></label>
 <label>Modalidade solicitada<select className={selectStyle} value={form.requestedModality} onChange={e=>setForm({...form,requestedModality:e.target.value})}><option value="a_classificar">A classificar pela Prefeitura</option><option value="S">REURB-S — interesse social</option><option value="E">REURB-E — interesse específico</option></select></label>
 <div className="reurb-wide"><Button disabled={blocked}><FileText size={16}/> Salvar rascunho e anexar documentos</Button></div></form></section>}
 {ctx&&!id&&!creating&&<section className="reurb-panel"><div className="reurb-section-head"><div><h2>Expedientes fundiários</h2><p>Consulta dos requerimentos autorizados à sua unidade.</p></div>{canCreate&&<Button disabled={blocked} onClick={()=>{setForm(initial);clientKey.current="";setParams({novo:"1"},{preventScrollReset:true});}}><Plus size={16}/> Novo requerimento</Button>}</div>
 <form className="reurb-search" onSubmit={e=>{e.preventDefault();setOffset(0);setSearch(query.trim());}}><Input aria-label="Pesquisar núcleo ou protocolo" placeholder="Núcleo ou protocolo" value={query} onChange={e=>setQuery(e.target.value)}/><Button type="submit" variant="outline" disabled={blocked}>Pesquisar</Button></form>
 {ctx&&["habitacao","protocolo","financeiro"].includes(ctx.mode)&&<CaseUnitTabs archived={unitArchive} disabled={blocked||list.loading} onChange={value=>{setOffset(0);setUnitArchive(value);}}/>}
 <MunicipalRecordRegistry label="Fila de regularização fundiária" showMarkers={!!ctx&&["habitacao","protocolo","financeiro"].includes(ctx.mode)} numberHeading="Protocolo" subjectHeading="Núcleo urbano" typeHeading="Modalidade" emptyMessage="Nenhum expediente encontrado." busy={list.loading&&!list.confirmed} notice={list.error?(visible.length?"Última consulta confirmada · ações bloqueadas.":list.error):undefined} retry={list.error?()=>void list.refresh():undefined} rows={visible.slice(0,30).map(r=>({id:r.id,markers:<CaseWorkspaceMarkers compact m={m} module="reurb" id={r.id} workspace={r.workspace} disabled={blocked||!!list.error} onChanged={()=>list.refresh()}/>,number:r.protocol_number??"Rascunho",subject:<div className="min-w-0 break-words"><strong>{r.nucleus}</strong><p className="text-xs text-muted-foreground">{r.address}</p></div>,documentType:reurbModality(r.modality??r.requested_modality),status:reurbPhases[r.phase]??r.phase,movement:displayDate(r.updated_at),actions:<><RegistryOpenButton disabled={blocked||!!list.error} onClick={()=>open(r.id)}/><CaseWorkspaceFollowMenu m={m} module="reurb" id={r.id} workspace={r.workspace} disabled={blocked||!!list.error} onChanged={()=>list.refresh()}/></>}))}/>
 <div className="reurb-pagination"><Button variant="outline" size="sm" disabled={blocked||!!list.error||offset===0} onClick={()=>setOffset(n=>Math.max(0,n-30))}>Anterior</Button><span>Página {Math.floor(offset/30)+1}</span><Button variant="outline" size="sm" disabled={blocked||!!list.error||visible.length<31} onClick={()=>setOffset(n=>n+30)}>Próxima</Button></div></section>}
 {ctx&&id&&<section className="reurb-panel"><div className="reurb-section-head"><h2>Expediente de regularização</h2><Button variant="outline" size="sm" disabled={busy} onClick={()=>open("")}><ArrowLeft size={16}/> Voltar à fila</Button></div>{detailResource.error&&<p role="alert" className="reurb-alert">{detailResource.error}</p>}{!detail?<div className="reurb-static" aria-busy={detailResource.loading}>{detailResource.loading?"Consultando expediente autorizado…":"Expediente não confirmado."}</div>:<CaseDetail key={detail.request.id+":"+detail.request.phase+":"+detail.request.fee_state} m={m} detail={detail} runSignature={run} onWorkspaceChanged={refresh} mode={ctx.mode} disabled={detailBlocked} upload={upload} download={download} act={(a,payload)=>void run(()=>action(a,payload))}/>}</section>}
 {ctx&&detail&&detail.request.protocol_number&&!external&&<CaseManifestations municipalityId={m} module="reurb" caseId={detail.request.id} protocol={detail.request.protocol_number} disabled={detailBlocked}/>}
 </main></PageShell></PortalFrame>;
}
function HousingUnitSetup({parents,disabled,save}:{parents:Context["parents"];disabled:boolean;save:(id:string)=>void}){
 const [parent,setParent]=useState(""),[confirmed,setConfirmed]=useState(false);
 return <section className="reurb-panel"><h2>Cadastrar unidade de Habitação</h2><p>Escolha a unidade superior conforme o organograma legal da Prefeitura. O cadastro usa o procedimento institucional existente e respeita o limite do contrato.</p><form className="reurb-fields" onSubmit={e=>{e.preventDefault();if(confirmed)save(parent);}}><label>Unidade superior<select className={selectStyle} value={parent} onChange={e=>{setParent(e.target.value);setConfirmed(false);}}><option value="">Unidade independente</option>{parents.map(d=><option key={d.id} value={d.id}>{d.code?d.code+" · ":""}{d.name}</option>)}</select></label><label className="reurb-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirmo a posição no organograma municipal.</label><div className="reurb-wide"><Button disabled={disabled||!confirmed}>Cadastrar Habitação — HAB</Button></div></form></section>;
}
function PolicyEditor({context,disabled,save}:{context:Context;disabled:boolean;save:(payload:Record<string,unknown>)=>void}){
 const [authority,setAuthority]=useState(context.policy?.authority_id??""),[charge,setCharge]=useState(context.policy?.charge_specific??false),[basis,setBasis]=useState(context.policy?.legal_basis??""),[intakeExtra,setIntakeExtra]=useState<string[]>(context.policy?.intake_extra??[]),[requireCommittee,setRequireCommittee]=useState(context.policy?.require_committee??false);
 return <details className="reurb-panel"><summary className="cursor-pointer font-semibold">Configuração da competência e da taxa</summary><form className="reurb-fields mt-4" onSubmit={e=>{e.preventDefault();save({authorityId:authority,chargeSpecific:charge,legalBasis:basis,intakeExtra,requireCommittee});}}><label>Autoridade designada<select className={selectStyle} required value={authority} onChange={e=>setAuthority(e.target.value)}><option value="">Selecione a autoridade</option>{context.authorities.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label className="reurb-check"><input type="checkbox" checked={charge} onChange={e=>setCharge(e.target.checked)}/> Aplicar taxa geral de protocolo na REURB-E, somente com previsão legal</label><label className="reurb-wide">Fundamento legal e ato de designação<textarea className={selectStyle} required minLength={5} maxLength={2000} value={basis} onChange={e=>setBasis(e.target.value)}/></label><fieldset className="reurb-wide reurb-subpanel"><legend className="font-semibold">Documentos adicionais da abertura</legend>{["foto_aerea","lista_requerentes","matricula","representacao","iptu"].map(k=><label className="reurb-check" key={k}><input type="checkbox" checked={intakeExtra.includes(k)} onChange={e=>setIntakeExtra(old=>e.target.checked?[...old,k]:old.filter(x=>x!==k))}/>{reurbDocumentLabels[k]}</label>)}<label className="reurb-check"><input type="checkbox" checked={requireCommittee} onChange={e=>setRequireCommittee(e.target.checked)}/> Exigir manifestação do Comitê na classificação</label><p className="text-xs text-muted-foreground">As exigências são congeladas nos novos rascunhos. Selecione somente as previstas no procedimento municipal.</p></fieldset><p className="reurb-wide text-sm text-muted-foreground">A REURB-S permanece sem cobrança neste fluxo. O sistema não presume incidência nem realiza emissão bancária automática. A classificação municipal antecede a definição da taxa.</p><div className="reurb-wide"><Button disabled={disabled||!context.authorities.length}>Salvar configuração</Button></div></form></details>;
}
function CaseDetail({m,detail,mode,disabled,upload,download,act,onWorkspaceChanged,runSignature}:{runSignature:(task:()=>Promise<void>)=>Promise<void>;m:string;detail:Detail;onWorkspaceChanged:()=>Promise<void>;mode:Context["mode"];disabled:boolean;upload:(kind:string,files:File[])=>void;download:(doc:Attachment,save?:boolean)=>void;act:(a:string,payload?:Record<string,unknown>)=>void}){
 const r=detail.request;const [note,setNote]=useState(""),[modality,setModality]=useState(r.requested_modality==="S"?"S":r.requested_modality==="E"?"E":""),[docKind,setDocKind]=useState(""),[attachment,setAttachment]=useState(""),[reference,setReference]=useState(""),[amount,setAmount]=useState(""),[registryNumber,setRegistryNumber]=useState(""),[registryDate,setRegistryDate]=useState(""),[risk,setRisk]=useState(""),[environment,setEnvironment]=useState(""),[infrastructure,setInfrastructure]=useState(""),[instrument,setInstrument]=useState("");
 const done=new Set(detail.attachments.map(d=>d.document_kind));
 const required=r.phase==="rascunho"?r.intake_required??reurbRequiredFor(r.phase):r.phase==="requerimento"?r.classification_required??reurbRequiredFor(r.phase):r.phase==="projeto"?[...reurbRequiredFor(r.phase),...(risk==="sim"?["estudo_risco"]:[]),...(environment==="sim"?["estudo_ambiental"]:[]),...(infrastructure==="sim"?["cronograma","termo_compromisso"]:[])]:r.phase==="aprovado"?["crf",...(["legitimacao_fundiaria","legitimacao_posse"].includes(r.title_instrument??"")?["ocupantes"]:[])]:reurbRequiredFor(r.phase);
 const missing=required.filter(k=>!done.has(k));
 const phaseIndex=reurbStages.findIndex(x=>x===r.phase);
 const kinds=Object.entries(reurbDocumentLabels).filter(([k])=>detail.allowedUploadKinds.includes(k));
 const chosenKind=kinds.some(([k])=>k===docKind)?docKind:kinds[0]?.[0]??"";
 const actionName=r.phase==="processamento"?"Confirmar notificações e iniciar projeto":r.phase==="projeto"?"Encaminhar para saneamento":"Encaminhar para decisão";
 const financialAction=detail.canFinance&&["awaiting_guide","awaiting_payment"].includes(r.fee_state);
 const feeKind=r.fee_state==="awaiting_guide"?"guia_protocolo":"comprovante_protocolo";
 const technicalAction=detail.canReview&&["processamento","projeto","saneamento","crf"].includes(r.phase);
 const decisionAction=detail.canDecide&&["requerimento","decisao","aprovado"].includes(r.phase);
 const canAction=!disabled&&missing.length===0&&note.trim().length>=5&&(r.phase!=="projeto"||!!risk&&!!environment&&!!infrastructure);
 return <div className="reurb-detail"><div className="reurb-case-title"><div><p className="reurb-kicker">{r.protocol_number??"Rascunho sem protocolo"}</p><h2>{r.nucleus}</h2><p>{r.address}</p></div><span className="reurb-tag">{reurbPhases[r.phase]??r.phase}</span></div>
 <div className="reurb-facts"><div><small>Requerente</small><strong>{r.applicant}</strong></div><div><small>Modalidade oficial</small><strong>{reurbModality(r.modality)}</strong></div><div><small>Modalidade solicitada</small><strong>{reurbModality(r.requested_modality)}</strong></div><div><small>Matrícula / referência</small><strong>{r.registry_ref||"Não informada"}</strong></div></div>
 {r.workspace?.canManage&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2"><CaseWorkspaceMarkers m={m} module="reurb" id={r.id} workspace={r.workspace} disabled={disabled} onChanged={onWorkspaceChanged}/><CaseWorkspaceFollowMenu m={m} module="reurb" id={r.id} workspace={r.workspace} disabled={disabled} onChanged={onWorkspaceChanged}/></div>}
 {mode!=="financeiro"&&<ol className="reurb-steps" aria-label="Etapas da regularização">{reurbStages.map((phase,i)=><li key={phase} data-done={phaseIndex>i} data-active={phase===r.phase} aria-current={phase===r.phase?"step":undefined}><span>{phaseIndex>i?<ClipboardCheck size={16}/>:i+1}</span>{reurbPhases[phase]}</li>)}</ol>}
 <section className="reurb-subpanel"><div className="reurb-section-head"><h3>Taxa de protocolo</h3><span className="reurb-tag">{reurbFeeLabels[r.fee_state]??r.fee_state}</span></div><p>Valor: <strong>{reurbMoney(r.fee_cents)}</strong>{r.guide_reference&&" · Guia "+r.guide_reference}</p>{r.fee_basis&&<p className="text-xs text-muted-foreground">{r.fee_basis}</p>}<p className="text-xs text-muted-foreground">A conferência documental não equivale à compensação bancária automática.</p>
 {financialAction&&<div className="reurb-fields"><label>Documento original<select className={selectStyle} value={attachment} onChange={e=>setAttachment(e.target.value)}><option value="">Selecione</option>{detail.attachments.filter(d=>d.document_kind===feeKind).map(d=><option key={d.id} value={d.id}>{d.filename}</option>)}</select></label>{r.fee_state==="awaiting_guide"&&<label>Referência da guia<Input value={reference} onChange={e=>setReference(e.target.value)}/></label>}<label>Valor exato em centavos<Input type="number" min="1" step="1" value={amount} onChange={e=>setAmount(e.target.value)} placeholder={String(r.fee_cents??"")}/></label><label className="reurb-wide">Justificativa da conferência<textarea className={selectStyle} value={note} onChange={e=>setNote(e.target.value)}/></label><Button disabled={disabled||!attachment||Number(amount)!==r.fee_cents||note.trim().length<5||(r.fee_state==="awaiting_guide"&&reference.trim().length<3)} onClick={()=>act(r.fee_state==="awaiting_guide"?"guide":"review_fee",{attachmentId:attachment,reference,amountCents:Number(amount),note})}>{r.fee_state==="awaiting_guide"?"Vincular guia":"Registrar conferência documental"}</Button></div>}
 </section>
 <section className="reurb-subpanel"><div className="reurb-section-head"><h3><Paperclip size={17}/> Documentos do expediente</h3><span className="reurb-tag">{detail.attachments.length} arquivo(s)</span></div>
 {mode!=="financeiro"&&required.length>0&&<div className="reurb-checklist">{required.map(k=><div key={k}><span className={done.has(k)?"text-emerald-600 dark:text-emerald-400":"text-muted-foreground"}>{done.has(k)?"✓":"○"}</span> {reurbDocumentLabels[k]}</div>)}</div>}
 {kinds.length>0&&<div className="reurb-upload"><label>Categoria<select className={selectStyle} value={chosenKind} onChange={e=>setDocKind(e.target.value)}>{kinds.map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><label>PDF original (até 60 anexos de 3 MB)<input className="block w-full text-sm" type="file" multiple accept=".pdf,application/pdf" disabled={disabled} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value="";upload(chosenKind,files);}}/></label></div>}
 <MunicipalDocumentList key={r.id} documents={detail.attachments} labels={reurbDocumentLabels} disabled={disabled} onOpen={download} onDownload={doc=>download(doc,true)}/>
 {detail.crfReceipt&&<SignatureReceipt kind="CR" id={detail.crfReceipt.id} name={detail.crfReceipt.name} date={detail.crfReceipt.signedAt} protocol={r.protocol_number||""} hash={detail.crfReceipt.hash} external={detail.crfReceipt.method==="external_pdf_publication"}/>} </section>
 {detail.canSubmit&&<section className="reurb-subpanel"><InstitutionalFeeTreatmentCard m={m} module="reurb" id={r.id} documentsReady={missing.length===0} busy={disabled} onOpen={id=>{const doc=detail.attachments.find(d=>d.id===id);if(doc)download(doc);}}/><h3>Protocolar requerimento</h3><p>O protocolo oficial utiliza a mesma sequência municipal. A taxa, se aplicável, será definida após a classificação.</p><Button disabled={disabled||missing.length>0} onClick={()=>act("submit")}>Protocolar</Button></section>}
 {(technicalAction||decisionAction)&&<section className="reurb-subpanel"><h3><ShieldCheck size={17}/> Tramitação e decisão</h3>{r.phase==="requerimento"&&<label>Classificação oficial<select className={selectStyle} value={modality} onChange={e=>setModality(e.target.value)}><option value="">Selecione</option><option value="S">REURB-S</option><option value="E">REURB-E</option></select></label>}<label>Fundamento / observação obrigatória<textarea className={selectStyle} maxLength={3000} value={note} onChange={e=>setNote(e.target.value)}/></label>
 {r.phase==="projeto"&&<div className="reurb-fields">{([{label:"Estudo de risco",value:risk,set:setRisk},{label:"Estudo ambiental",value:environment,set:setEnvironment},{label:"Obras de infraestrutura",value:infrastructure,set:setInfrastructure}]).map(x=><label key={x.label}>{x.label}<select className={selectStyle} value={x.value} onChange={e=>x.set(e.target.value)}><option value="">Analisar aplicabilidade</option><option value="sim">Exigível</option><option value="nao">Não aplicável, justificar</option></select></label>)}</div>}{r.phase==="decisao"&&detail.canDecide&&<label>Instrumento de titulação<select className={selectStyle} value={instrument} onChange={e=>setInstrument(e.target.value)}><option value="">Selecione para aprovar</option><option value="legitimacao_fundiaria">Legitimação fundiária</option><option value="legitimacao_posse">Legitimação de posse</option><option value="outro">Outro instrumento legal (descrever no fundamento)</option></select></label>}{r.phase==="crf"&&<div className="reurb-fields"><label>Número do registro efetivado<Input value={registryNumber} onChange={e=>setRegistryNumber(e.target.value)}/></label><label>Data do registro<Input type="date" value={registryDate} onChange={e=>setRegistryDate(e.target.value)}/></label></div>}
 <div className="reurb-actions">{r.phase==="requerimento"&&detail.canDecide&&<Button disabled={!canAction||!modality} onClick={()=>act("classify",{modality,note})}>Classificar requerimento</Button>}{["processamento","projeto","saneamento"].includes(r.phase)&&detail.canReview&&<Button disabled={!canAction||(r.phase==="processamento"&&!["not_due","documented_payment"].includes(r.fee_state))} onClick={()=>act("advance",{note,projectConditions:{risk:risk==="sim",environment:environment==="sim",infrastructure:infrastructure==="sim"}})}>{actionName}</Button>}{r.phase==="decisao"&&detail.canDecide&&<><Button disabled={!canAction||!instrument} onClick={()=>act("approve",{note,titleInstrument:instrument})}>Registrar aprovação</Button><Button variant="outline" disabled={!canAction} onClick={()=>act("reject",{note})}>Registrar indeferimento</Button></>}{r.phase==="aprovado"&&detail.canDecide&&<CrfSignature key={JSON.stringify([m,r.id,note,detail.attachments.map(x=>x.id)])} m={m} id={r.id} files={detail.attachments.filter(x=>x.document_kind==="crf")} note={note} ready={canAction} disabled={disabled} download={download} run={runSignature} refresh={onWorkspaceChanged}/>}{r.phase==="crf"&&detail.canReview&&<Button disabled={!canAction||!registryNumber||!registryDate} onClick={()=>act("register_cartorio",{note,registryNumber,registryDate})}>Confirmar registro imobiliário</Button>}</div>
 <p className="text-xs text-muted-foreground">Registre os atos efetivamente realizados. A anexação não constitui assinatura eletrônica, notificação legal ou registro cartorial automático.</p></section>}
 <section className="reurb-subpanel"><h3>Histórico de movimentações</h3><div className="reurb-history">{detail.events.map(e=><div key={e.id}><strong>{e.actor_name}</strong><span>{displayDate(e.created_at)}</span><p>{e.detail}</p></div>)}</div></section></div>;
}

function CrfSignature({m,id,files,note,ready,disabled,download,run,refresh}:{
  m:string;id:string;files:Attachment[];note:string;ready:boolean;disabled:boolean;
  download:(doc:Attachment,save?:boolean)=>void;
  run:(task:()=>Promise<void>)=>Promise<void>;refresh:()=>Promise<void>;
}) {
  const [selection,select]=useState(files.length===1?files[0].id:"");
  const [external,setExternal]=useState(false);
  const [password,setPassword]=useState("");
  const [consent,setConsent]=useState(false);
  const file=files.find(x=>x.id===selection);
  function reset(){setConsent(false);setPassword("");}
  async function sign(){
    if(!ready||!file||disabled||!consent||!password)return;
    reset();
    const session=(await db?.auth?.getSession?.())?.data?.session;
    const token=session?.access_token||session?.accessToken||session?.token;
    if(!token)throw Error("Sessão expirada.");
    const response=await fetch("/api/e-sign-artifact?action=municipal-reurb-crf",{
      method:"POST",cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
      body:JSON.stringify({municipalityId:m,documentId:id,attachmentId:file.id,documentHash:file.sha256,
        signatureMode:external?"external":"institutional",note,password,consent:true})
    }).catch(()=>null);
    const result=await response?.json().catch(()=>null);
    if(!response?.ok||result?.ok!==true){
      if(!response||response.status>=500||response.status===409||!result)await refresh();
      throw Error(result?.error||"Confira o histórico antes de repetir a operação.");
    }
    await refresh();
  }
  return <fieldset disabled={disabled} className="grid min-w-0 w-full gap-3 rounded-lg border border-border p-4 text-sm">
    <legend className="px-1 font-semibold">Assinatura da CRF</legend>
    <label className="grid gap-1">Modalidade
      <select value={external?"external":"institutional"} onChange={e=>{reset();setExternal(e.target.value==="external");}}>
        <option value="institutional">Assinar com senha institucional</option>
        <option value="external">Publicar PDF assinado externamente</option>
      </select>
    </label>
    <p>{external?"Baixe o PDF, assine fora do sistema e anexe a versão assinada como CRF. A senha confirma a publicação. O SIGAPRO não valida a assinatura externa.":"Anexe a CRF em PDF e confira a versão abaixo. Sua assinatura eletrônica ficará vinculada a esse arquivo, com comprovante separado."}</p>
    {files.length>0&&<label className="grid min-w-0 gap-1">Arquivo definitivo
      <select className="w-full min-w-0" value={selection} onChange={e=>{reset();select(e.target.value);}}>
        <option value="">Escolha a versão</option>
        {files.map(x=><option key={x.id} value={x.id}>{x.filename} · {x.sha256.slice(0,12)}</option>)}
      </select>
    </label>}
    {file&&<>
      <small className="break-all">SHA-256 · {file.sha256}</small>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={()=>download(file)}>Conferir PDF</Button>
        <Button type="button" variant="outline" onClick={()=>download(file,true)}>Baixar PDF</Button>
      </div>
      {!ready&&<p>Confira os documentos obrigatórios e preencha o fundamento antes de confirmar.</p>}
      <label><input type="checkbox" disabled={!ready} checked={consent} onChange={e=>setConsent(e.target.checked)}/> {external?"Conferi a assinatura externa e autorizo a publicação deste PDF.":"Conferi o PDF e assino eletronicamente esta CRF."}</label>
      <label className="grid gap-1">Senha institucional<Input type="password" autoComplete="current-password" disabled={!ready} value={password} onChange={e=>setPassword(e.target.value)}/></label>
      <Button type="button" disabled={!ready||!consent||!password} onClick={()=>void run(sign)}>{external?"Registrar CRF oficial assinada":"Assinar e emitir CRF"}</Button>
    </>}
  </fieldset>;
}
