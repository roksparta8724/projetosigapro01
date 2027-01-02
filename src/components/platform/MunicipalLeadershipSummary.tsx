import {MunicipalDepartmentName} from "@/components/platform/MunicipalDepartmentName";
import {useEffect,useState} from "react";
import {boundedMunicipalMenuRead} from "@/lib/municipalMenuReadTimeout";
import {useMunicipalSessionGeneration} from "@/lib/municipalSessionCache";
import {BriefcaseBusiness,CheckCircle2,ChevronRight} from "lucide-react";
import {useNavigate} from "react-router-dom";
import {flushSync} from "react-dom";
import {toast} from "sonner";
import {DropdownMenuItem} from "@/components/ui/dropdown-menu";
import {usePlatformSession} from "@/hooks/usePlatformSession";
import {usePlatformData} from "@/hooks/usePlatformData";
import {beginMunicipalContextTransition,finishMunicipalContextTransition,isCurrentMunicipalContextTransition,useMunicipalContextTransition} from "@/lib/municipalContextTransition";
import {getSessionLandingPath,roleLabels} from "@/lib/platform";
import {preloadLoginLanding} from "@/lib/loginLandingAccess";
import type {MunicipalStaffAssignment} from "@/lib/municipalStaffAssignments";
import {backendClient as db} from "@/integrations/backend/databaseClient";
import {isNeonBackend} from "@/integrations/backend/config";

