import {render,screen,waitFor} from "@testing-library/react";
import {describe,it,expect,vi} from "vitest";
import {readFileSync} from "node:fs";
import {MunicipalPropertyRegistry} from "@/pages/saas/MunicipalPropertyRegistry";
const mock=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc:mock.rpc}}));
describe("Estabilidade das novas páginas municipais V59",()=>{
 it("monta as integrações e a lista IPTU antes da consulta, sem liberar dados sem autorização",async()=>{
  mock.rpc.mockReset();
  mock.rpc.mockImplementation(async(fn:string)=>fn==="municipal_registry_sources_v42"?{data:{municipality_id:"municipio-teste",can_configure:false,sources:[],total:0,duplicate_rows:0,last_registry_event:null},error:null}:{data:{rows:[],total:0},error:null});
  const {container,rerender}=render(<MunicipalPropertyRegistry municipalityId="municipio-teste" editable={false} enabled={false}/>);
  const grid=container.querySelector(".rs-grid"),list=container.querySelector(".registry-list-body");
  expect(grid).not.toBeNull();expect(list).not.toBeNull();
  expect(container.querySelectorAll(".rs-source")).toHaveLength(3);
  expect(mock.rpc).not.toHaveBeenCalled();
  rerender(<MunicipalPropertyRegistry municipalityId="municipio-teste" editable={false} enabled/>);
  await waitFor(()=>expect(screen.getByText("Nenhuma inscrição localizada.")).toBeInTheDocument());
  expect(container.querySelector(".rs-grid")).toBe(grid);
  expect(container.querySelector(".registry-list-body")).toBe(list);
  expect(mock.rpc).toHaveBeenCalledTimes(2);
 });
 it("não substitui o cadastro IPTU por uma fila provisória",()=>{
  const page=readFileSync("src/pages/saas/MunicipalServicesPage.tsx","utf8");
  expect(page).toContain('const showRegistry=registryRoute&&tab==="registro"');
  expect(page).toContain('!showRegistry&&!ctx&&!error');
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
