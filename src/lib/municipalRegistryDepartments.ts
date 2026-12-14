import {planHasModule,type PlanEntitlementState,type PlanModuleName} from "@/lib/planEntitlements";
import type {MunicipalDepartmentRecord} from "@/integrations/backend/platform";
import type {SessionUser} from "@/lib/platform";

const serviceModules:Record<string,readonly PlanModuleName[]>={
 PROT:["Protocolo digital"],URB:["Analise tecnica","Alvarás de obras"],ANU:["Analise tecnica"],
 FISC:["Fiscalização"],FIN:["Financeiro"],TRIB:["Financeiro","Numeração predial"],IPTU:["Numeração predial"],
 CULT:["Alvarás diversos"],"CULT-EVT":["Alvarás diversos"],SAU:["Vigilância Sanitária"],VISA:["Vigilância Sanitária"],HAB:["Habitação e REURB"],
};
export function licensedRegistryDepartments(departments:readonly MunicipalDepartmentRecord[],plan:PlanEntitlementState){
 if(!plan.contractActive||!planHasModule(plan,"Configurações"))return [];
 return departments.filter(d=>d.isActive&&d.municipalityId===plan.municipalityId)
  .filter(d=>{const required=serviceModules[d.code.trim().toUpperCase()];return !required||required.some(module=>planHasModule(plan,module));})
  .sort((a,b)=>a.sortOrder-b.sortOrder||a.name.localeCompare(b.name,"pt-BR"));
}
export type RegistryDepartmentLink={profileId:string;departmentId:string};
export function registryUsersForDepartment(users:readonly SessionUser[],department:MunicipalDepartmentRecord,links:readonly RegistryDepartmentLink[]){
 const ids=new Set(links.filter(l=>l.departmentId===department.id).map(l=>l.profileId));
 return users.filter(user=>ids.has(user.id));
}
