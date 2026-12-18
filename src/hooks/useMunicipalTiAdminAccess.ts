import {createContext,useContext,useEffect,useState} from "react";
import {municipalItCommand,municipalTiWorkspace} from "@/integrations/backend/platform";
import {isInternalRole,isMunicipalTiDepartmentLabel,type SessionUser} from "@/lib/platform";
import type {TiCapabilities} from "@/lib/municipalTiSections";
export type TiAdminAccess=TiCapabilities & {grants?:{folder:string;can_edit:boolean}[]};
export const MunicipalTiAdminAccessContext=createContext<TiAdminAccess|undefined>(undefined);
export const useConfirmedMunicipalTiAdminAccess=()=>useContext(MunicipalTiAdminAccessContext);
export type TiAccessResult={data?:TiAdminAccess;isPending:boolean;error:boolean};
export const MunicipalTiSessionAccessContext=createContext<TiAccessResult|null>(null);
export const useMunicipalTiSessionAccess=()=>useContext(MunicipalTiSessionAccessContext);
export function useMunicipalTiAdminAccess(session:SessionUser,enabled=true){
 const m=session.municipalityId??session.tenantId??"";
 const active=enabled&&isInternalRole(session.role)&&session.role!=="prefeitura_admin"&&isMunicipalTiDepartmentLabel(session.department)&&!!m&&session.id!=="unknown";
 const key=[session.id,m,session.role,session.department].join(":");
 const [state,setState]=useState<{key:string;data?:TiAdminAccess;ready:boolean;error?:boolean}>({key:"",ready:false});
 useEffect(()=>{
  if(!active)return;
  let live=true;
  setState(previous=>previous.key===key&&previous.ready?previous:{key,ready:false});
  let inFlight=false;
  const refresh=()=>{if(!live||inFlight)return;inFlight=true;
  void Promise.all([municipalItCommand<TiCapabilities>(m,"access"),municipalTiWorkspace<{support:boolean;grants:{folder:string;can_edit:boolean}[]}>(m,"access")]).then(([caps,workspace])=>{
   if(live)setState({key,ready:true,data:caps.support&&workspace.support?{...caps,grants:workspace.grants}:{}});
  }).catch(()=>{if(live)setState({key,ready:true,error:true});}).finally(()=>{inFlight=false;});};
  refresh();
  window.addEventListener("focus",refresh);
  const interval=window.setInterval(refresh,60000);
  return()=>{live=false;window.removeEventListener("focus",refresh);window.clearInterval(interval);};
 },[active,key,m]);
 return {data:active&&state.key===key&&state.ready?state.data:undefined,isPending:active&&(state.key!==key||!state.ready),error:active&&state.key===key&&state.error===true};
}
export function tiSharedAdminSections(c?:TiAdminAccess){
 return {users:!!(c?.support&&c.requestRead),organization:!!(c?.support&&c.orgRead),editUsers:!!(c?.support&&c.requestEdit&&c.grants?.some(g=>g.folder==="servidores"&&g.can_edit)),editOrganization:!!(c?.support&&c.orgRead&&c.grants?.some(g=>g.folder==="organograma"&&g.can_edit))};
}
export function isOrdinaryMunicipalStaff(role:string){return ["analista","financeiro","fiscal","setor_intersetorial"].includes(role);}
