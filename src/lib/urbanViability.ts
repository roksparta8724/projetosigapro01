import {isValidUrbanCivilDate,validateUrbanRules,URBAN_METRICS,type UrbanRule} from "@/lib/urbanPrecheck";

export const VIABILITY_STATUSES=["readiness","invalid_input","base_pending","parcel_unverified_or_ambiguous","zone_unverified_or_boundary","zone_only","uses_available","use_unavailable","parameters_available"] as const;
export type ViabilityStatus=typeof VIABILITY_STATUSES[number];
export type ViabilityParameter=UrbanRule & {documentTitle:string;page:number;documentSha256:string};
export type UrbanViabilityResult={
 status:ViabilityStatus;municipalityId:string;asOf:string;mapReady:boolean;parcelsReady:boolean;rulesRegistered:boolean;
 legalConformity:"not_evaluated";zoneCode?:string;mapVersion?:string;mapLegalReference?:string;mapSha256?:string;parcelSha256?:string;
 uses?:string[];selectedUse?:string;version?:number;effectiveFrom?:string;parameters?:ViabilityParameter[];
};
export const normalizeViabilityIptu=(value:string)=>value.trim().replace(/[^A-Za-z0-9]/g,"").toUpperCase();
export const validViabilityIptu=(value:string)=>/^[A-Za-z0-9. /-]{4,64}$/.test(value.trim())&&/^[A-Z0-9]{4,40}$/.test(normalizeViabilityIptu(value));
const hash=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
const boundedText=(value:unknown,max=500):value is string=>typeof value==="string"&&value.trim().length>0&&value.length<=max;
export function isViabilityParameters(result:UrbanViabilityResult):result is UrbanViabilityResult & Required<Pick<UrbanViabilityResult,"zoneCode"|"mapVersion"|"mapLegalReference"|"mapSha256"|"parcelSha256"|"selectedUse"|"version"|"effectiveFrom"|"parameters">>{
 return result.status==="parameters_available"&&!!result.parameters?.length;
}
/** Fail closed on missing, malformed, fictional or mismatched results. No inferred zone or compliance. */
export function validateUrbanViability(value:unknown,municipalityId:string,requestedUse?:string):UrbanViabilityResult {
 const r=value as UrbanViabilityResult|null;
 if((value as {status?:unknown}|null)?.status==="access_denied")throw Error("A consulta está disponível apenas no contexto municipal autorizado.");
 if(!r||!VIABILITY_STATUSES.includes(r.status)||r.municipalityId!==municipalityId||r.legalConformity!=="not_evaluated"||
   !isValidUrbanCivilDate(r.asOf)||typeof r.mapReady!=="boolean"||typeof r.parcelsReady!=="boolean"||typeof r.rulesRegistered!=="boolean")
   throw Error("Não foi possível confirmar a resposta da base urbanística municipal.");
 const zoned=["zone_only","uses_available","use_unavailable","parameters_available"].includes(r.status);
 if(zoned&&(!r.mapReady||!r.parcelsReady||!boundedText(r.zoneCode,80)||!boundedText(r.mapVersion,100)||
    !boundedText(r.mapLegalReference,400)||!hash(r.mapSha256)||!hash(r.parcelSha256)||
    !Array.isArray(r.uses)||r.uses.length>200||r.uses.some(use=>!boundedText(use,100)||/^QA[-_ ]/i.test(use))||new Set(r.uses).size!==r.uses.length))
   throw Error("A delimitação da zona não foi confirmada pela base oficial.");
 if(r.status==="parameters_available"){
   if(!boundedText(r.selectedUse,100)||!requestedUse||r.selectedUse.trim().toUpperCase()!==requestedUse.trim().toUpperCase()||
      !r.uses?.includes(r.selectedUse)||!Number.isInteger(r.version)||Number(r.version)<1||!isValidUrbanCivilDate(r.effectiveFrom)||r.effectiveFrom>r.asOf||
      !validateUrbanRules(r.parameters)||r.parameters.some(p=>!boundedText(p.documentTitle,500)||!Number.isInteger(p.page)||p.page<1||!hash(p.documentSha256)||
       /lei\s+fict[ií]cia|simula[cç][aã]o|^QA[-_ ]/i.test(p.reference)||/lei\s+fict[ií]cia|^QA[-_ ]/i.test(p.documentTitle)))
    throw Error("Os parâmetros não possuem evidência jurídica validável.");
 }
 if(r.status!=="parameters_available"&&r.parameters?.length)throw Error("Parâmetros recebidos sem uma consulta válida.");
 return r;
}

export function viabilityParameterLabel(parameter:ViabilityParameter){
 const metric=URBAN_METRICS.find(m=>m.key===parameter.metric);
 return {label:metric?.label??parameter.metric,value:parameter.limit.toLocaleString("pt-BR",{maximumFractionDigits:4})+(metric?.unit?" "+metric.unit:""),direction:metric?.direction==="minimum"?"Mínimo":"Máximo"};
}

export function viabilityStateMessage(status:ViabilityStatus):string {
 switch(status){
  case "base_pending":return "A Prefeitura ainda não disponibilizou o mapa vigente e os lotes georreferenciados verificados. Não é possível determinar a zona por endereço ou IPTU informado isoladamente.";
  case "parcel_unverified_or_ambiguous":return "Não foi possível relacionar esta inscrição a um único lote com geometria oficial verificada. Confira o IPTU ou consulte o Cadastro Imobiliário.";
  case "zone_unverified_or_boundary":return "O lote não está integralmente em uma única zona confirmada. A análise territorial precisa ser feita pela Prefeitura.";
  case "zone_only":return "A zona foi identificada no mapa oficial; ainda não há parâmetros com evidência jurídica vigente para os usos desta zona.";
  case "use_unavailable":return "Esta categoria ainda não possui uma versão completa de parâmetros verificados para a zona. Selecione outra categoria ou consulte Urbanismo.";
  case "invalid_input":return "Informe a inscrição imobiliária completa, incluindo os zeros à esquerda.";
  default:return "";
 }
}

export type ViabilityProtocolHandoff={viabilityIptu:string;municipalityId:string;sessionId:string};
export function readViabilityProtocolHandoff(state:unknown,municipalityId:string|null,sessionId:string):string{
 const s=state as Partial<ViabilityProtocolHandoff>|null;
 return s?.municipalityId===municipalityId&&s?.sessionId===sessionId&&typeof s.viabilityIptu==="string"&&validViabilityIptu(s.viabilityIptu)
   ?s.viabilityIptu.trim():"";
}
