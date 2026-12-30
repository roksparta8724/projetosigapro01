import {render,screen,waitFor,fireEvent} from "@testing-library/react";
import {describe,it,expect,vi} from "vitest";
import {readFileSync} from "node:fs";
import {MunicipalPropertyRegistry} from "@/pages/saas/MunicipalPropertyRegistry";
import {MunicipalRegistrySources} from "@/pages/saas/MunicipalRegistrySources";
import {tiSettingsAvailable} from "@/lib/municipalTiSections";
const mock=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc:mock.rpc}}));
vi.mock("@/hooks/useMunicipality",()=>({useMunicipality:()=>({name:"Prefeitura QA",municipality:null,branding:null,tenantSettingsCompat:null})}));
describe("Estabilidade das novas páginas municipais V59",()=>{
 it("monta as integrações e a lista IPTU antes da consulta, sem liberar dados sem autorização",async()=>{
  mock.rpc.mockReset();
  mock.rpc.mockImplementation(async(fn:string)=>fn==="municipal_registry_sources_v42"?{data:{municipality_id:"municipio-teste",can_configure:false,sources:[],total:0,duplicate_rows:0,last_registry_event:null},error:null}:{data:{rows:[],total:0},error:null});
  const {container,rerender}=render(<MunicipalPropertyRegistry municipalityId="municipio-teste" editable={false} enabled={false}/>);
  const list=container.querySelector(".registry-list-body");
  expect(list).not.toBeNull();
  expect(container.querySelectorAll(".rs-source,.municipal-import")).toHaveLength(0);
  expect(mock.rpc).not.toHaveBeenCalled();
  rerender(<MunicipalPropertyRegistry municipalityId="municipio-teste" editable={false} enabled/>);
  await waitFor(()=>expect(screen.getByText("Nenhuma inscrição corresponde à pesquisa.")).toBeInTheDocument());
  expect(container.querySelector(".rs-grid")).toBeNull();
  expect(container.querySelector(".registry-list-body")).toBe(list);
  expect(mock.rpc).toHaveBeenCalledTimes(1);
 });
 it("separa a competência técnica e não consulta inscrições na tela de importação",()=>{
  mock.rpc.mockReset();const {container}=render(<MunicipalPropertyRegistry municipalityId="municipio-teste" view="import" editable enabled/>);
  expect(container.querySelector(".municipal-import")).not.toBeNull();expect(container.querySelector(".registry-list-body")).toBeNull();expect(mock.rpc).not.toHaveBeenCalled();
  expect(tiSettingsAvailable({support:true,grants:[{folder:"diagnostico_integracoes",can_edit:false}]}).some(s=>s.section==="ti-cadastro-importacao")).toBe(false);
  expect(tiSettingsAvailable({support:true,grants:[{folder:"integracoes_cadastrais",can_edit:true}]}).filter(s=>s.folder==="integracoes_cadastrais")).toHaveLength(2);
 });
 it("mantém cards das fontes no módulo técnico",()=>{
  mock.rpc.mockReset();const {container}=render(<MunicipalRegistrySources municipalityId="municipio-teste" enabled={false}/>);expect(container.querySelectorAll(".rs-source")).toHaveLength(3);expect(mock.rpc).not.toHaveBeenCalled();
 });
 it("não substitui o cadastro IPTU por uma fila provisória",()=>{
  const page=readFileSync("src/pages/saas/MunicipalServicesPage.tsx","utf8");
  expect(page).toContain('const showRegistry=registryRoute&&(tab==="registro"||tab==="novo-imovel")');
  expect(page).toContain('const opening=useMunicipalWorkspaceOpening');
  expect(page).toContain('&&(tab==="registro"||tab==="novo-imovel")&&registryAuthorized');
  expect(page).toContain('enabled={registryAuthorized}');
  expect(page).toContain('ctx&&!showRegistry');
 });
 it("evita esqueletos duplicados e efeitos pulsantes nas rotas adicionais",()=>{
  const external=readFileSync("src/pages/saas/ExternalPortalPage.tsx","utf8");
  expect(external).not.toContain("animate-pulse");
  expect(external).toContain('loading && allProcesses.length === 0 ? "—"');
  for(const file of ["ZoningPage","ProcessDetailPage"])expect(readFileSync("src/pages/saas/"+file+".tsx","utf8")).not.toContain("animate-pulse");
 });
 it("mantém a geometria dos indicadores de TI durante a consulta",()=>{
  const page=readFileSync("src/pages/saas/MunicipalItPage.tsx","utf8");
  expect(page.match(/className="ti-kpis"/g)).toHaveLength(1);
  expect(page).toContain('value:data?data.team.filter(t=>t.enabled).length:"—"');
 });
});

it("V81 oculta registros imediatamente quando a competência é revogada",async()=>{mock.rpc.mockReset();mock.rpc.mockResolvedValue({data:{rows:[{id:"imovel-teste",iptu_code:"000001",address:"Endereço sintético",duplicate_count:1}],total:1},error:null});const {rerender}=render(<MunicipalPropertyRegistry municipalityId="municipio-teste" enabled/>);await screen.findByText("Endereço sintético");rerender(<MunicipalPropertyRegistry municipalityId="municipio-teste" enabled={false}/>);expect(screen.queryByText("Endereço sintético")).toBeNull();expect(screen.getByText("Validando acesso ao cadastro…")).toBeVisible();});
it("V81 abre ficha individual sem depender de rota na lista isolada",async()=>{mock.rpc.mockReset();const property={id:"imovel-teste",iptu_code:"000001",address:"Endereço sintético",duplicate_count:1};mock.rpc.mockImplementation(async(_fn:string,args:{a:string})=>args.a==="property_detail"?{data:{property,version:0,supplement:null,canEdit:false,history:[]},error:null}:{data:{rows:[property],total:1},error:null});render(<MunicipalPropertyRegistry municipalityId="municipio-teste" enabled/>);fireEvent.click(await screen.findByRole("button",{name:"Ficha"}));await screen.findByRole("button",{name:"Titularidades"});expect(screen.getByRole("button",{name:"Voltar às inscrições"})).toBeVisible();expect(mock.rpc.mock.calls.some(([,args])=>args.a==="property_detail")).toBe(true);});

it("V82 mantém a ficha, a navegação compartilhada e a lista executiva compactas",()=>{const css=readFileSync("src/styles/sigapro-operational-polish-v66.css","utf8");expect(css).toContain('.sig-section-nav[data-shared-nav-contract="v1"]');expect(css).toContain('[data-dashboard-list-density="compact"]');const dashboard=readFileSync("src/pages/saas/DashboardHomePage.tsx","utf8");expect(dashboard).toContain('data-dashboard-list-density="compact"');expect(dashboard).toContain("priorityProcesses.map");const detail=readFileSync("src/pages/saas/MunicipalPropertyDetail.tsx","utf8");expect(detail).toContain("</fieldset></>}</section>");expect(detail).toContain("d.version!==detail.version+1");});
