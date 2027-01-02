import {backendClient} from "@/integrations/backend/databaseClient";
import {validateTerritorialView} from "@/lib/urbanTerritorialView";
export async function readTerritorialView(municipalityId:string){
 const {data,error}=await backendClient.rpc("urban_territorial_view_v267",{_municipality_id:municipalityId});
 if(error)throw Error("Não foi possível carregar a camada digital. Consulte novamente.");
 return validateTerritorialView(data,municipalityId);
}
