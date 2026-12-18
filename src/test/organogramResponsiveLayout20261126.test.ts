import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {buildOrganizationRows,filterOrganizationRows} from "@/lib/municipalOrganizationTree";
const chart=readFileSync("src/components/platform/MunicipalOrganizationChart.tsx","utf8");
const css=readFileSync("src/components/platform/municipal-organization-hierarchy.css","utf8");
describe("Organograma responsivo, nomes sem compressão",()=>{
 it("separa ações e nome em colunas e linhas adaptáveis",()=>{
  expect(chart).toContain('data-organogram-unit-header="true"');
  expect(chart).toContain('data-organogram-unit-actions="true"');
  expect(chart).toContain('data-organogram-unit-copy="true"');
  expect(css).toContain("grid-template-columns:36px minmax(0,1fr)");
  expect(css).toContain("[data-organogram-unit-actions]{grid-column:2;justify-self:end");
  expect(css).toContain("white-space:normal;overflow-wrap:anywhere");
  expect(chart).toContain('aria-label={"Editar "+department.name}');
  expect(chart).toContain('aria-label={"Adicionar unidade em "+department.name}');
 });
 it("expande a hierarquia e conserva nomes completos inclusive na busca",()=>{
  const name="Departamento de Infraestrutura, Drenagem e Manutenção Viária de Campo Limpo Paulista";
  const rows=buildOrganizationRows([{id:"a",name:"Secretaria de Obras"},{id:"b",name,parentDepartmentId:"a"}]);
  expect(filterOrganizationRows(rows,"",new Set()).map(r=>r.unit.id)).toEqual(["a"]);
  expect(filterOrganizationRows(rows,"",new Set(["a"])).map(r=>r.unit.id)).toEqual(["a","b"]);
  expect(filterOrganizationRows(rows,"manutencao",new Set()).map(r=>r.unit.name)).toEqual(["Secretaria de Obras",name]);
  expect(chart).toContain('className="min-w-0 divide-y divide-border');
  expect(chart).toContain('[overflow-wrap:anywhere]');
  expect(chart).toContain('aria-expanded={open}');
  expect(chart).not.toContain('mt-0.5 truncate');
 });
});
