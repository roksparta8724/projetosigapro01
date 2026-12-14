// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {licensedRegistryDepartments,registryUsersForDepartment} from "@/lib/municipalRegistryDepartments";
import type {PlanEntitlementState} from "@/lib/planEntitlements";
import type {MunicipalDepartmentRecord} from "@/integrations/backend/platform";
import type {SessionUser} from "@/lib/platform";
import {MunicipalUserDepartmentFolders} from "@/components/platform/MunicipalUserDepartmentFolders";
const unit=(id:string,code:string,name:string,parentDepartmentId:string|null=null,municipalityId="city")=>({id,code,name,parentDepartmentId,municipalityId,isActive:true,sortOrder:1,unitType:"departamento"} as MunicipalDepartmentRecord);
const departments=[unit("adm","ADM","Administração"),unit("prot","PROT","Protocolo","adm"),unit("fisc","FISC","Fiscalização"),unit("visa","VISA","Vigilância Sanitária"),unit("other","ADM","Outra Prefeitura",null,"other")];
const plan={municipalityId:"city",contractActive:true,modules:["Configurações","Protocolo digital"],plan:{modulesIncluded:["Escopo municipal v1","Configurações","Protocolo digital"]},maxDepartments:4} as PlanEntitlementState;
afterEach(cleanup);
describe("V192 — pastas municipais por contrato",()=>{
 it("limita as unidades à prefeitura e aos módulos contratados",()=>{
  expect(licensedRegistryDepartments(departments,plan).map(d=>d.id)).toEqual(["adm","prot"]);
  expect(licensedRegistryDepartments(departments,{...plan,contractActive:false})).toEqual([]);
  expect(licensedRegistryDepartments(departments,{...plan,modules:[...plan.modules,"Fiscalização"]}).map(d=>d.id)).toContain("fisc");
 });
 it("reúne os usuários vinculados sem duplicidade",()=>{
  const users=[{id:"a"},{id:"b"}] as SessionUser[];
  expect(registryUsersForDepartment(users,departments[0],[{profileId:"a",departmentId:"adm"},{profileId:"a",departmentId:"adm"},{profileId:"b",departmentId:"prot"}])).toEqual([users[0]]);
 });
 it("mantém pastas recolhidas e seleciona unidades sem criar cadastros",()=>{
  const onSelect=vi.fn();
  render(<MunicipalUserDepartmentFolders departments={departments.slice(0,2)} links={[]} users={[]} selectedId={null} onSelect={onSelect} loading={false} planName="Basic" limit={4} registeredCount={2} error="" onRetry={vi.fn()}/>);
  expect(screen.queryByText("Protocolo")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/Departamentos/}));
  expect(screen.queryByText("Protocolo")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Expandir Administração"}));
  fireEvent.click(screen.getByRole("button",{name:/Protocolo PROT/}));
  expect(onSelect).toHaveBeenCalledWith("prot");
 });
});
