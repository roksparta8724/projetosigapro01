import {backendClient} from "@/integrations/backend/databaseClient";
import type {GazetteObservation} from "@/lib/officialLegalImport";
async function headers(){
 const result=await backendClient?.auth?.getSession?.();
 const session=result?.data?.session;
 const token=session?.access_token||session?.accessToken||session?.token;
 if(!token)throw Error("Entre novamente no SIGAPRO.");
 return {Authorization:"Bearer "+token,"Content-Type":"application/json"};
}
export type OfficialImportResult={status:"imported"|"existing";id:string;revision:number;archived?:boolean;readyForAi:false};
export async function importOfficialLaw(sourceId:string):Promise<OfficialImportResult>{
 const r=await fetch("/api/r2?action=official-law-import",{method:"POST",headers:await headers(),body:JSON.stringify({sourceId}),cache:"no-store",signal:AbortSignal.timeout(65000)});
 const x=await r.json().catch(()=>null);
 if(!r.ok||!x||!["imported","existing"].includes(x.status)||x.readyForAi!==false||!x.id||!Number.isInteger(x.revision))throw Error(x?.error||"A importação não foi confirmada. Consulte o acervo e tente novamente.");
 return x;
}
export async function getGazetteObservation(live=false):Promise<{observation:GazetteObservation|null;error?:string;mode?:string}>{
 const r=await fetch("/api/r2?action=legal-gazette"+(live?"&live=1":""),{method:"GET",headers:await headers(),cache:"no-store",signal:AbortSignal.timeout(22000)});
 const x=await r.json().catch(()=>null);
 if(!r.ok)return {observation:x?.observation||null,error:x?.error||"Não foi possível consultar o Diário Oficial."};
 return {observation:x?.observation||null,mode:x?.mode};
}

export async function getCamaraLegalIndex(year:number,offset:number):Promise<import("@/lib/camaraLegalDiscovery").CamaraLawPage>{
 const r=await fetch("/api/r2?action=camara-legal-index&year="+encodeURIComponent(year)+"&offset="+encodeURIComponent(offset),{method:"GET",headers:await headers(),cache:"no-store",signal:AbortSignal.timeout(18000)});
 const x=await r.json().catch(()=>null);
 if(!r.ok||!x||x.year!==year||x.offset!==offset||!Array.isArray(x.laws)||typeof x.fetchedAt!=="string")throw Error(x?.error||"Não foi possível consultar o acervo da Câmara.");
 return x;
}
