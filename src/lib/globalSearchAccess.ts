import {can,canTrackProcess,isExternalProfessionalRole,matchesOperationalScope,type SessionUser,type ProcessRecord,type OwnerProjectLink} from "@/lib/platform";
const active=(s:SessionUser)=>s.accountStatus==="active"&&!s.deletedAt;
const master=(s:SessionUser)=>s.role==="master_admin"||s.role==="master_ops";
const owner=(s:SessionUser)=>s.role==="property_owner"||s.role==="proprietario_consulta";
const scopeFor=(s:SessionUser,scope:string|null)=>master(s)?scope:s.municipalityId??s.tenantId??null;
// Search is read-only: cross-department consultation stays available to internal
// staff; external parties need their own verified process relationship.
export function searchProcessVisible(s:SessionUser,scope:string|null,p:ProcessRecord,links:readonly OwnerProjectLink[]){
 const resolved=scopeFor(s,scope);if(!active(s)||!matchesOperationalScope(resolved,p))return false;
 if(owner(s))return p.ownerProfileId===s.id||links.some(l=>l.ownerUserId===s.id&&l.projectId===p.id);
 return canTrackProcess(s,p,resolved);
}
export function searchDirectoryVisible(s:SessionUser,scope:string|null,u:SessionUser){
 if(!active(s)||owner(s)||isExternalProfessionalRole(s.role)||!can(s,"manage_tenant_users")||u.deletedAt)return false;
 return master(s)||matchesOperationalScope(scopeFor(s,scope),u);
}
export function searchInstitutionVisible(s:SessionUser,scope:string|null,institutionId:string){
 if(!active(s)||owner(s)||isExternalProfessionalRole(s.role))return false;
 return master(s)||scopeFor(s,scope)===institutionId;
}
