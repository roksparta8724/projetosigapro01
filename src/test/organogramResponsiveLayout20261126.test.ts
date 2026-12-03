import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const chart=readFileSync("src/components/platform/MunicipalOrganizationChart.tsx","utf8");
describe("Organograma responsivo, nomes sem compressão",()=>{
 it("separa a linha de ações da área de texto institucional",()=>{
  expect(chart).toContain('data-organogram-unit-header="true"');
  expect(chart).toContain('data-organogram-unit-actions="true"');
  expect(chart).toContain('data-organogram-unit-copy="true" className="min-w-0 flex-1"');
  expect(chart).toContain('[overflow-wrap:anywhere]');
  expect(chart).toContain('aria-label={"Editar "+department.name}');
  expect(chart).toContain('aria-label={"Adicionar unidade em "+department.name}');
 });
 it("usa a largura real do painel, sem esticar as colunas nem esconder nomes",()=>{
  expect(chart).toContain('data-organogram-responsive-grid="true" className="min-w-0 divide-y');
  expect(chart).toContain('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1');
  expect(chart).not.toContain('mt-0.5 truncate');
  expect(chart).toContain('filterOrganizationRows(rows,query,effectiveExpanded)');
  expect(chart).toContain('onClick={()=>onAddChild(department.id)}');
 });
});
