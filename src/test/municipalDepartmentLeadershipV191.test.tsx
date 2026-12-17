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
  fireEvent.click(await screen.findByRole("button",{name:/^Diretorias/}));
  fireEvent.click(await screen.findByRole("button",{name:"Designar Diretor em Urbanismo"}));
  await waitFor(()=>expect(mock.rpc).toHaveBeenCalledWith("set_municipal_department_leadership_v191",{m:"city",p:"staff",d:"dep",k:"diretoria",enabled:true}));
  expect(await screen.findByRole("button",{name:"Retirar Diretor em Urbanismo"})).toHaveAttribute("aria-pressed","true");
  expect(screen.queryByRole("button",{name:"Designar Secretário em Urbanismo"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/^Secretarias e secretários adjuntos/}));
  expect(screen.getByRole("button",{name:"Designar Secretário em Urbanismo"})).toHaveAttribute("aria-pressed","false");
  fireEvent.click(screen.getByRole("button",{name:/^Diretorias/}));
  expect(screen.queryByRole("button",{name:"Retirar Diretor em Urbanismo"})).not.toBeInTheDocument();
 });
 it("V193 oferece titulares e adjuntos nas unidades superiores sem duplicar departamentos",async()=>{
  const units=["Obras e Serviços Públicos","Urbanismo e Obras","Saúde","Educação"].map((name,i)=>({id:"sec"+i,municipalityId:"city",name,code:"SEC"+i,unitType:"secretaria",isActive:true,sortOrder:i,parentDepartmentId:null} as MunicipalDepartmentRecord));
  mock.rpc.mockResolvedValueOnce({data:[],error:null}).mockResolvedValueOnce({data:[{id:"adj",municipalityId:"city",profileId:"staff",departmentId:"sec0",departmentName:units[0].name,kind:"secretaria_adjunta",isActive:true}],error:null});
  render(<MunicipalDepartmentLeadershipEditor municipalityId="city" profileId="staff" departments={units}/>);
  fireEvent.click(screen.getByRole("button",{name:/Diretores e secretários por departamento/}));
  const folder=await screen.findByRole("button",{name:/^Secretarias e secretários adjuntos/});
  expect(folder).toHaveAttribute("aria-expanded","false");
  fireEvent.click(folder);
  for(const unit of units){
   expect(await screen.findByRole("button",{name:"Designar Secretário adjunto em "+unit.name})).toBeInTheDocument();
   expect(screen.getByRole("button",{name:"Designar Secretário em "+unit.name})).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole("button",{name:"Designar Secretário adjunto em "+units[0].name}));
  await waitFor(()=>expect(mock.rpc).toHaveBeenCalledWith("set_municipal_department_leadership_v191",{m:"city",p:"staff",d:"sec0",k:"secretaria_adjunta",enabled:true}));
  expect(await screen.findByRole("button",{name:"Retirar Secretário adjunto em "+units[0].name})).toHaveAttribute("aria-pressed","true");
  expect(screen.queryByText("Unidade superior")).not.toBeInTheDocument();
 });
 it("V194 reflete renomeação, inclusão e desativação mantendo o identificador da unidade",async()=>{
  const unit={id:"sec",municipalityId:"city",name:"Saúde",code:"SAU",unitType:"secretaria",isActive:true,sortOrder:0,parentDepartmentId:null} as MunicipalDepartmentRecord;
  mock.rpc.mockResolvedValue({data:[],error:null});
  const view=render(<MunicipalDepartmentLeadershipEditor municipalityId="city" profileId="staff" departments={[unit]}/>);
  fireEvent.click(screen.getByRole("button",{name:/Diretores e secretários por departamento/}));
  fireEvent.click(await screen.findByRole("button",{name:/^Secretarias e secretários adjuntos/}));
  expect(screen.getByRole("button",{name:"Designar Secretário adjunto em Saúde"})).toBeInTheDocument();
  const renamed={...unit,name:"Saúde Pública"};
  const extra={...unit,id:"edu",name:"Educação",code:"EDU"};
  view.rerender(<MunicipalDepartmentLeadershipEditor municipalityId="city" profileId="staff" departments={[renamed,extra]}/>);
  expect(screen.queryByRole("button",{name:"Designar Secretário adjunto em Saúde"})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Designar Secretário adjunto em Saúde Pública"})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Designar Secretário adjunto em Educação"})).toBeInTheDocument();
  view.rerender(<MunicipalDepartmentLeadershipEditor municipalityId="city" profileId="staff" departments={[{...renamed,isActive:false},extra]}/>);
  expect(screen.queryByRole("button",{name:"Designar Secretário adjunto em Saúde Pública"})).not.toBeInTheDocument();
 });
 it("V195 mantém secretarias acima das diretorias e exibe os cargos diretamente sem linhas de navegação vazias",async()=>{
  const unit=(id:string,name:string,unitType:string,parentDepartmentId:string|null=null)=>({id,municipalityId:"city",name,code:id.toUpperCase(),unitType,isActive:true,sortOrder:0,parentDepartmentId} as MunicipalDepartmentRecord);
  const departments=[unit("sec","Obras e Serviços Públicos","secretaria"),unit("dir","Gestão de Serviços Públicos","diretoria","sec"),unit("fisc","Fiscalização","departamento","dir"),unit("edu","Educação","secretaria")];
  mock.rpc.mockResolvedValue({data:[],error:null});
  render(<MunicipalDepartmentLeadershipEditor municipalityId="city" profileId="staff" departments={departments}/>);
  fireEvent.click(screen.getByRole("button",{name:/Diretores e secretários por departamento/}));
  const secretaries=await screen.findByRole("button",{name:/^Secretarias e secretários adjuntos/});
  const directors=screen.getByRole("button",{name:/^Diretorias/});
  expect(secretaries.compareDocumentPosition(directors)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(secretaries).toHaveAttribute("aria-expanded","false");
  expect(directors).toHaveAttribute("aria-expanded","false");
  fireEvent.click(directors);
  expect(screen.getByRole("button",{name:"Designar Diretor em Gestão de Serviços Públicos"})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Designar Diretor adjunto em Gestão de Serviços Públicos"})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Designar Diretor em Fiscalização"})).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:/Expandir Obras/})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Designar Diretor em Obras e Serviços Públicos"})).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox",{name:"Pesquisar departamento para direção ou secretaria"}),{target:{value:"secretario adjunto educacao"}});
  expect(screen.getByRole("button",{name:"Designar Secretário adjunto em Educação"})).toBeInTheDocument();
  expect(directors).toHaveAttribute("aria-expanded","false");
  fireEvent.click(screen.getByRole("button",{name:"Recolher tudo"}));
  expect(secretaries).toHaveAttribute("aria-expanded","false");
 });
 it("V204 exibe os cargos vinculados no organograma e confirma a gestão sem converter o perfil",async()=>{
  const unit={id:"dep",municipalityId:"city",name:"Urbanismo",code:"URB",unitType:"departamento",isActive:true,sortOrder:0,parentDepartmentId:null} as MunicipalDepartmentRecord;
  const link={id:"link",municipalityId:"city",profileId:"staff",departmentId:"dep",departmentName:"Urbanismo",kind:"diretoria",isActive:true,canConfigureMixed:true,managementAuthorized:false,canManage:false,urbanismEligible:true};
  const onConfigureManager=vi.fn();const onOrganogram=vi.fn();
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(true);
  try{
   mock.rpc.mockResolvedValueOnce({data:[link],error:null}).mockResolvedValueOnce({data:[{...link,managementAuthorized:true,canManage:true}],error:null});
   render(<MunicipalDepartmentLeadershipEditor municipalityId="city" profileId="staff" departments={[unit]} onConfigureManager={onConfigureManager} onOrganogram={onOrganogram}/>);
   fireEvent.click(screen.getByRole("button",{name:/Cargos e funções do organograma/}));
   expect(await screen.findByText("0 autorizado(s) · 1 pendente(s)")).toBeInTheDocument();
   expect(screen.getByRole("button",{name:/^Diretorias/})).toHaveAttribute("aria-expanded","false");
   fireEvent.click(screen.getByRole("button",{name:"Autorizar gestão em Urbanismo · Diretor"}));
   await waitFor(()=>expect(mock.rpc).toHaveBeenCalledWith("set_municipal_leadership_management_v203",{m:"city",p:"staff",designation:"link",enabled:true}));
   expect(await screen.findByText("Todos os cargos vinculados estão disponíveis para gestão.")).toBeInTheDocument();
   expect(screen.queryByRole("button",{name:"Autorizar gestão em Urbanismo · Diretor"})).not.toBeInTheDocument();
   expect(screen.getByRole("checkbox",{name:"Competência de Urbanismo"})).not.toBeChecked();
   expect(onConfigureManager).not.toHaveBeenCalled();
   fireEvent.click(screen.getByRole("button",{name:"Abrir organograma municipal"}));
   expect(onOrganogram).toHaveBeenCalledTimes(1);
  }finally{confirm.mockRestore();}
 });
 it("V205 disponibiliza imediatamente o cargo concedido pelo administrador",async()=>{
  const unit={id:"dep",municipalityId:"city",name:"Urbanismo",code:"URB",unitType:"departamento",isActive:true,sortOrder:0,parentDepartmentId:null} as MunicipalDepartmentRecord;
  const link={id:"link",municipalityId:"city",profileId:"staff",departmentId:"dep",departmentName:"Urbanismo",kind:"diretoria",isActive:true,canConfigureMixed:true,managementAuthorized:true,canManage:true,urbanismEligible:true,urbanismAuthorized:false};
  mock.rpc.mockResolvedValueOnce({data:[],error:null}).mockResolvedValueOnce({data:[link],error:null});
  render(<MunicipalDepartmentLeadershipEditor municipalityId="city" profileId="staff" departments={[unit]} onConfigureManager={vi.fn()}/>);
  fireEvent.click(screen.getByRole("button",{name:/Cargos e funções do organograma/}));
  fireEvent.click(await screen.findByRole("button",{name:/^Diretorias/}));
  fireEvent.click(await screen.findByRole("button",{name:"Designar Diretor em Urbanismo"}));
  expect(await screen.findByText("Todos os cargos vinculados estão disponíveis para gestão.")).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Autorizar gestão em Urbanismo · Diretor"})).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox",{name:"Competência de Urbanismo"})).not.toBeChecked();
  expect(mock.rpc).toHaveBeenCalledTimes(2);
 });
 it("V194 sincroniza apenas lotações correntes e preserva histórico",()=>{
  const sql=readFileSync("neon/migrations/20261214_zzzzz_organogram_live_labels_v194.sql","utf8");
  expect(sql).toContain("p.department_id=NEW.id");
  expect(sql).toContain("tm.tenant_id=NEW.municipality_id");
  expect(sql).toContain("tm.is_active AND tm.deleted_at IS NULL");
  expect(sql).not.toMatch(/UPDATE public\.(processes|municipal_authority_designations|profiles)/i);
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
