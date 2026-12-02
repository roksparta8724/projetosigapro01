/** Retry only catalog-cache failures on explicitly read-only municipal RPC actions.
 * Never retry a mutation, permission failure, network failure or ambiguous result. */
export type MunicipalRpcError={code?:string;message?:string};
type Result={data:unknown;error:MunicipalRpcError|null};
const reads:Record<string,readonly string[]>={
 municipal_registry_ingest_v43:["browse"],
 municipal_registry_sources_v42:["status"],
 municipal_exit_v41:["status"],
 municipal_service_v1:["context","list","detail","registry","registry_browse","read"],
 municipal_ti_workspace_v1:["access","grant_list","list","doc_context","doc_processes","doc_professionals","doc_list","recipients","doc_detail"],
 municipal_it_command_v1:["list","detail"],
 municipal_communication_thread_v1:["external_list","list","detail"],
 municipal_communication_attachment_v1:["list","read"],
};
export function isMunicipalSchemaCacheError(error:MunicipalRpcError|null|undefined){
 return !!error&&(error.code==="PGRST202"||/could not find the function[\s\S]*schema cache/i.test(error.message??""));
}
export function municipalRpcMessage(error:MunicipalRpcError|null|undefined,fallback:string){
 return isMunicipalSchemaCacheError(error)?"A conexão com o serviço municipal está sendo atualizada. Tente consultar novamente. Nenhuma gravação foi confirmada.":error?.message||fallback;
}
export async function callMunicipalRpc(fn:string,action:string,invoke:()=>PromiseLike<Result>,wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))):Promise<Result>{
 let result=await invoke();
 if(!reads[fn]?.includes(action))return result;
 for(const delay of [350,900]){
  if(!isMunicipalSchemaCacheError(result.error))break;
  await wait(delay);result=await invoke();
 }
 return result;
}
