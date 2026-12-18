import {MunicipalDepartmentName} from "@/components/platform/MunicipalDepartmentName";
import {useEffect,useState} from "react";
import {BriefcaseBusiness,Landmark,ChevronDown,Search,ShieldCheck,X,Network} from "lucide-react";
import {Button} from "@/components/ui/button";
import {backendClient as db} from "@/integrations/backend/databaseClient";
import {isNeonBackend} from "@/integrations/backend/config";
import type {MunicipalDepartmentRecord} from "@/integrations/backend/platform";
import {buildOrganizationRows} from "@/lib/municipalOrganizationTree";

type Kind="diretoria"|"secretaria"|"diretoria_adjunta"|"secretaria_adjunta";
type Folder="diretoria"|"secretaria";
type Link={id:string;municipalityId:string;profileId:string;departmentId:string;departmentName:string;kind:Kind;isActive:boolean;urbanismAuthorized?:boolean;canManage?:boolean;isCurrent?:boolean;urbanismEligible?:boolean;managementAuthorized?:boolean;canConfigureMixed?:boolean};
function parseLinks(value:unknown,m:string,p:string):Link[]{
 if(!Array.isArray(value))throw Error("Designações não confirmadas pelo banco.");
 const seen=new Set<string>();
 return value.map(item=>{
  if(!item||typeof item.id!=="string"||seen.has(item.id)||item.municipalityId!==m||item.profileId!==p||typeof item.departmentId!=="string"||typeof item.departmentName!=="string"||!["diretoria","secretaria","diretoria_adjunta","secretaria_adjunta"].includes(item.kind)||typeof item.isActive!=="boolean")throw Error("Designação inválida ou fora da Prefeitura.");
  seen.add(item.id);return item as Link;
 });
}
const labels:Record<Kind,string>={diretoria:"Diretor",secretaria:"Secretário",diretoria_adjunta:"Diretor adjunto",secretaria_adjunta:"Secretário adjunto"};
function availableKinds(unit:MunicipalDepartmentRecord):Kind[]{
 if(unit.unitType==="secretaria")return ["secretaria","secretaria_adjunta"];
 if(unit.unitType==="diretoria")return ["diretoria","diretoria_adjunta"];
 return ["diretoria","secretaria"];
}
export function MunicipalDepartmentLeadershipEditor({municipalityId,profileId,departments,supervisor=false,onConfigureManager,onOrganogram}:{municipalityId:string;profileId:string;departments:MunicipalDepartmentRecord[];supervisor?:boolean;onConfigureManager?:(unit:MunicipalDepartmentRecord,kind:Kind)=>void;onOrganogram?:()=>void}){
 const [open,setOpen]=useState(false);
 const [rows,setRows]=useState<Link[]|null>(null);
 const [search,setSearch]=useState("");
 const [folders,setFolders]=useState<Set<Folder>>(()=>new Set());
 const [pages,setPages]=useState<Record<Folder,number>>({secretaria:1,diretoria:1});
 const pageSize=10;
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState("");
 const [retry,setRetry]=useState(0);
 useEffect(()=>{
  if(!open)return;
  let alive=true;setRows(null);setError("");
  void (async()=>{try{
   if(!db||!isNeonBackend)throw Error("Cadastro institucional indisponível.");
   const {data,error}=await db.rpc("list_municipal_department_leadership_v191",{m:municipalityId,p:profileId});
   if(error)throw Error(error.message||"Não foi possível consultar as designações.");
   const result=parseLinks(data,municipalityId,profileId);if(alive)setRows(result);
  }catch(e){if(alive)setError(e instanceof Error?e.message:"Falha ao consultar designações.");}})();
  return()=>{alive=false;};
 },[open,municipalityId,profileId,retry,supervisor]);
 const local=departments.filter(d=>d.isActive&&d.municipalityId===municipalityId).sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,"pt-BR"));
 const tree=buildOrganizationRows(local);
 const kindsFor=(unit:MunicipalDepartmentRecord,group:Folder)=>availableKinds(unit).filter(kind=>kind===group||kind===group+"_adjunta");
 const normalize=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR").trim();
 const byId=new Map(local.map(unit=>[unit.id,unit]));
 const parentPath=(unit:MunicipalDepartmentRecord)=>{
  const names:string[]=[];const seen=new Set([unit.id]);let parentId=unit.parentDepartmentId;
  while(parentId&&!seen.has(parentId)){seen.add(parentId);const parent=byId.get(parentId);if(!parent)break;names.unshift(parent.name);parentId=parent.parentDepartmentId;}
  return names.join(" › ");
 };
 const entriesFor=(group:Folder,query=search)=>tree.flatMap(({unit})=>{
  const kinds=kindsFor(unit,group);
  if(!kinds.length)return [];
  const parent=parentPath(unit);
  const haystack=normalize([unit.name,unit.code,parent,...kinds.map(kind=>labels[kind])].join(" "));
  const tokens=normalize(query).split(/\s+/).filter(Boolean);
  if(!tokens.every(token=>haystack.includes(token)))return [];
  return [{unit,kinds,parent}];
 });
 const changeSearch=(value:string)=>{
  setSearch(value);setPages({secretaria:1,diretoria:1});
  setFolders(new Set(value.trim()? (["secretaria","diretoria"] as const).filter(group=>entriesFor(group,value).length>0):[]));
 };
 const toggleFolder=(group:Folder)=>setFolders(old=>{const next=new Set(old);if(next.has(group))next.delete(group);else next.add(group);return next;});
 const changeManagement=async(link:Link,enabled:boolean)=>{
  if(busy||!rows||!db||!isNeonBackend||!onConfigureManager)return;
  if(!window.confirm(enabled?"Autorizar atuação como gestor nesta unidade, preservando as lotações operacionais?":"Revogar a gestão nesta unidade? Uma sessão gestora ativa retornará ao contexto operacional."))return;
  setBusy(link.id);setError("");
  try{const {data,error}=await db.rpc("set_municipal_leadership_management_v203",{m:municipalityId,p:profileId,designation:link.id,enabled});if(error)throw Error(error.message||"Gestão não confirmada.");const next=parseLinks(data,municipalityId,profileId);const confirmed=next.find(item=>item.id===link.id&&item.isActive);if(!confirmed||confirmed.managementAuthorized!==enabled)throw Error("O banco não confirmou a autorização de gestão solicitada.");setRows(next);window.dispatchEvent(new Event("sigapro:registry-department-links-updated"));window.dispatchEvent(new Event("sigapro:municipal-authority-updated"));try{window.localStorage.setItem("sigapro:municipal-leadership:revision:"+municipalityId,String(Date.now()));}catch{/* focus revalidates */}}catch(e){setError(e instanceof Error?e.message:"Falha ao autorizar gestão.");}finally{setBusy(null);}
 };
 const changeCompetence=async(link:Link,enabled:boolean)=>{
  if(busy||!rows||!db||!isNeonBackend)return;
  if(enabled&&!window.confirm("Confirmar competência formal de Urbanismo para "+link.departmentName+"? A autorização permite decisão e assinatura somente no contexto competente."))return;
  setBusy(link.id);setError("");
  try{
   const {data,error}=await db.rpc("set_municipal_leadership_urbanism_v200",{m:municipalityId,p:profileId,designation:link.id,enabled});
   if(error)throw Error(error.message||"Competência não confirmada.");
   setRows(parseLinks(data,municipalityId,profileId));
   window.dispatchEvent(new Event("sigapro:municipal-authority-updated"));
   window.dispatchEvent(new Event("sigapro:registry-department-links-updated"));
   try{window.localStorage.setItem("sigapro:municipal-leadership:revision:"+municipalityId,String(Date.now()));}catch{/* revalidação ao retornar */}
  }catch(e){setError(e instanceof Error?e.message:"Falha ao salvar competência.");}finally{setBusy(null);}
 };
 const change=async(departmentId:string,kind:Kind,enabled:boolean)=>{
  if(busy||!rows||!db||!isNeonBackend)return;
  setBusy(departmentId+kind);setError("");
  try{const {data,error}=await db.rpc("set_municipal_department_leadership_v191",{m:municipalityId,p:profileId,d:departmentId,k:kind,enabled});
   if(error)throw Error(error.message||"Não foi possível salvar.");
   setRows(parseLinks(data,municipalityId,profileId));
   window.dispatchEvent(new Event("sigapro:registry-department-links-updated"));
   try{window.localStorage.setItem("sigapro:municipal-leadership:revision:"+municipalityId,String(Date.now()));}catch{/* focus revalidates */}
  }catch(e){setError(e instanceof Error?e.message:"Falha ao salvar.");}finally{setBusy(null);}
 };
 const linkedRoles=(rows??[]).filter(link=>link.isActive&&byId.has(link.departmentId)&&availableKinds(byId.get(link.departmentId)!).includes(link.kind));
 const pendingRoles=linkedRoles.filter(link=>!link.canManage);
 return <section data-department-leadership="true" className="min-w-0 rounded-[18px] border border-slate-200 bg-white text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
  <button type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open} className="flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
   <BriefcaseBusiness size={19} className="shrink-0 text-sky-700 dark:text-sky-300"/><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Cargos e funções do organograma</span><span className="block text-xs text-slate-600 dark:text-slate-300">Diretores e secretários por departamento{rows?" · "+rows.filter(r=>r.isActive).length+" designação(ões) ativa(s)":""}</span></span><ChevronDown size={17} className={"shrink-0 "+(open?"rotate-180":"")}/>
  </button>
  {open?<div className="space-y-3 border-t border-slate-200 p-3 dark:border-slate-700">
   <div className="flex flex-wrap items-center gap-2"><div className="relative min-w-0 flex-[1_1_210px]"><Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-500 dark:text-slate-300"/><input aria-label="Pesquisar departamento para direção ou secretaria" value={search} onChange={e=>changeSearch(e.target.value)} placeholder="Buscar cargo, departamento ou sigla" className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-9 text-xs text-slate-950 placeholder:text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-300"/>{search?<button type="button" aria-label="Limpar pesquisa" onClick={()=>changeSearch("")} className="absolute right-1 top-1 inline-flex h-8 w-8 items-center justify-center rounded-lg"><X size={15}/></button>:null}</div><Button type="button" variant="outline" size="sm" onClick={()=>changeSearch("")}>Recolher tudo</Button></div>
   {linkedRoles.length>0?<div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700" aria-label="Cargos vinculados ao organograma">
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-semibold">Cargos vinculados</h3><span className="text-[11px] text-slate-600 dark:text-slate-300">{linkedRoles.length-pendingRoles.length} autorizado(s) · {pendingRoles.length} pendente(s)</span></div>
    {pendingRoles.length>0?<p className="text-xs leading-5 text-slate-700 dark:text-slate-200">A designação já concede gestão quando a lotação operacional está regular. Os cargos pendentes exigem somente revisão de vínculo ou de uma suspensão anterior.</p>:<p role="status" className="text-xs leading-5 text-emerald-800 dark:text-emerald-300">Todos os cargos vinculados estão disponíveis para gestão.</p>}
    <ul className="divide-y divide-slate-200 dark:divide-slate-700">{linkedRoles.map(link=>{const unit=byId.get(link.departmentId)!;const parent=parentPath(unit);return <li key={link.id} className="flex min-w-0 flex-wrap items-center gap-2 py-2">
     <div className="min-w-0 flex-1 basis-[190px]"><p className="break-words text-xs font-semibold"><MunicipalDepartmentName code={unit.code} name={unit.name}/> · {labels[link.kind]}</p>{parent?<p className="break-words text-[11px] text-slate-600 dark:text-slate-300">{parent}</p>:null}<p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">{link.isCurrent?"Gestão ativa":link.canManage?"Gestão autorizada":"Vínculo a revisar"}</p></div>
     {onConfigureManager&&!link.canManage&&(link.canConfigureMixed||link.managementAuthorized)?<Button type="button" size="sm" variant="outline" aria-label={(link.managementAuthorized?"Revogar gestão em ":"Autorizar gestão em ")+unit.name+" · "+labels[link.kind]} disabled={Boolean(busy)||(!link.managementAuthorized&&!link.canConfigureMixed)} onClick={()=>void changeManagement(link,!link.managementAuthorized)} className={"min-h-8 h-auto whitespace-normal rounded-lg "+(!link.managementAuthorized?"!bg-sky-800 !text-white":"")}>{busy===link.id?"Confirmando…":link.managementAuthorized?"Revogar gestão":"Autorizar gestão"}</Button>:!link.canManage&&onConfigureManager?<Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={()=>onConfigureManager(unit,link.kind)} className="h-8 rounded-lg">Configurar gestão</Button>:null}
     {link.canManage&&(link.urbanismEligible||link.urbanismAuthorized)?<label className="flex w-full min-w-0 items-center gap-2 text-[11px] font-semibold text-slate-800 dark:text-slate-100"><input type="checkbox" checked={link.urbanismAuthorized===true} disabled={Boolean(busy)} onChange={e=>void changeCompetence(link,e.target.checked)} className="h-4 w-4 shrink-0 accent-sky-700"/>Competência de Urbanismo</label>:null}
    </li>;})}</ul>
   </div>:null}
   {onOrganogram?<Button type="button" variant="outline" size="sm" onClick={onOrganogram} className="rounded-lg"><Network size={15}/> Abrir organograma municipal</Button>:null}
   {rows===null&&!error?<p role="status" className="text-xs">Consultando designações…</p>:null}
   {rows!==null?<div className="space-y-2">{(["secretaria","diretoria"] as const).map(group=>{
    const entries=entriesFor(group);const Icon=group==="diretoria"?BriefcaseBusiness:Landmark;const title=group==="diretoria"?"Diretorias":"Secretarias e secretários adjuntos";
    const active=rows.filter(row=>row.isActive&&(row.kind===group||row.kind===group+"_adjunta")).length;
    const groupOpen=folders.has(group);
    return <div key={group} className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
     <button type="button" aria-expanded={groupOpen} onClick={()=>toggleFolder(group)} className="flex w-full min-w-0 items-center gap-2 px-3 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
      <Icon size={17} className="shrink-0 text-sky-700 dark:text-sky-300"/>
      <span className="min-w-0 flex-1 text-xs font-semibold text-slate-950 dark:text-white">{title}</span>
      <span className="shrink-0 text-[11px] tabular-nums text-slate-600 dark:text-slate-300">{active} vínculo(s) · {entries.length} unidades</span>
      <ChevronDown size={16} className={"shrink-0 "+(groupOpen?"rotate-180":"")}/>
     </button>
     {groupOpen?<ul aria-label={title+" — unidades do organograma"} className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
      {entries.slice(0,pages[group]*pageSize).map(({unit,kinds,parent})=><li key={unit.id} data-leadership-unit={unit.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
       <div className="min-w-0 flex-1 basis-[200px]">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"><span className="min-w-0 break-words text-xs font-semibold leading-5 text-slate-950 dark:text-white"><MunicipalDepartmentName code={unit.code} name={unit.name}/></span></div>
        {parent?<div className="truncate text-[11px] leading-5 text-slate-600 dark:text-slate-300" title={parent}>{parent}</div>:null}
       </div>
       <div className="flex max-w-full flex-wrap gap-1.5">{kinds.map(kind=>{const linked=rows.some(r=>r.departmentId===unit.id&&r.kind===kind&&r.isActive);return <Button key={kind} type="button" variant={linked?"default":"outline"} size="sm" aria-pressed={linked} aria-label={(linked?"Retirar ":"Designar ")+labels[kind]+" em "+unit.name} disabled={Boolean(busy)} onClick={()=>void change(unit.id,kind,!linked)} className={"min-h-8 h-auto max-w-full whitespace-normal rounded-lg px-2.5 py-1.5 text-xs leading-4 "+(linked?"!bg-sky-800 !text-white":"!border-slate-300 !text-slate-900 dark:!border-slate-600 dark:!text-white")}>{busy===unit.id+kind?"Salvando…":linked?labels[kind]+" ✓":labels[kind]}</Button>})}</div>
       {rows.filter(link=>link.departmentId===unit.id&&link.isActive&&kinds.includes(link.kind)).map(link=><span key={link.id} className="w-full text-[11px] text-slate-600 dark:text-slate-300">{labels[link.kind]} · {link.isCurrent?"Gestão ativa":link.canManage?"Gestão autorizada":"Aguardando autorização de gestão"}</span>)}
      </li>)}
      {entries.length===0?<li className="p-3 text-xs text-slate-600 dark:text-slate-300">Nenhum cargo disponível nesta pasta para a pesquisa.</li>:null}
      {entries.length>pages[group]*pageSize?<li className="p-2"><Button type="button" variant="outline" size="sm" className="w-full rounded-lg" onClick={()=>setPages(old=>({...old,[group]:old[group]+1}))}>Mostrar mais ({entries.length-pages[group]*pageSize})</Button></li>:null}
     </ul>:null}
    </div>;
   })}{search.trim()&&entriesFor("secretaria").length+entriesFor("diretoria").length===0?<p role="status" className="px-2 text-xs text-slate-600 dark:text-slate-300">Nenhum cargo ou unidade encontrado.</p>:null}</div>:null}
   {rows?.filter(r=>{const unit=byId.get(r.departmentId);return !unit||!r.isActive||!availableKinds(unit).includes(r.kind);}).map(r=><div key={r.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 p-2 text-xs dark:border-amber-800"><span className="min-w-0 flex-1 break-words">{byId.get(r.departmentId)?.name??r.departmentName} · {labels[r.kind]} · {r.isActive?"Vínculo a revisar":"Suspenso"}</span><Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={()=>void change(r.departmentId,r.kind,false)}>Retirar</Button></div>)}
   {error?<div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 p-3 text-xs text-rose-900 dark:bg-rose-950 dark:text-rose-200">{error}{rows===null?<Button type="button" size="sm" variant="outline" onClick={()=>setRetry(v=>v+1)}>Tentar novamente</Button>:null}</div>:null}
   <p className="flex items-start gap-2 text-[11px] leading-5 text-slate-600 dark:text-slate-300"><ShieldCheck size={15} className="mt-0.5 shrink-0"/> Cargos titulares e adjuntos vinculados à unidade existente, com auditoria. Acesso operacional, lotação e competência de assinatura são definidos separadamente.</p>
  </div>:null}
 </section>;
}
