import {useEffect,useState} from "react";
import {BriefcaseBusiness,Landmark,ChevronDown,ChevronRight,Search,ShieldCheck} from "lucide-react";
import {Button} from "@/components/ui/button";
import {backendClient as db} from "@/integrations/backend/databaseClient";
import {isNeonBackend} from "@/integrations/backend/config";
import type {MunicipalDepartmentRecord} from "@/integrations/backend/platform";
import {buildOrganizationRows,filterOrganizationRows} from "@/lib/municipalOrganizationTree";

type Kind="diretoria"|"secretaria"|"diretoria_adjunta"|"secretaria_adjunta";
type Folder="diretoria"|"secretaria";
type Link={id:string;municipalityId:string;profileId:string;departmentId:string;departmentName:string;kind:Kind;isActive:boolean};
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
export function MunicipalDepartmentLeadershipEditor({municipalityId,profileId,departments}:{municipalityId:string;profileId:string;departments:MunicipalDepartmentRecord[]}){
 const [open,setOpen]=useState(false);
 const [rows,setRows]=useState<Link[]|null>(null);
 const [search,setSearch]=useState("");
 const [folder,setFolder]=useState<Folder|null>(null);
 const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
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
 },[open,municipalityId,profileId,retry]);
 const local=departments.filter(d=>d.isActive&&d.municipalityId===municipalityId).sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,"pt-BR"));
 const tree=buildOrganizationRows(local);
 const kindsFor=(unit:MunicipalDepartmentRecord,group:Folder)=>availableKinds(unit).filter(kind=>kind===group||kind===group+"_adjunta");
 const visibleFor=(group:Folder)=>{
  const ids=new Set<string>();const byId=new Map(tree.map(row=>[row.unit.id,row]));
  for(const row of tree){if(!kindsFor(row.unit,group).length)continue;let current:typeof row|undefined=row;while(current&&!ids.has(current.unit.id)){ids.add(current.unit.id);current=current.parentId?byId.get(current.parentId):undefined;}}
  const branch=tree.filter(row=>ids.has(row.unit.id)).map(row=>({...row,childCount:tree.filter(child=>child.parentId===row.unit.id&&ids.has(child.unit.id)).length}));
  const searchable=branch.map(row=>({...row,unit:{...row.unit,name:row.unit.name+" "+kindsFor(row.unit,group).map(kind=>labels[kind]).join(" ")}}));
  const visibleIds=new Set(filterOrganizationRows(searchable,search,expanded).map(row=>row.unit.id));
  return branch.filter(row=>visibleIds.has(row.unit.id));
 };
 const toggle=(id:string)=>setExpanded(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});
 const change=async(departmentId:string,kind:Kind,enabled:boolean)=>{
  if(busy||!rows||!db||!isNeonBackend)return;
  setBusy(departmentId+kind);setError("");
  try{const {data,error}=await db.rpc("set_municipal_department_leadership_v191",{m:municipalityId,p:profileId,d:departmentId,k:kind,enabled});
   if(error)throw Error(error.message||"Não foi possível salvar.");
   setRows(parseLinks(data,municipalityId,profileId));
   window.dispatchEvent(new Event("sigapro:registry-department-links-updated"));
  }catch(e){setError(e instanceof Error?e.message:"Falha ao salvar.");}finally{setBusy(null);}
 };
 return <section data-department-leadership="true" className="min-w-0 rounded-[18px] border border-slate-200 bg-white text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
  <button type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open} className="flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
   <BriefcaseBusiness size={19} className="shrink-0 text-sky-700 dark:text-sky-300"/><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Diretores e secretários por departamento</span><span className="block text-xs text-slate-600 dark:text-slate-300">{rows?rows.filter(r=>r.isActive).length+" designação(ões) ativa(s)":"Designar o servidor nas unidades de sua responsabilidade"}</span></span><ChevronDown size={17} className={"shrink-0 "+(open?"rotate-180":"")}/>
  </button>
  {open?<div className="space-y-3 border-t border-slate-200 p-3 dark:border-slate-700">
   <div className="flex flex-wrap items-center gap-2"><div className="relative min-w-0 flex-[1_1_210px]"><Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-500 dark:text-slate-300"/><input aria-label="Pesquisar departamento para direção ou secretaria" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar cargo, departamento ou sigla na pasta" className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs dark:border-slate-600 dark:bg-slate-800"/></div><Button type="button" variant="outline" size="sm" onClick={()=>{setSearch("");setExpanded(new Set());setFolder(null);}}>Recolher tudo</Button></div>
   {rows===null&&!error?<p role="status" className="text-xs">Consultando designações…</p>:null}
   {rows!==null?<div className="space-y-2">{(["diretoria","secretaria"] as const).map(group=>{const visible=visibleFor(group);const Icon=group==="diretoria"?BriefcaseBusiness:Landmark;const title=group==="diretoria"?"Diretorias":"Secretarias e secretários adjuntos";const active=rows.filter(row=>row.isActive&&(row.kind===group||row.kind===group+"_adjunta")).length;const groupOpen=folder===group;return <div key={group} className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"><button type="button" aria-expanded={groupOpen} onClick={()=>{setFolder(old=>old===group?null:group);setExpanded(new Set());}} className="flex w-full min-w-0 items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800"><Icon size={17} className="shrink-0 text-sky-700 dark:text-sky-300"/><span className="min-w-0 flex-1 text-xs font-semibold">{title}</span><span className="shrink-0 text-[11px] text-slate-600 dark:text-slate-300">{active} vínculo(s)</span><ChevronDown size={16} className={"shrink-0 "+(groupOpen?"rotate-180":"")}/></button>{groupOpen?<ul aria-label={title+" — unidades do organograma"} className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
    {visible.map(({unit,depth,childCount})=>{const kinds=kindsFor(unit,group);const branchOpen=Boolean(search.trim())||expanded.has(unit.id);return <li key={unit.id} className="min-w-0">
     <div className="flex min-w-0 flex-wrap items-center gap-2 py-2 pr-2" style={{paddingInlineStart:8+Math.min(depth,4)*12}}>
      {childCount>0?<button type="button" aria-expanded={branchOpen} aria-label={(branchOpen?"Recolher ":"Expandir ")+unit.name} disabled={Boolean(search.trim())} onClick={()=>toggle(unit.id)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700">{branchOpen?<ChevronDown size={15}/>:<ChevronRight size={15}/>}</button>:<span aria-hidden="true" className="w-8 shrink-0"/>}
      <div className="min-w-0 flex-1 basis-[150px]"><div className="break-words text-xs font-semibold">{unit.name}</div><div className="text-[11px] text-slate-600 dark:text-slate-300">{unit.code||unit.unitType}</div></div>
      <div className="flex flex-wrap gap-1.5">{kinds.map(kind=>{const linked=rows.some(r=>r.departmentId===unit.id&&r.kind===kind);return <Button key={kind} type="button" variant={linked?"default":"outline"} size="sm" aria-pressed={linked} aria-label={(linked?"Retirar ":"Designar ")+labels[kind]+" em "+unit.name} disabled={Boolean(busy)} onClick={()=>void change(unit.id,kind,!linked)} className={"h-8 rounded-lg text-xs "+(linked?"!bg-sky-800 !text-white":"!text-slate-900 dark:!text-white")}>{busy===unit.id+kind?"Salvando…":linked?labels[kind]+" ✓":labels[kind]}</Button>})}</div>
     </div></li>})}
    {visible.length===0?<li className="p-3 text-xs">Nenhuma unidade encontrada.</li>:null}
   </ul>:null}</div>})}</div>:null}
   {rows?.filter(r=>!local.some(d=>d.id===r.departmentId)||!r.isActive).map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-xs"><span>{r.departmentName} · {labels[r.kind]} · Suspenso</span><Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={()=>void change(r.departmentId,r.kind,false)}>Retirar</Button></div>)}
   {error?<div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 p-3 text-xs text-rose-900 dark:bg-rose-950 dark:text-rose-200">{error}{rows===null?<Button type="button" size="sm" variant="outline" onClick={()=>setRetry(v=>v+1)}>Tentar novamente</Button>:null}</div>:null}
   <p className="flex items-start gap-2 text-[11px] leading-5 text-slate-600 dark:text-slate-300"><ShieldCheck size={15} className="mt-0.5 shrink-0"/> Cargos titulares e adjuntos vinculados à unidade existente, com auditoria. Acesso operacional, lotação e competência de assinatura são definidos separadamente.</p>
  </div>:null}
 </section>;
}
