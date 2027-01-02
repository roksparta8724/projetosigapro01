// @vitest-environment jsdom
import {act,render,screen,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {beforeEach,describe,expect,it,vi} from "vitest";
import type {ReactNode} from "react";
import {clearMunicipalSessionCaches} from "@/lib/municipalSessionCache";
import {preloadScopedMunicipalResource,readPrefetchedMunicipalResource,invalidatePrefetchedMunicipalResource} from "@/hooks/useScopedSilentResource";
const mock=vi.hoisted(()=>({service:vi.fn(),reurb:vi.fn()}));
vi.mock("@/integrations/backend/platform",()=>({municipalService:mock.service,municipalReurb:mock.reurb,transferMunicipalServicePdf:vi.fn()}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:{id:"qa",name:"QA",municipalityId:"m",role:"protocolo",department:"Protocolo"}})}));
vi.mock("@/hooks/usePlanEntitlements",()=>({usePlanEntitlements:()=>({canUseModule:()=>true,isResolving:false,isDenialConfirmed:true})}));
vi.mock("@/components/platform/PortalFrame",()=>({PortalFrame:({children}:{children:ReactNode})=><main>{children}</main>}));
vi.mock("@/components/platform/PageShell",()=>({PageShell:({children}:{children:ReactNode})=><>{children}</>}));
vi.mock("@/components/platform/InternalTabs",()=>({InternalTabs:()=>null}));
import {MunicipalServicesPage,preloadMunicipalServiceWorkspace} from "@/pages/saas/MunicipalServicesPage";
import {MunicipalReurbPage,preloadMunicipalReurbWorkspace} from "@/pages/saas/MunicipalReurbPage";
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return{promise,resolve};}
const scope="m:qa:protocolo:Protocolo";
const ctx={mode:"protocolo",protocoloReady:true};
const reurbCtx={mode:"protocolo",configured:false,unitRegistered:false,parents:[],authorities:[],policy:null};
const servicePath="/prefeitura/servicos";
const reurbPath="/prefeitura/habitacao";
beforeEach(()=>{clearMunicipalSessionCaches();mock.service.mockReset();mock.reurb.mockReset();});
describe("V284 — primeira abertura integral, sem resultados provisórios",()=>{
 it("Numeração consulta permissões e fila em paralelo, mas exibe tudo junto",async()=>{
  const a=deferred<unknown>(),b=deferred<unknown>();
  mock.service.mockImplementation((_m,action)=>action==="context"?a.promise:b.promise);
  render(<MemoryRouter initialEntries={[servicePath]}><MunicipalServicesPage/></MemoryRouter>);
  await waitFor(()=>expect(mock.service.mock.calls.map(c=>c[1])).toEqual(["context","list"]));
  await act(async()=>a.resolve(ctx));
  expect(screen.queryByText("Fila de atendimento")).not.toBeInTheDocument();
  expect(screen.queryByText("Nenhuma solicitação localizada.")).not.toBeInTheDocument();
  await act(async()=>b.resolve({rows:[]}));
  expect(await screen.findByText("Fila de atendimento")).toBeVisible();
  expect(screen.getByText("Nenhuma solicitação localizada.")).toBeVisible();
  expect(screen.getByRole("button",{name:"Novo atendimento de balcão"})).toBeEnabled();
  expect(mock.service.mock.calls.filter(c=>c[1]==="list")).toHaveLength(1);
 });
 it("Habitação não mostra a configuração nem o vazio antes de ambas as consultas",async()=>{
  const a=deferred<unknown>(),b=deferred<unknown>();
  mock.reurb.mockImplementation((_m,action)=>action==="context"?a.promise:b.promise);
  render(<MemoryRouter initialEntries={[reurbPath]}><MunicipalReurbPage/></MemoryRouter>);
  await waitFor(()=>expect(mock.reurb.mock.calls.map(c=>c[1])).toEqual(["context","list"]));
  await act(async()=>b.resolve({rows:[]}));
  expect(screen.queryByText("Expedientes fundiários")).not.toBeInTheDocument();
  expect(screen.queryByText("Nenhum expediente encontrado.")).not.toBeInTheDocument();
  await act(async()=>a.resolve(reurbCtx));
  expect(await screen.findByText("Expedientes fundiários")).toBeVisible();
  expect(screen.getByText("Configuração municipal pendente")).toBeVisible();
  expect(screen.getByText("Nenhum expediente encontrado.")).toBeVisible();
 });
 it("pré-carrega Numeração e REURB e apresenta as filas confirmadas imediatamente",async()=>{
  mock.service.mockImplementation(async(_m,a)=>a==="context"?ctx:{rows:[]});
  mock.reurb.mockImplementation(async(_m,a)=>a==="context"?reurbCtx:{rows:[]});
  await preloadMunicipalServiceWorkspace("m",scope,servicePath);
  await preloadMunicipalReurbWorkspace("m",scope);
  const view=render(<MemoryRouter initialEntries={[servicePath]}><MunicipalServicesPage/></MemoryRouter>);
  expect(screen.getByText("Nenhuma solicitação localizada.")).toBeVisible();
  view.unmount();
  render(<MemoryRouter initialEntries={[reurbPath]}><MunicipalReurbPage/></MemoryRouter>);
  expect(screen.getByText("Nenhum expediente encontrado.")).toBeVisible();
 });
 it("isola as consultas entre unidades, invalida pendências e descarta a sessão anterior",async()=>{
  const a=deferred<string>();const first=preloadScopedMunicipalResource("m:qa:protocolo",()=>a.promise);
  await Promise.resolve();
  expect(readPrefetchedMunicipalResource("m:qa:fiscal")).toBeUndefined();
  invalidatePrefetchedMunicipalResource("m:qa:protocolo");
  await preloadScopedMunicipalResource("m:qa:protocolo",async()=>"nova");
  a.resolve("antiga");await first;
  expect(readPrefetchedMunicipalResource("m:qa:protocolo")).toBe("nova");
  const b=deferred<string>();const stale=preloadScopedMunicipalResource("m:qa:fiscal",()=>b.promise);
  const rejected=expect(stale).rejects.toThrow("Sessão alterada");
  await Promise.resolve();clearMunicipalSessionCaches();b.resolve("outro usuário");
  await rejected;expect(readPrefetchedMunicipalResource("m:qa:fiscal")).toBeUndefined();
 });
});
