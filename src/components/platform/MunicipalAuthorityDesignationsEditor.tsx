import {useEffect,useState} from "react";
import {Landmark,BriefcaseBusiness,Plus,Check,ShieldCheck,ChevronDown,ChevronRight,Building2,Search,Network,X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {listRemoteMunicipalAuthorityDesignations,setRemoteMunicipalAuthorityDesignation,setRemoteMunicipalAuthorityPreferences,type MunicipalDepartmentRecord} from "@/integrations/backend/platform";
import {MUNICIPAL_AUTHORITY_UPDATED} from "@/hooks/useMunicipalAuthority";
import {isAuthorityKind,type MunicipalAuthorityDesignation} from "@/lib/municipalAuthorityDesignations";
import {isAdjunctUnit} from "@/lib/municipalUnitCodes";
import {buildOrganizationRows,filterOrganizationRows} from "@/lib/municipalOrganizationTree";
export function MunicipalAuthorityDesignationsEditor({municipalityId,profileId,departments,onOrganogram,supervisor,currentDepartment,onSelectDepartment}:{municipalityId:string;profileId:string;departments:MunicipalDepartmentRecord[];onOrganogram:()=>void;supervisor:boolean;currentDepartment?:string;onSelectDepartment?:(department:MunicipalDepartmentRecord)=>void}){
 const [rows,setRows]=useState<MunicipalAuthorityDesignation[]|null>(null);
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState("");
 const [search,setSearch]=useState("");
 const [panelOpen,setPanelOpen]=useState(false);
 const [expanded,setExpanded]=useState<Set<string>>(()=>new Set());
 const [detailsId,setDetailsId]=useState<string|null>(null);
 const officeTitle=(unit:MunicipalDepartmentRecord)=>{
  const adjunct=isAdjunctUnit(unit.name);
  const subject=unit.name.replace(/^(secretaria|diretoria)(\s+adjunta)?\s+(de|do|da|dos|das)\s+/i,"").replace(/^(secretaria|diretoria)(\s+adjunta)?\s+/i,"");
  return (unit.unitType==="secretaria"?(adjunct?"Secretário adjunto":"Secretário"):(adjunct?"Diretor adjunto":"Diretor"))+" · "+subject;
 };
 useEffect(()=>{let alive=true;setRows(null);setError("");void listRemoteMunicipalAuthorityDesignations(municipalityId,profileId).then(v=>{if(alive)setRows(v);}).catch(()=>{if(alive)setError("Não foi possível consultar as designações institucionais.");});return()=>{alive=false;};},[municipalityId,profileId]);
 const localDepartments=departments.filter(d=>d.isActive&&d.municipalityId===municipalityId).sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,"pt-BR"));
 const tree=buildOrganizationRows(localDepartments);
 const activeRows=rows?.filter(r=>r.isActive)??[];
 const activeIds=new Set(activeRows.map(r=>r.departmentId));
 const searching=Boolean(search.trim());
 const searchable=tree.map(row=>({...row,unit:{...row.unit,name:row.unit.name+(isAuthorityKind(row.unit.unitType)?" "+officeTitle(row.unit):"")}}));
 const matchingIds=new Set(filterOrganizationRows(searchable,search,expanded).map(row=>row.unit.id));
 const visible=tree.filter(row=>matchingIds.has(row.unit.id));
 const belongsToDesignation=(department:MunicipalDepartmentRecord)=>{const seen=new Set<string>();let parent=department.parentDepartmentId;while(parent&&!seen.has(parent)){if(activeIds.has(parent))return true;seen.add(parent);parent=localDepartments.find(d=>d.id===parent)?.parentDepartmentId??null;}return false;};
 const toggle=(id:string)=>setExpanded(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});
 const change=async(id:string,enabled:boolean)=>{if(busy||!rows)return;setBusy(id);setError("");try{setRows(await setRemoteMunicipalAuthorityDesignation(municipalityId,profileId,id,enabled));window.dispatchEvent(new Event(MUNICIPAL_AUTHORITY_UPDATED));}catch(e){setError(e instanceof Error?e.message:"Não foi possível salvar.");}finally{setBusy(null);}};
 const updatePreferences=async(row:MunicipalAuthorityDesignation,primary:boolean|null,urbanism:boolean|null)=>{
 if(busy||!rows||!row.isActive)return;
 setBusy(row.departmentId);setError("");
 try{setRows(await setRemoteMunicipalAuthorityPreferences(municipalityId,profileId,row.id,primary,urbanism));window.dispatchEvent(new Event(MUNICIPAL_AUTHORITY_UPDATED));}
 catch(e){setError(e instanceof Error?e.message:"Não foi possível salvar a competência.");}finally{setBusy(null);}
 };
 return <section data-municipal-authority-designations="true" className="min-w-0 overflow-hidden rounded-[18px] border border-slate-200 bg-white text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
 <button type="button" aria-expanded={panelOpen} onClick={()=>setPanelOpen(old=>!old)} className="flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
  <Network size={19} className="shrink-0 text-sky-700 dark:text-sky-300"/>
  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Autoridade institucional — designações complementares</span><span className="block text-xs text-slate-600 dark:text-slate-300">{rows===null?"Consultando vínculos…":activeRows.length+" designação(ões) complementar(es)"}{currentDepartment?" · "+currentDepartment:""}</span></span>
  <ChevronDown size={17} className={"shrink-0 "+(panelOpen?"rotate-180":"")}/>
 </button>
 {panelOpen?<div className="space-y-3 border-t border-slate-200 p-3 dark:border-slate-700 sm:p-4">
  <div className="flex flex-wrap items-center gap-2">
   <div className="relative min-w-0 flex-[1_1_200px]"><Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-3 text-slate-500 dark:text-slate-300"/><input aria-label="Buscar unidade institucional" value={search} onChange={e=>{setSearch(e.target.value);setDetailsId(null);}} placeholder="Buscar cargo, unidade ou sigla" className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-9 text-xs text-slate-950 placeholder:text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-300"/>{search?<button type="button" aria-label="Limpar pesquisa" onClick={()=>setSearch("")} className="absolute right-1 top-1 inline-flex h-8 w-8 items-center justify-center rounded-lg"><X size={15}/></button>:null}</div>
   <Button type="button" variant="outline" size="sm" onClick={onOrganogram} className="h-9 rounded-lg"><Plus size={14}/> Nova unidade</Button>
   <Button type="button" variant="outline" size="sm" disabled={searching} onClick={()=>{setExpanded(new Set());setDetailsId(null);}} className="h-9 rounded-lg">Recolher tudo</Button>
  </div>
  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300"><span>{localDepartments.length} unidades · {visible.length} visíveis</span><span>Assinatura exige autorização expressa.</span></div>
  {rows===null&&!error?<p role="status" className="text-xs text-slate-600 dark:text-slate-300">Consultando designações…</p>:null}
  {rows!==null?<ul aria-label="Organograma para designação de autoridades" className="min-w-0 divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
   {visible.map(({unit,depth,childCount,detached})=>{
    const authority=isAuthorityKind(unit.unitType);
    const row=activeRows.find(item=>item.departmentId===unit.id);
    const open=searching||expanded.has(unit.id);
    const Icon=unit.unitType==="secretaria"?Landmark:unit.unitType==="diretoria"?BriefcaseBusiness:Building2;
    const current=unit.name===currentDepartment;
    return <li key={unit.id} data-authority-tree-node="true" data-depth={depth} className={row?"bg-emerald-50 dark:bg-emerald-950/30":"bg-white dark:bg-slate-900"}>
     <div className="flex min-w-0 flex-wrap items-center gap-2 py-2 pr-2" style={{paddingInlineStart:8+Math.min(depth,4)*12}}>
      {childCount>0?<button type="button" aria-expanded={open} aria-label={(open?"Recolher ":"Expandir ")+unit.name} disabled={searching} onClick={()=>toggle(unit.id)} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-sky-500 dark:hover:bg-slate-700">{open?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</button>:<span className="inline-flex h-8 w-8 shrink-0 items-center justify-center text-slate-600 dark:text-slate-300"><Icon size={15}/></span>}
      <div className="min-w-0 flex-1 basis-[120px]"><p className="break-words text-xs font-semibold text-slate-950 dark:text-white">{authority?officeTitle(unit):unit.name}</p><p className="break-words text-[11px] text-slate-600 dark:text-slate-300">{unit.code||unit.unitType}{row?" · Designado":current?" · Lotação atual":belongsToDesignation(unit)?" · Unidade subordinada":""}{row?.isPrimary?" · Sigla principal":""}{row?.urbanismAuthorized?" · Competência urbanística":""}{detached?" · Hierarquia a revisar":""}</p></div>
      {authority?<><Button type="button" size="sm" aria-pressed={Boolean(row)} aria-label={(row?"Retirar ":"Designar ")+unit.name} disabled={Boolean(busy)} onClick={()=>void change(unit.id,!row)} className={"h-8 shrink-0 rounded-lg "+(row?"border border-emerald-300 !bg-white !text-emerald-900 dark:!bg-emerald-950 dark:!text-emerald-100":"!bg-sky-800 !text-white dark:!bg-sky-600")}>{busy===unit.id?"Salvando…":row?<><Check size={14}/> Retirar</>:"Designar"}</Button>{row?<Button type="button" variant="outline" size="sm" aria-expanded={detailsId===unit.id} aria-label={"Competências de "+unit.name} onClick={()=>setDetailsId(old=>old===unit.id?null:unit.id)} className="h-8 shrink-0 rounded-lg"><ChevronDown size={15} className={detailsId===unit.id?"rotate-180":""}/></Button>:null}</>:supervisor&&onSelectDepartment?<Button type="button" size="sm" variant="outline" disabled={Boolean(busy)||current} onClick={()=>onSelectDepartment(unit)} className="h-8 shrink-0 rounded-lg !text-slate-900 dark:!text-white">{current?"Atual":"Definir lotação"}</Button>:null}
     </div>
     {row&&detailsId===unit.id?<div className="mx-3 mb-2 space-y-1 rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
      <label className="flex min-h-8 cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-100"><input type="radio" name={"authority-primary-"+profileId} checked={row.isPrimary} disabled={Boolean(busy)} onChange={()=>void updatePreferences(row,true,null)} className="h-4 w-4 shrink-0 accent-sky-700"/><span>{row.isPrimary?"Sigla principal fixada":"Fixar sigla antes do nome"}</span></label>
      <label className="flex min-h-8 cursor-pointer items-start gap-2 text-[11px] leading-5 text-slate-700 dark:text-slate-100"><input type="checkbox" checked={row.urbanismAuthorized} disabled={Boolean(busy)||(!supervisor&&!row.urbanismAuthorized)} onChange={e=>{if(e.target.checked&&!window.confirm("Confirmar a competência urbanística formal desta autoridade para "+unit.name+"?"))return;void updatePreferences(row,null,e.target.checked);}} className="mt-0.5 h-4 w-4 shrink-0 accent-sky-700"/><span>Competência urbanística {unit.unitType==="diretoria"?"· assinatura e supervisão":"· assinatura complementar"}{!supervisor&&!row.urbanismAuthorized?<span className="block text-slate-500 dark:text-slate-400">Exige perfil de Supervisão</span>:null}</span></label>
     </div>:null}
    </li>;
   })}
   {visible.length===0?<li className="p-3 text-xs text-slate-600 dark:text-slate-300">Nenhuma unidade encontrada.</li>:null}
  </ul>:null}
  {rows?.filter(r=>!r.isActive).map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 p-2 text-xs dark:border-amber-800"><span>{r.departmentName} — designação suspensa</span><Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={()=>void change(r.departmentId,false)}>Retirar</Button></div>)}
  <p className="flex items-start gap-2 text-[11px] leading-5 text-slate-600 dark:text-slate-300"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0"/> As designações são registradas no banco. A hierarquia não concede acesso operacional nem assinatura automaticamente.</p>
  {error?<p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-900 dark:bg-rose-950 dark:text-rose-200">{error}</p>:null}
 </div>:null}
 </section>;
}
