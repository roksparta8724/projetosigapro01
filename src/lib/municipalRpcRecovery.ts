/** Retry only catalog-cache failures on explicitly read-only municipal RPC actions.
 * Only communication detail and attachment reads may additionally retry explicit transport failures.
 * Never retry a mutation, permission failure or ambiguous result. */
export type MunicipalRpcError={code?:string;message?:string};
type Result={data:unknown;error:MunicipalRpcError|null};
const reads:Record<string,readonly string[]>={
 municipal_registry_ingest_v43:["browse","property_detail"],
 municipal_registry_sources_v42:["status"],
 municipal_exit_v41:["status"],
 municipal_service_v1:["context","list","detail","registry","registry_browse","read"],
 municipal_license_v97:["context","list","detail","read"],
 municipal_reurb_v157:["context","list","detail","read"],
 municipal_license_workspace_v137:["workspace_bootstrap"],
 list_license_succession_queue_v210:["list"],
 municipal_ti_workspace_v1:["access","grant_list","list","doc_context","doc_processes","doc_professionals","doc_list","recipients","doc_detail"],
 municipal_it_command_v1:["list","detail"],
 municipal_communication_thread_v1:["external_list","list","detail"],
 municipal_communication_attachment_v1:["list","read"],
 citizen_fiscal_channel_v46:["context","list","summary","detail","receipt","attachment_list","attachment_read"],
};
export function isMunicipalSchemaCacheError(error:MunicipalRpcError|null|undefined){
 return !!error&&(error.code==="PGRST202"||/could not find the function[\s\S]*schema cache/i.test(error.message??""));
}
function isCommunicationTransportError(error:MunicipalRpcError|null|undefined){
 return !!error&&!error.code&&/failed to fetch|networkerror when attempting to fetch resource|load failed|fetch failed/i.test(error.message??"");
}
function communicationReadRetry(fn:string,action:string){
 return (fn==="citizen_fiscal_channel_v46"&&["context","list","summary","detail","receipt","attachment_list","attachment_read"].includes(action))||(fn==="municipal_communication_thread_v1"&&action==="detail")||(fn==="municipal_communication_attachment_v1"&&(action==="list"||action==="read"))||(fn==="municipal_ti_workspace_v1"&&action==="doc_detail");
}
export function municipalAccessError(error:MunicipalRpcError|null|undefined){
 const message=error?.message?.trim()??"";
 if(error?.code==="PGRST301"||error?.code==="PGRST303"||/jwt (?:has )?expired|expired jwt|invalid jwt|sessão expirada/i.test(message))
  return "Sua sessão expirou ou não pôde ser confirmada. Entre novamente.";
 if(/permission denied|insufficient privilege|row.level security|not authorized|access denied/i.test(message))
  return "Acesso não confirmado. Confira a unidade ativa e entre novamente se a sessão expirou.";
 if(error?.code==="42501"&&!message)return "Acesso não autorizado para a unidade ativa.";
 return "";
}
export function municipalRpcMessage(error:MunicipalRpcError|null|undefined,fallback:string){
 const access=municipalAccessError(error);
 if(access)return access;
 if(isCommunicationTransportError(error))return "Não foi possível conectar ao serviço municipal. Tente consultar novamente.";
 return isMunicipalSchemaCacheError(error)?"A conexão com o serviço municipal está sendo atualizada. Tente consultar novamente. Nenhuma gravação foi confirmada.":error?.message||fallback;
}
export async function callMunicipalRpc(fn:string,action:string,invoke:()=>PromiseLike<Result>,wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))):Promise<Result>{
 const transportRetry=communicationReadRetry(fn,action);
 const request=async():Promise<Result>=>{
  try{return await invoke();}
  catch(error){
   if(transportRetry&&error instanceof Error&&isCommunicationTransportError({message:error.message}))return {data:null,error:{message:error.message}};
   throw error;
  }
 };
 let result=await request();
 if(!reads[fn]?.includes(action))return result;
 for(const delay of [350,900]){
  if(result.data!=null||!(isMunicipalSchemaCacheError(result.error)||(transportRetry&&isCommunicationTransportError(result.error))))break;
  await wait(delay);result=await request();
 }
 return result;
}

/** A schema-cache miss on the new read-only endpoint must not block licensing.
 * Both legacy reads independently enforce the original tenant and role checks.
 * No fallback on permission, transport, malformed success or mutation errors. */
export async function readLicenseWorkspace(
 combined:()=>PromiseLike<Result>,
 legacyContext:()=>PromiseLike<Result>,
 legacyList:()=>PromiseLike<Result>,
):Promise<Result>{
 const result=await combined();
 if(result.data!=null||!isMunicipalSchemaCacheError(result.error))return result;
 const context=await legacyContext();
 if(context.error||context.data==null)return context;
 const value=context.data as {mode?:unknown};
 if(value.mode==="consulta")return {data:{context:context.data,list:null},error:null};
 if(!["admin","externo","protocolo","fiscal","finance"].includes(String(value.mode)))return {data:null,error:{message:"Acesso ao licenciamento não confirmado."}};
 const list=await legacyList();
 if(list.error||list.data==null)return list;
 return {data:{context:context.data,list:list.data},error:null};
}

/** A confirmed queue may remain visible only for explicit transport/cache failures.
 * Access denial, unknown errors and malformed responses always discard it.
 * A retained snapshot is read-only until the next successful request. */
export function canRetainMunicipalQueue(error:unknown){
 if(!(error instanceof Error))return false;
 return isCommunicationTransportError({message:error.message})||
 error.message==="Não foi possível conectar ao serviço municipal. Tente consultar novamente."||
 error.message==="A conexão com o serviço municipal está sendo atualizada. Tente consultar novamente. Nenhuma gravação foi confirmada.";
}
