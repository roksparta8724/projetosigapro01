import {useQuery} from "@tanstack/react-query";
import {municipalItCommand,municipalTiWorkspace} from "@/integrations/backend/platform";
import {isInternalRole,isMunicipalTiDepartmentLabel,type SessionUser} from "@/lib/platform";
import type {TiCapabilities} from "@/lib/municipalTiSections";
export type TiAdminAccess=TiCapabilities & {grants?:{folder:string;can_edit:boolean}[]};
export function useMunicipalTiAdminAccess(session:SessionUser,enabled=true){
 const m=session.municipalityId??session.tenantId??"";
 const active=isInternalRole(session.role)&&session.role!=="prefeitura_admin"&&isMunicipalTiDepartmentLabel(session.department);
 return useQuery({queryKey:["municipal-ti-admin-access",session.id,m,session.role,session.department],enabled:enabled&&active&&!!m&&session.id!=="unknown",
 queryFn:async():Promise<TiAdminAccess>=>{
  const [caps,workspace]=await Promise.all([municipalItCommand<TiCapabilities>(m,"access"),municipalTiWorkspace<{support:boolean;grants:{folder:string;can_edit:boolean}[]}>(m,"access")]);
  if(!caps.support||!workspace.support)return {};
  return {...caps,grants:workspace.grants};
 },staleTime:0,retry:false,refetchOnWindowFocus:true});
}
export function tiSharedAdminSections(c?:TiAdminAccess){
 return {users:!!(c?.support&&c.requestRead),organization:!!(c?.support&&c.orgRead),editUsers:!!(c?.support&&c.requestEdit&&c.grants?.some(g=>g.folder==="servidores"&&g.can_edit)),editOrganization:!!(c?.support&&c.orgRead&&c.grants?.some(g=>g.folder==="organograma"&&g.can_edit))};
}
export function isOrdinaryMunicipalStaff(role:string){return ["analista","financeiro","fiscal","setor_intersetorial"].includes(role);}
