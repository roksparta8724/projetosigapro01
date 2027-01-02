import type {TiCapabilities} from "@/lib/municipalTiSections";
/** The database independently enforces the same tenant and delegated competence. */
export function canViewMunicipalRoutingDiagnostics(role:string,access?:TiCapabilities){
 return role==="prefeitura_admin"||Boolean(access?.support&&access.grants?.some(g=>g.folder==="diagnostico_integracoes"));
}
export type RoutingReadiness={municipalityId:string;checkedAt:string;units:{code:string;registered:boolean;ready:boolean}[]};
export function validRoutingReadiness(value:unknown,municipalityId:string):value is RoutingReadiness{
 if(!value||typeof value!=="object")return false;
 const r=value as Partial<RoutingReadiness>;
 return r.municipalityId===municipalityId&&typeof r.checkedAt==="string"&&Number.isFinite(Date.parse(r.checkedAt))&&Array.isArray(r.units)&&r.units.length===3&&["PROT","FISC","IPTU"].every(code=>r.units!.filter(u=>u&&u.code===code&&typeof u.registered==="boolean"&&typeof u.ready==="boolean"&&(!u.ready||u.registered)).length===1);
}
