import type {ReactNode} from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {MemoryRouter,useNavigate} from "react-router-dom";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {MunicipalLicensesPage,preloadMunicipalLicenseWorkspace} from "@/pages/saas/MunicipalLicensesPage";
import {licenseCatalogTemplates} from "@/lib/municipalLicenses";

const mock=vi.hoisted(()=>({
 session:{id:"professional",municipalityId:"city",tenantId:"city",role:"profissional_externo",department:"",name:"Profissional de teste"},
 rpc:vi.fn(),
 successionQueue:vi.fn(),
}));
vi.mock("@/components/platform/PortalFrame",()=>({PortalFrame:({children}:{children:ReactNode})=><>{children}</>}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:mock.session})}));
vi.mock("@/hooks/usePlanEntitlements",()=>({usePlanEntitlements:()=>({canUseModule:()=>true,isResolving:false,isDenialConfirmed:false})}));
vi.mock("@/integrations/backend/platform",()=>({
 municipalLicense:(...args:unknown[])=>mock.rpc(...args),
 listLicenseSuccessionQueue:(...args:unknown[])=>mock.successionQueue(...args),
 transferMunicipalServicePdf:vi.fn(),confirmMunicipalLicensePublication:vi.fn(),municipalLicenseSandboxBank:vi.fn(),
}));
const catalog=licenseCatalogTemplates.map(x=>({...x,active:true,requiredKinds:["identificacao"],taxRequired:false}));
const makeDetail=(id:string,title:string)=>({
 request:{id,kind:"evento",status:"rascunho",title,applicant:"Profissional de teste",address:"Rua de teste",activity:"Descrição original",updated_at:"2026-12-07",required_kinds:["identificacao"],policy_source:"Referência de teste",tax_required:false,options_v99:{workflow:"simplified"}},
 attachments:[],events:[],canEdit:true,canMessage:false,canAddDocuments:true,canTriage:false,canReview:false,canDecide:false,canIssue:false,
});
function Harness(){const navigate=useNavigate();return <><button onClick={()=>navigate("/externo/alvaras?secao=detalhe&id=second")}>Abrir segundo teste</button><MunicipalLicensesPage/></>}
beforeEach(()=>{
 vi.spyOn(window,"scrollTo").mockImplementation(()=>{});
 mock.session.name="Profissional de teste";
 mock.rpc.mockReset();
 mock.successionQueue.mockReset().mockResolvedValue({authorized:false,rows:[],total:0});
 mock.rpc.mockImplementation(async(_m:string,a:string,p:{id?:string})=>{
  if(a==="context")return {mode:"externo",workflow:"simplified",catalog,departments:[],authorities:[]};
  if(a==="detail")return makeDetail(p.id!,p.id==="second"?"Segundo expediente":"Primeiro expediente");
  throw Error("RPC inesperada: "+a);
 });
});
afterEach(()=>{vi.restoreAllMocks();});
describe("V126 — continuidade real de formulário e isolamento de expediente",()=>{
 it("V134: resolver competência de consulta não reposiciona a página nem exibe fila provisória",async()=>{
  let resolve:(value:unknown)=>void=()=>{};const pending=new Promise(r=>{resolve=r;});mock.rpc.mockImplementation(()=>pending);
  render(<MemoryRouter initialEntries={["/prefeitura/alvaras"]}><Harness/></MemoryRouter>);
  const nav=screen.getByRole("navigation",{name:"Seções de alvarás"});
  const panel=document.querySelector(".sig-v135-primary-panel");expect(panel).not.toBeNull();
  expect(nav).toHaveAttribute("aria-busy","true");expect(screen.queryByRole("button",{name:"Fila de licenciamento"})).not.toBeInTheDocument();
  await act(async()=>resolve({context:{mode:"consulta",workflow:"simplified",catalog,departments:[],authorities:[]},list:null}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Catálogo de serviços"})).toBeEnabled());
  expect(document.querySelector(".sig-v135-primary-panel")).toBe(panel);
  expect(screen.getByRole("navigation",{name:"Seções de alvarás"})).toBe(nav);expect(window.scrollTo).not.toHaveBeenCalled();
  expect(mock.rpc.mock.calls.filter(x=>x[1]==="workspace_bootstrap")).toHaveLength(1);expect(mock.rpc.mock.calls.filter(x=>x[1]==="list")).toHaveLength(0);
 });
 it("V135: abre a fila em uma única confirmação sem pintar lista vazia intermediária",async()=>{
  let resolveList:(value:unknown)=>void=()=>{};const pending=new Promise(r=>{resolveList=r;});
  mock.rpc.mockImplementation(async(_m:string,a:string)=>{if(a==="workspace_bootstrap")return pending;throw Error("RPC inesperada");});
  render(<MemoryRouter initialEntries={["/prefeitura/alvaras"]}><Harness/></MemoryRouter>);
  const panel=document.querySelector(".sig-v135-primary-panel");
  await waitFor(()=>expect(mock.rpc.mock.calls.filter(x=>x[1]==="workspace_bootstrap")).toHaveLength(1));
  expect(screen.queryByText("Nenhuma solicitação encontrada para os filtros atuais.")).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Fila de licenciamento"})).not.toBeInTheDocument();
  await act(async()=>resolveList({context:{mode:"protocolo",workflow:"simplified",catalog,departments:[],authorities:[]},list:{rows:[],hasMore:false}}));
  await screen.findByText("Nenhuma solicitação encontrada para os filtros atuais.");
  expect(document.querySelector(".sig-v135-primary-panel")).toBe(panel);
  expect(mock.rpc.mock.calls.filter(x=>x[1]==="workspace_bootstrap")).toHaveLength(1);expect(mock.rpc.mock.calls.filter(x=>x[1]==="list"||x[1]==="context")).toHaveLength(0);
  expect(window.scrollTo).not.toHaveBeenCalled();
 });
 it("mantém a mesma caixa de texto e seu valor quando o nome do perfil é atualizado",async()=>{
  const view=()=> <MemoryRouter initialEntries={["/externo/alvaras?secao=novo&tipo=evento"]}><Harness/></MemoryRouter>;
  const {rerender}=render(view());
  const input=await screen.findByLabelText("Nome do evento ou atividade");
  input.focus();fireEvent.change(input,{target:{value:"Solicitação digitada pelo profissional"}});
  mock.session.name="Nome atualizado pelo servidor";
  rerender(view());
  expect(screen.getByLabelText("Nome do evento ou atividade")).toBe(input);
  expect(input).toHaveValue("Solicitação digitada pelo profissional");
  expect(input).toHaveFocus();
  expect(mock.rpc.mock.calls.filter(x=>x[1]==="context")).toHaveLength(1);
 });
 it("não apresenta dados ou campos do primeiro expediente enquanto o segundo é consultado",async()=>{
  let resolveSecond:(v:ReturnType<typeof makeDetail>)=>void=()=>{};
  const pending=new Promise<ReturnType<typeof makeDetail>>(resolve=>{resolveSecond=resolve;});
  mock.rpc.mockImplementation(async(_m:string,a:string,p:{id?:string})=>{
   if(a==="context")return {mode:"externo",workflow:"simplified",catalog,departments:[],authorities:[]};
   if(a==="detail")return p.id==="second"?pending:makeDetail("first","Primeiro expediente");
   throw Error("RPC inesperada: "+a);
  });
  render(<MemoryRouter initialEntries={["/externo/alvaras?secao=detalhe&id=first"]}><Harness/></MemoryRouter>);
  await screen.findByRole("heading",{name:"Primeiro expediente"});
  fireEvent.click(screen.getByRole("button",{name:"Editar dados"}));
  fireEvent.change(screen.getByLabelText("Nome do evento ou atividade"),{target:{value:"Edição do primeiro"}});
  fireEvent.click(screen.getByRole("button",{name:"Abrir segundo teste"}));
  expect(screen.queryByDisplayValue("Edição do primeiro")).not.toBeInTheDocument();
  expect(screen.queryByRole("heading",{name:"Primeiro expediente"})).not.toBeInTheDocument();
  await act(async()=>resolveSecond(makeDetail("second","Segundo expediente")));
  await screen.findByRole("heading",{name:"Segundo expediente"});
  await waitFor(()=>expect(mock.rpc.mock.calls.filter(x=>x[1]==="detail")).toHaveLength(2));
  expect(screen.queryByDisplayValue("Edição do primeiro")).not.toBeInTheDocument();
 });
});

it("troca filtros sem remontar tabela, painel ou navegação, nem consultar de novo ao selecionar o filtro ativo",async()=>{
 let resolveList:(value:unknown)=>void=()=>{};
 mock.rpc.mockImplementation(async(_m:string,a:string)=>{
  if(a==="workspace_bootstrap")return {context:{mode:"protocolo",workflow:"simplified",catalog,departments:[],authorities:[]},list:{rows:[],hasMore:false}};
  if(a==="list")return new Promise(r=>{resolveList=r;});
  throw Error("RPC inesperada "+a);
 });
 render(<MemoryRouter initialEntries={["/prefeitura/alvaras"]}><Harness/></MemoryRouter>);
 const empty=await screen.findByText("Nenhuma solicitação encontrada para os filtros atuais.");
 const stateRow=empty.closest("tr"),table=screen.getByRole("table",{name:"Fila de licenciamento"}),panel=document.querySelector(".sig-v135-primary-panel");
 fireEvent.click(screen.getByRole("button",{name:/^Triagem$/}));
 await waitFor(()=>expect(mock.rpc.mock.calls.filter(x=>x[1]==="list")).toHaveLength(1));
 expect(table).toBe(screen.getByRole("table",{name:"Fila de licenciamento"}));
 expect(document.querySelector(".sig-v135-primary-panel")).toBe(panel);
 expect(document.querySelector('[data-sigapro-queue-state="loading"]')).toBe(stateRow);
 await act(async()=>resolveList({rows:[],hasMore:false}));
 expect((await screen.findByText("Nenhuma solicitação encontrada para os filtros atuais.")).closest("tr")).toBe(stateRow);
 fireEvent.click(screen.getByRole("button",{name:/^Triagem$/}));
 expect(mock.rpc.mock.calls.filter(x=>x[1]==="list")).toHaveLength(1);
 expect(window.scrollTo).not.toHaveBeenCalled();
});

 it("V210: mostra o impedimento na fila institucional sem habilitar decisão do autor",async()=>{
 mock.rpc.mockResolvedValue({context:{mode:"consulta",workflow:"simplified",catalog,departments:[],authorities:[]},list:null});
 mock.successionQueue.mockResolvedValue({authorized:true,total:1,rows:[{id:"preserved",protocol_number:"PM-TESTE-001",status:"retorno",reason:"Aguarda autoridade distinta e competente.",reason_code:"participant_conflict",updated_at:"2026-12-14T12:00:00Z"}]});
 render(<MemoryRouter initialEntries={["/prefeitura/alvaras"]}><Harness/></MemoryRouter>);
 await screen.findByText("Fila institucional de Urbanismo");
 expect(screen.getByText("PM-TESTE-001")).toBeInTheDocument();
 expect(screen.getByText(/Aguarda autoridade distinta e competente/)).toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"Abrir expediente"})).not.toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"Deferir"})).not.toBeInTheDocument();
 });

 it("V238: reaproveita a consulta em andamento ao abrir a mesma fila",async()=>{
  let finish!:(value:unknown)=>void;
  mock.rpc.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const warm=preloadMunicipalLicenseWorkspace("city","city:professional:profissional_externo:");
  const page=render(<MemoryRouter initialEntries={["/prefeitura/alvaras"]}><Harness/></MemoryRouter>);
  await act(async()=>{
   finish({context:{mode:"protocolo",workflow:"simplified",catalog,departments:[],authorities:[]},list:{rows:[],hasMore:false}});
   await warm;
  });
  await screen.findByText("Nenhuma solicitação encontrada para os filtros atuais.");
  expect(mock.rpc.mock.calls.filter(x=>x[1]==="workspace_bootstrap")).toHaveLength(1);
  page.unmount();
 });

it("V242 uma resposta tardia não substitui o carregamento de outra sessão",async()=>{
 const {clearMunicipalSessionCaches}=await import("@/lib/municipalSessionCache");
 const scope="city:session-242:profissional_externo:";
 let late!:(value:unknown)=>void;
 const response={context:{mode:"consulta",catalog},list:null};
 mock.rpc.mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;})).mockResolvedValueOnce(response);
 const first=preloadMunicipalLicenseWorkspace("city",scope);
 clearMunicipalSessionCaches();
 const next=await preloadMunicipalLicenseWorkspace("city",scope);
 late(response);
 await expect(first).rejects.toThrow("Sessão alterada");
 expect(await preloadMunicipalLicenseWorkspace("city",scope)).toBe(next);
 expect(mock.rpc).toHaveBeenCalledTimes(2);
});
