import {useState} from "react";
import {ChevronDown,ChevronRight,Folder,Search,Users} from "lucide-react";
import {buildOrganizationRows,filterOrganizationRows} from "@/lib/municipalOrganizationTree";
import type {MunicipalDepartmentRecord} from "@/integrations/backend/platform";
import type {SessionUser} from "@/lib/platform";
import type {RegistryDepartmentLink} from "@/lib/municipalRegistryDepartments";
export function MunicipalUserDepartmentFolders({departments,links,users,selectedId,onSelect,loading,planName,limit,registeredCount,error,onRetry}:{
 departments:MunicipalDepartmentRecord[];links:RegistryDepartmentLink[]|null;users:readonly SessionUser[];selectedId:string|null;onSelect:(id:string|null)=>void;loading:boolean;planName?:string;limit:number|null;registeredCount:number;error:string;onRetry:()=>void;
}){
 const [open,setOpen]=useState(false);
 const [query,setQuery]=useState("");
 const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
 const tree=buildOrganizationRows(departments);
 const visible=filterOrganizationRows(tree,query,expanded);
 const selected=departments.find(d=>d.id===selectedId);
 const userIds=new Set(users.map(u=>u.id));
 const counts=new Map<string,Set<string>>();
 for(const link of links??[]){if(!userIds.has(link.profileId))continue;const ids=counts.get(link.departmentId)??new Set<string>();ids.add(link.profileId);counts.set(link.departmentId,ids);}
 const toggle=(id:string)=>setExpanded(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});
 return <section data-user-department-folders="true" className="min-w-0 rounded-xl border border-border bg-card text-card-foreground">
 <div className="flex min-w-0 flex-wrap items-center gap-2 p-2">
  <button data-folder-control="all" type="button" aria-pressed={!selectedId} onClick={()=>onSelect(null)} className="inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold"><Users size={15} aria-hidden="true"/><span>Todos os usuários</span></button>
  <button data-folder-control="toggle" type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)} className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 text-left text-xs font-semibold hover:bg-muted"><Folder size={16} className="shrink-0"/><span className="min-w-0 flex-1">Departamentos{selected?" · "+selected.name:""}</span><span data-folder-count="true" className="shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums">{loading?"…":departments.length}</span><ChevronDown size={16} className={"shrink-0 "+(open?"rotate-180":"")}/></button>
 </div>
 {open?<div className="space-y-2 border-t border-border p-3">
  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span data-folder-meta="true">{planName?"Plano "+planName:"Contrato não confirmado"} · {registeredCount} unidades cadastradas{limit===null?"": " / "+limit}</span><button data-folder-control="secondary" type="button" onClick={()=>{setExpanded(new Set());setQuery("");}} className="rounded-lg border border-border px-3 py-2 text-foreground">Recolher tudo</button></div>
  {limit!==null&&registeredCount>limit?<p className="text-xs text-muted-foreground">O cadastro supera o limite contratual. Os registros existentes são preservados; regularize o organograma ou o plano.</p>:null}
  <div className="relative"><Search data-folder-icon="search" size={15} className="pointer-events-none absolute left-3 top-3 text-muted-foreground"/><input aria-label="Buscar pasta de departamento" placeholder="Buscar departamento ou sigla" value={query} onChange={e=>setQuery(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground"/></div>
  {loading?<p role="status" className="text-xs text-muted-foreground">Consultando plano e organograma…</p>:null}
  {error?<div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{error}<button data-folder-control="secondary" type="button" onClick={onRetry} className="rounded-lg border border-border px-2 py-1 text-foreground">Tentar novamente</button></div>:null}
  {!loading&&visible.length===0?<p className="text-xs text-muted-foreground">Nenhuma unidade disponível para este filtro e contrato.</p>:null}
  {!loading&&visible.length>0?<ul aria-label="Pastas dos departamentos da Prefeitura" className="divide-y divide-border overflow-hidden rounded-lg border border-border">{visible.map(({unit,depth,childCount})=>{
   const branchOpen=Boolean(query.trim())||expanded.has(unit.id);
   return <li data-folder-row="true" key={unit.id} className={"flex min-w-0 items-center gap-1 py-1 pr-2 "+(selectedId===unit.id?"bg-muted":"")} style={{paddingInlineStart:4+Math.min(depth,4)*12}}>
    {childCount>0?<button data-folder-control="expand" type="button" aria-label={(branchOpen?"Recolher ":"Expandir ")+unit.name} aria-expanded={branchOpen} disabled={Boolean(query.trim())} onClick={()=>toggle(unit.id)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-muted">{branchOpen?<ChevronDown size={15}/>:<ChevronRight size={15}/>}</button>:<span className="w-8 shrink-0"/>}
    <button data-folder-control="unit" type="button" aria-label={`${unit.name} ${unit.code} · ${links===null?"contagem indisponível":(counts.get(unit.id)?.size??0)+" usuário(s)"}`} aria-pressed={selectedId===unit.id} disabled={links===null} onClick={()=>{onSelect(unit.id);setOpen(false);}} className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left hover:bg-muted"><Folder data-folder-icon="unit" size={15} className="shrink-0"/><span className="min-w-0 flex-1 text-xs font-semibold break-words">{unit.name}<span data-folder-meta="true" className="ml-2 inline-block text-[11px] font-medium">{unit.code}</span></span><span data-folder-count="true" className="shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold tabular-nums">{links===null?"—":counts.get(unit.id)?.size??0}</span></button>
   </li>;
  })}</ul>:null}
 </div>:null}
 </section>;
}
