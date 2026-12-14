// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {readFileSync} from "node:fs";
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
 it("V196 mantém contraste explícito nos estados selecionados e nos dois temas",()=>{
  const css=readFileSync("src/index.css","utf8");
  const section=css.slice(css.indexOf("/* V196 — municipal department folder contrast."));
  expect(section).toContain('[data-user-department-folders="true"]');
  expect(section).toContain('button[data-folder-control][aria-pressed="true"]');
  expect(section).toContain('-webkit-text-fill-color:var(--folder-selected-ink)!important');
  expect(section).toContain('input::placeholder');
  expect(section).toContain(':focus-visible');
  const luminance=(hex:string)=>{
   const rgb=hex.slice(1).match(/../g)!.map(value=>parseInt(value,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
   return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;
  };
  const palettes=[...section.matchAll(/--folder-surface:#[0-9a-f]{6};[\s\S]*?--folder-focus:#[0-9a-f]{6};/g)].map(match=>Object.fromEntries([...match[0].matchAll(/--folder-([a-z-]+):(#[0-9a-f]{6});/g)].map(entry=>[entry[1],entry[2]])));
  expect(palettes).toHaveLength(2);
  for(const palette of palettes){
   for(const [foreground,background] of [["ink","surface"],["secondary","surface"],["secondary","hover"],["ink","soft"],["selected-ink","selected"],["selected-ink","selected-hover"]]){
    const a=luminance(palette[foreground]),b=luminance(palette[background]);
    expect((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)).toBeGreaterThanOrEqual(4.5);
   }
  }
 });
 it("V196 expõe seleção sem depender apenas da cor e mantém contadores identificados",()=>{
  const props={departments:departments.slice(0,2),links:[],users:[],onSelect:vi.fn(),loading:false,limit:4,registeredCount:2,error:"",onRetry:vi.fn()};
  const view=render(<MunicipalUserDepartmentFolders {...props} selectedId={null}/>);
  expect(screen.getByRole("button",{name:"Todos os usuários"})).toHaveAttribute("aria-pressed","true");
  fireEvent.click(screen.getByRole("button",{name:/Departamentos/}));
  const folder=screen.getByRole("button",{name:/Administração ADM/});
  expect(folder).toHaveAttribute("data-folder-control","unit");
  expect(folder.querySelector("[data-folder-count]")).not.toBeNull();
  view.rerender(<MunicipalUserDepartmentFolders {...props} selectedId="adm"/>);
  expect(folder).toHaveAttribute("aria-pressed","true");
  expect(screen.getByRole("button",{name:"Todos os usuários"})).toHaveAttribute("aria-pressed","false");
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
