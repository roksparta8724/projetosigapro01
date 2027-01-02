import {useScopedSilentResource} from "@/hooks/useScopedSilentResource";
import {backendClient} from "@/integrations/backend/databaseClient";
import {callMunicipalRpc,municipalRpcMessage} from "@/lib/municipalRpcRecovery";
import type {SessionUser} from "@/lib/platform";

/** Financial reporting is granted by the live municipal authority, not by a role
 * label, cached session, plan, or client-selected municipality. Deny while
 * pending, on a failed confirmation, and immediately on a context change. */
export function useMunicipalFinancialDisclosure(session:SessionUser){
 const municipality=session.municipalityId??session.tenantId??"";
 const candidate=["prefeitura_supervisor","financeiro","analista","setor_intersetorial"].includes(session.role);
 const key=candidate&&municipality&&session.id&&session.id!=="unknown"
  ?JSON.stringify(["municipal-financial-disclosure-v279",municipality,session.id,session.role,session.department]):null;
 const resource=useScopedSilentResource(key,async()=>{
  if(!backendClient)throw Error("Consulta de autorização indisponível.");
  const result=await callMunicipalRpc("municipal_financial_dashboard_access_v279","context",
   ()=>backendClient.rpc("municipal_financial_dashboard_access_v279",{_municipality_id:municipality}));
  if(result.error)throw Error(municipalRpcMessage(result.error,"Autorização financeira não confirmada."));
  if(typeof result.data!=="boolean")throw Error("Autorização financeira não confirmada.");
  return result.data;
 },15000,0);
 return {allowed:resource.confirmed&&!resource.error&&resource.data===true,loading:resource.loading,error:resource.error};
}
