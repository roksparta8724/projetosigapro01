// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {readFileSync} from "node:fs";
import type {MunicipalDepartmentRecord} from "@/integrations/backend/platform";
const mock=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc:mock.rpc}}));
vi.mock("@/integrations/backend/config",()=>({isNeonBackend:true}));
import {MunicipalDepartmentLeadershipEditor} from "@/components/platform/MunicipalDepartmentLeadershipEditor";
afterEach(()=>{cleanup();vi.clearAllMocks();});
describe("V191 — direção e secretaria por departamento",()=>{
 it("registra designação individual sem alterar lotação ou assinatura",async()=>{
  const unit={id:"dep",municipalityId:"city",name:"Urbanismo",code:"URB",unitType:"departamento",isActive:true,sortOrder:0,parentDepartmentId:null} as MunicipalDepartmentRecord;
  mock.rpc.mockResolvedValueOnce({data:[],error:null}).mockResolvedValueOnce({data:[{id:"link",municipalityId:"city",profileId:"staff",departmentId:"dep",departmentName:"Urbanismo",kind:"diretoria",isActive:true}],error:null});
  render(<MunicipalDepartmentLeadershipEditor municipalityId="city" profileId="staff" departments={[unit]}/>);
  expect(mock.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:/Diretores e secretários por departamento/}));
  fireEvent.click(await screen.findByRole("button",{name:"Designar Diretor em Urbanismo"}));
  await waitFor(()=>expect(mock.rpc).toHaveBeenCalledWith("set_municipal_department_leadership_v191",{m:"city",p:"staff",d:"dep",k:"diretoria",enabled:true}));
  expect(await screen.findByRole("button",{name:"Retirar Diretor em Urbanismo"})).toHaveAttribute("aria-pressed","true");
  expect(screen.getByRole("button",{name:"Designar Secretário em Urbanismo"})).toHaveAttribute("aria-pressed","false");
 });
 it("mantém isolamento, auditoria e não concede poderes operacionais",()=>{
  const sql=readFileSync("neon/migrations/20261214_zz_department_leadership_v191.sql","utf8");
  expect(sql).toContain("actor.role<>'prefeitura_admin'");
  expect(sql).toContain("actor.id=p");
  expect(sql).toContain("public.has_tenant_access(m)");
  expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
  expect(sql).toContain("municipal_department_leadership_audit_v191");
  expect(sql).not.toMatch(/UPDATE public\.(profiles|tenant_memberships|municipal_authority_designations)/i);
 });
});
