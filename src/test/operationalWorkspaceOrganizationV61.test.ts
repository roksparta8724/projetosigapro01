import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {masterWorkspaceSearch} from "@/lib/masterWorkspaceScope";
const read=(name:string)=>readFileSync("src/pages/saas/"+name+".tsx","utf8");
describe("Organização operacional SIGAPRO V61",()=>{
 it("separa emissão, conferência, riscos e histórico fiscal",()=>{
  const page=read("IptuDeskPage");
  for(const section of ["emissao","conferencia","alertas","historico"])expect(page).toContain('value:"'+section+'"');
  expect(page).toContain('section==="emissao"&&emissionRows.length > 0');
  expect(page).toContain('section==="conferencia"&&reviewRows.slice(start,start+15)');
  expect(page).toContain('section==="alertas"&&<div');
  expect(page).toContain('section==="historico"&&<div');
  expect(page).toContain("emissionRows.slice(start,start+15)");
  expect(page).toContain("if(issueLock.current)return");
 });
 it("mantém capacidade contratada em uma seção independente e preserva escopo",()=>{
  const page=read("MasterAdminPage");
  expect(page).toContain('workspaceView === "capacidade" ? (');
  expect(page).toContain("paginateMunicipalItems(capacityFilteredRows, contractCapacityPage, 6)");
  expect(page).not.toContain('workspaceView === "visao-geral" || workspaceView === "carteira" ? (');
  expect(masterWorkspaceSearch("?secao=carteira&municipio=m1","capacidade","m1","editar")).toBe("?secao=capacidade&municipio=m1");
 });
});
