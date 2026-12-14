import {useEffect,useState} from "react";
import {BriefcaseBusiness} from "lucide-react";
import {backendClient as db} from "@/integrations/backend/databaseClient";
import {isNeonBackend} from "@/integrations/backend/config";

const labels={diretoria:"Diretor",secretaria:"Secretário",diretoria_adjunta:"Diretor adjunto",secretaria_adjunta:"Secretário adjunto"} as const;
type Kind=keyof typeof labels;
export type LeadershipRow={id:string;municipalityId:string;profileId:string;departmentId:string;departmentName:string;kind:Kind;isActive:boolean};
export function parseOwnLeadership(value:unknown,m:string,p:string):LeadershipRow[]{
 if(!Array.isArray(value))throw Error("Cargos não confirmados.");
 const ids=new Set<string>();
 return value.map(item=>{
  if(!item||typeof item.id!=="string"||ids.has(item.id)||item.municipalityId!==m||item.profileId!==p||typeof item.departmentId!=="string"||typeof item.departmentName!=="string"||!Object.prototype.hasOwnProperty.call(labels,item.kind)||typeof item.isActive!=="boolean")throw Error("Cargo fora do escopo institucional.");
  ids.add(item.id);return item as LeadershipRow;
 }).filter(item=>item.isActive);
}
type Result={rows:LeadershipRow[];status:"idle"|"loading"|"ready"|"error"};
export function useOwnMunicipalLeadership(m:string,p:string,enabled:boolean):Result{
 const scope=JSON.stringify([m,p,enabled]);
 const [state,setState]=useState<(Result&{scope:string})|null>(null);
 useEffect(()=>{
  if(!enabled||!m||!p||!db||!isNeonBackend)return;
  let alive=true,epoch=0;
  setState({scope,rows:[],status:"loading"});
  const refresh=async()=>{
   const request=++epoch;
   try{
    const {data,error}=await db.rpc("list_municipal_department_leadership_v191",{m,p});
    if(error)throw Error("Consulta de cargos indisponível.");
    const rows=parseOwnLeadership(data,m,p);
    if(alive&&request===epoch)setState({scope,rows,status:"ready"});
   }catch{if(alive&&request===epoch)setState({scope,rows:[],status:"error"});}
  };
  const onRefresh=()=>{if(document.visibilityState!=="hidden")void refresh();};
  const onStorage=(e:StorageEvent)=>{if(e.key==="sigapro:municipal-leadership:revision:"+m||e.key==="sigapro:municipal-organogram:revision:"+m)onRefresh();};
  void refresh();
  window.addEventListener("focus",onRefresh);
  window.addEventListener("sigapro:registry-department-links-updated",onRefresh);
  window.addEventListener("sigapro:municipal-organogram-updated",onRefresh);
  window.addEventListener("storage",onStorage);
  document.addEventListener("visibilitychange",onRefresh);
  const timer=window.setInterval(onRefresh,30000);
  return()=>{alive=false;window.clearInterval(timer);window.removeEventListener("focus",onRefresh);window.removeEventListener("sigapro:registry-department-links-updated",onRefresh);window.removeEventListener("sigapro:municipal-organogram-updated",onRefresh);window.removeEventListener("storage",onStorage);document.removeEventListener("visibilitychange",onRefresh);};
 },[m,p,enabled,scope]);
 return enabled&&state?.scope===scope?state:{rows:[],status:enabled?"loading":"idle"};
}
export function MunicipalLeadershipSummary({result,dark}:{result:Result;dark:boolean}){
 if(result.status==="idle"||result.status==="loading"||(result.status==="ready"&&!result.rows.length))return null;
 const ink=dark?"!text-slate-100":"!text-slate-900";
 const muted=dark?"!text-slate-300":"!text-slate-600";
 return <section data-own-municipal-leadership="true" className={"mt-3 rounded-xl border p-3 "+(dark?"border-white/20 bg-white/5":"border-slate-200 bg-slate-50")}>
  <div className={"flex items-center gap-2 text-xs font-semibold "+ink}><BriefcaseBusiness size={15} className="shrink-0"/>Cargos institucionais {result.status==="ready"?"("+result.rows.length+")":""}</div>
  {result.status==="error"?<p role="status" className={"mt-2 text-xs "+muted}>Não foi possível consultar os cargos. A consulta será refeita automaticamente.</p>:<ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">{result.rows.map(row=><li key={row.id} className={"rounded-lg px-2 py-1.5 "+(dark?"bg-white/5":"bg-white")}>
   <div className={"text-xs font-semibold "+ink}>{labels[row.kind]}</div><div className={"break-words text-[11px] leading-4 "+muted}>{row.departmentName}</div>
  </li>)}</ul>}
  <p className={"mt-2 text-[11px] leading-4 "+muted}>O acesso operacional segue as lotações autorizadas.</p>
 </section>;
}
