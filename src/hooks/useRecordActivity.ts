import { useEffect, useState } from "react";
import { backendClient } from "@/integrations/backend/databaseClient";
import { hasUnreadActivity, validActivityId, validActivityRevision, type ActivityScope } from "@/lib/recordActivity";
const eventName="sigapro:record-activity-read";
const keyOf=(scope:ActivityScope)=>[scope.municipalityId,scope.profileId,scope.kind].join(":");
export async function markRecordActivity(scope:ActivityScope|undefined,id:string,revision:string|undefined):Promise<boolean>{
 if(!scope||!backendClient||!validActivityId(id)||!validActivityRevision(revision))return false;
 try{
  const result=await backendClient.rpc("record_activity_reads_v127",{m:scope.municipalityId,a:"mark",k:scope.kind,payload:{id,revision}});
  if(result.error||result.data?.ok!==true)return false;
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(eventName,{detail:keyOf(scope)}));
  return true;
 }catch{return false;}
}
export function useRecordActivity(scope:ActivityScope|undefined,ids:readonly string[]){
 const key=scope?keyOf(scope):"";
 const municipalityId=scope?.municipalityId,kind=scope?.kind;
 const signature=Array.from(new Set(ids.filter(validActivityId))).sort().join(",");
 const [state,setState]=useState<{key:string;signature:string;reads:Record<string,string>}|null>(null);
 useEffect(()=>{
  if(!key||!municipalityId||!kind||!signature||!backendClient)return;
  let live=true,request=0;
  const refresh=async()=>{const generation=++request;try{
   const values=signature.split(",");const reads:Record<string,string>={};
   for(let i=0;i<values.length;i+=500){
    const result=await backendClient.rpc("record_activity_reads_v127",{m:municipalityId,a:"list",k:kind,payload:{ids:values.slice(i,i+500)}});
    if(result.error||!result.data?.reads||typeof result.data.reads!=="object")return;
    Object.assign(reads,result.data.reads);
   }
   if(live&&generation===request)setState({key,signature,reads});
  }catch{/* Failure must not acknowledge unread records. */}};
  const onRead=(event:Event)=>{if((event as CustomEvent<string>).detail===key)void refresh();};
  const onFocus=()=>{if(!document.hidden)void refresh();};
  void refresh();
  window.addEventListener(eventName,onRead);window.addEventListener("focus",onFocus);
  const timer=window.setInterval(onFocus,15000);
  return()=>{live=false;window.clearInterval(timer);window.removeEventListener(eventName,onRead);window.removeEventListener("focus",onFocus);};
 },[key,signature,municipalityId,kind]);
 const ready=!!key&&state?.key===key&&state.signature===signature;
 return {ready,isUnread:(id:string,revision:string|undefined)=>ready&&hasUnreadActivity(state?.reads??{},id,revision)};
}