const labels={diretoria:"Diretor",secretaria:"Secretário",diretoria_adjunta:"Diretor adjunto",secretaria_adjunta:"Secretário adjunto"} as const;
type Kind=keyof typeof labels;
export type LeadershipRow={id:string;municipalityId:string;profileId:string;departmentId:string;departmentName:string;kind:Kind;isActive:boolean;departmentCode?:string;canManage?:boolean;isCurrent?:boolean;urbanismAuthorized?:boolean};
export function parseOwnLeadership(value:unknown,m:string,p:string):LeadershipRow[]{
 if(!Array.isArray(value))throw Error("Cargos não confirmados.");
 const ids=new Set<string>();
 return value.map(item=>{
  if(!item||typeof item.id!=="string"||ids.has(item.id)||item.municipalityId!==m||item.profileId!==p||typeof item.departmentId!=="string"||typeof item.departmentName!=="string"||!Object.prototype.hasOwnProperty.call(labels,item.kind)||typeof item.isActive!=="boolean")throw Error("Cargo fora do escopo institucional.");
  ids.add(item.id);return {...item,canManage:item.canManage===true,isCurrent:item.isCurrent===true,urbanismAuthorized:item.urbanismAuthorized===true} as LeadershipRow;
 }).filter(item=>item.isActive);
}
type Result={rows:LeadershipRow[];status:"idle"|"loading"|"ready"|"error"};
export function useOwnMunicipalLeadership(m:string,p:string,enabled:boolean,context=""):Result{
 const generation=useMunicipalSessionGeneration();
 const canQuery=Boolean(enabled&&m&&p&&db&&isNeonBackend);
 const scope=JSON.stringify([m,p,canQuery,context,generation]);
 const [state,setState]=useState<(Result&{scope:string})|null>(null);
 useEffect(()=>{
  if(!canQuery||!db)return;
  let alive=true,epoch=0;
  setState({scope,rows:[],status:"loading"});
  const refresh=async()=>{
   const request=++epoch;
   try{
    const {data,error}=await boundedMunicipalMenuRead<{data:unknown;error:unknown}>(db.rpc("list_municipal_department_leadership_v191",{m,p}));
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
 },[m,p,canQuery,scope]);
 return canQuery&&state?.scope===scope?state:{rows:[],status:canQuery?"loading":"idle"};
}
export function MunicipalLeadershipSummary({result,dark}:{result:Result;dark:boolean}){
 const {session}=usePlatformSession();
 const {refreshRemoteStore}=usePlatformData();
 const navigate=useNavigate();
 const transition=useMunicipalContextTransition(session.id);
 const municipalityId=session.municipalityId||session.tenantId||"";
 const canSwitch=(session.role==="prefeitura_supervisor"||["analista","financeiro","fiscal","setor_intersetorial"].includes(session.role))&&session.accountStatus==="active";
 const switchTo=async(row:LeadershipRow)=>{
  if(!db||!isNeonBackend||!canSwitch||!row.canManage||row.isCurrent||!row.isActive||row.profileId!==session.id||row.municipalityId!==municipalityId||transition)return;
  const client=db;
  const assignment:MunicipalStaffAssignment={id:row.id,profileId:row.profileId,municipalityId,departmentId:row.departmentId,departmentName:row.departmentName,departmentCode:row.departmentCode||"",role:"prefeitura_supervisor",isCurrent:false,isActive:true};
  const op=beginMunicipalContextTransition(assignment);
  if(!op)return;
  const destination=getSessionLandingPath({...session,role:"prefeitura_supervisor",department:row.departmentName,title:roleLabels.prefeitura_supervisor});
  const preloaded=preloadLoginLanding(destination).catch(()=>undefined);
  const confirm=async()=>{
   const {data,error}=await client.rpc("list_municipal_department_leadership_v191",{m:municipalityId,p:session.id});
   if(error)throw Error("Contexto de gestão não confirmado.");
   const verified=parseOwnLeadership(data,municipalityId,session.id).find(item=>item.id===row.id&&item.departmentId===row.departmentId&&item.canManage&&item.isCurrent);
   if(!verified)throw Error("Lotação de gestão não confirmada.");
   await preloaded;
  };
  const finish=async()=>{
   await refreshRemoteStore(null,assignment,confirm);
   if(!isCurrentMunicipalContextTransition(op))return;
   flushSync(()=>{navigate(destination,{replace:true,state:{sigaproContextLanding:true}});finishMunicipalContextTransition(op);});
   window.dispatchEvent(new Event("sigapro:registry-department-links-updated"));
  };
  try{
   const {data,error}=await client.rpc("activate_municipal_leadership_context_v200",{designation:row.id});
   if(error||data?.ok!==true||data?.profileId!==session.id||data?.municipalityId!==municipalityId||data?.departmentId!==row.departmentId||data?.role!=="prefeitura_supervisor")throw Error("Troca de gestão não confirmada.");
   await finish();
  }catch{
   if(isCurrentMunicipalContextTransition(op)){
    // A resposta pode falhar depois do commit. Somente reabrir com confirmação canônica.
    try{await finish();}catch{toast.error("Não foi possível confirmar a unidade de gestão. Tente novamente.");}
   }
  }finally{finishMunicipalContextTransition(op);}
 };
 if(result.status==="idle"||result.status==="loading"||(result.status==="ready"&&!result.rows.length))return null;
 const ink=dark?"!text-slate-100":"!text-slate-900";
 const muted=dark?"!text-slate-300":"!text-slate-600";
 return <section data-own-municipal-leadership="true" className={"mt-3 rounded-xl border p-3 "+(dark?"border-white/20 bg-white/5":"border-slate-200 bg-slate-50")}>
  <div className={"flex items-center gap-2 text-xs font-semibold "+ink}><BriefcaseBusiness size={15} className="shrink-0"/>Cargos institucionais {result.status==="ready"?"("+result.rows.length+")":""}</div>
  {result.status==="error"?<p role="status" className={"mt-2 text-xs "+muted}>Não foi possível consultar os cargos. A consulta será refeita automaticamente.</p>:<ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">{result.rows.map(row=><li key={row.id} className={"rounded-lg px-2 py-1.5 "+(dark?"bg-white/5":"bg-white")}>
   {canSwitch&&row.canManage?<DropdownMenuItem disabled={Boolean(transition)||row.isCurrent} onSelect={()=>void switchTo(row)} aria-label={(row.isCurrent?"Gestão ativa em ":"Atuar como "+labels[row.kind]+" em ")+row.departmentName} className={"flex min-w-0 items-center gap-2 rounded-lg px-0 py-1 data-[disabled]:opacity-100 "+ink}>
    <span className="min-w-0 flex-1"><span className={"block text-xs font-semibold "+ink}>{labels[row.kind]}</span><span className={"block break-words text-[11px] leading-4 "+muted}><MunicipalDepartmentName code={row.departmentCode} name={row.departmentName} dark={dark}/></span>{row.urbanismAuthorized?<span className={"block text-[10px] "+muted}>Competência de Urbanismo</span>:null}</span>
    {row.isCurrent?<CheckCircle2 size={16} className="shrink-0 text-emerald-500"/>:<ChevronRight size={16} className="shrink-0"/>}
   </DropdownMenuItem>:<><div className={"text-xs font-semibold "+ink}>{labels[row.kind]}</div><div className={"break-words text-[11px] leading-4 "+muted}><MunicipalDepartmentName code={row.departmentCode} name={row.departmentName} dark={dark}/></div><div className={"text-[10px] font-medium "+muted}>Gestão pendente de autorização</div></>}
  </li>)}</ul>}
  <p className={"mt-2 text-[11px] leading-4 "+muted}>{canSwitch&&result.rows.some(row=>row.canManage)?"Selecione um cargo autorizado para atuar como gestor. A assinatura exige competência formal.":"Cargos indisponíveis exigem revisão do vínculo pelo administrador."}</p>
 </section>;
}
