// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import type {MunicipalDepartmentRecord} from "@/integrations/backend/platform";
const mock=vi.hoisted(()=>({list:vi.fn(),save:vi.fn(),preferences:vi.fn()}));
vi.mock("@/integrations/backend/platform",()=>({listRemoteMunicipalAuthorityDesignations:mock.list,setRemoteMunicipalAuthorityDesignation:mock.save,setRemoteMunicipalAuthorityPreferences:mock.preferences}));
vi.mock("@/hooks/useMunicipalAuthority",()=>({MUNICIPAL_AUTHORITY_UPDATED:"test-authority-update"}));
import {MunicipalAuthorityDesignationsEditor} from "@/components/platform/MunicipalAuthorityDesignationsEditor";
const units=[
 {id:"sec",municipalityId:"city",name:"Secretaria de Obras",code:"SEC-OBR",unitType:"secretaria",parentDepartmentId:null,isActive:true,sortOrder:1},
 {id:"dir",municipalityId:"city",name:"Diretoria de Urbanismo",code:"DIR-URB",unitType:"diretoria",parentDepartmentId:"sec",isActive:true,sortOrder:2},
 {id:"dep",municipalityId:"city",name:"Fiscalização",code:"FISC",unitType:"departamento",parentDepartmentId:"dir",isActive:true,sortOrder:3},
 {id:"foreign",municipalityId:"other",name:"Unidade externa",code:"EXT",unitType:"diretoria",parentDepartmentId:null,isActive:true,sortOrder:4},
] as MunicipalDepartmentRecord[];
afterEach(()=>{cleanup();vi.clearAllMocks();});
describe("V189 — organograma de autoridades no cadastro",()=>{
 it("inicia recolhido, abre cada nível, pesquisa cargos e usa somente vínculos explícitos",async()=>{
  mock.list.mockResolvedValue([]);
  mock.save.mockResolvedValue([{id:"a",profileId:"staff",municipalityId:"city",departmentId:"dir",departmentName:"Diretoria de Urbanismo",departmentCode:"DIR-URB",kind:"diretoria",isActive:true,isPrimary:false,urbanismAuthorized:false}]);
  const select=vi.fn();
  render(<MunicipalAuthorityDesignationsEditor municipalityId="city" profileId="staff" departments={units} onOrganogram={vi.fn()} supervisor currentDepartment="Urbanismo" onSelectDepartment={select}/>);
  const panel=screen.getByRole("button",{name:/Autoridade institucional — designações complementares/});
  expect(panel).toHaveAttribute("aria-expanded","false");
  expect(screen.queryByRole("button",{name:"Designar Secretaria de Obras"})).not.toBeInTheDocument();
  fireEvent.click(panel);
  await screen.findByRole("button",{name:"Designar Secretaria de Obras"});
  expect(screen.queryByRole("button",{name:"Designar Diretoria de Urbanismo"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Expandir Secretaria de Obras"}));
  expect(screen.getByText("Diretor · Urbanismo")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Designar Diretoria de Urbanismo"}));
  await waitFor(()=>expect(mock.save).toHaveBeenCalledWith("city","staff","dir",true));
  await screen.findByRole("button",{name:"Retirar Diretoria de Urbanismo"});
  expect(mock.preferences).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Expandir Diretoria de Urbanismo"}));
  fireEvent.click(screen.getByRole("button",{name:"Definir lotação"}));
  expect(select).toHaveBeenCalledWith(units[2]);
  fireEvent.click(screen.getByRole("button",{name:"Recolher tudo"}));
  expect(screen.queryByText("Fiscalização")).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox",{name:"Buscar unidade institucional"}),{target:{value:"fiscalizacao"}});
  expect(screen.getByText("Fiscalização")).toBeInTheDocument();
  expect(screen.getByText("Diretor · Urbanismo")).toBeInTheDocument();
  expect(screen.queryByText(/Unidade externa/)).not.toBeInTheDocument();
 });
});
