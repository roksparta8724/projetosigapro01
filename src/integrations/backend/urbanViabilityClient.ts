import {backendClient} from "@/integrations/backend/databaseClient";
import {validateUrbanViability,type UrbanViabilityResult} from "@/lib/urbanViability";

export async function readUrbanViability(municipalityId:string,iptu?:string,use?:string):Promise<UrbanViabilityResult>{
 if(!backendClient)throw Error("A base municipal está indisponível. Tente novamente mais tarde.");
 const {data,error}=await backendClient.rpc("urban_viability_v266",{_municipality_id:municipalityId,_iptu:iptu??null,_use:use??null});
 if(error)throw Error("Não foi possível consultar a base municipal. Nenhum parâmetro foi presumido; tente novamente.");
 return validateUrbanViability(data,municipalityId,use);
}
