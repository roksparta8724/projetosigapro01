import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import postcss from "postcss";
import {paginateMunicipalItems} from "@/lib/municipalListPagination";
const page=readFileSync("src/pages/saas/ExternalPaymentsPage.tsx","utf8");
const css=readFileSync("src/styles/sigapro-external-payments-v96.css","utf8");
describe("V96 — cadastro compacto de guias",()=>{
 it("limita a renderização mesmo com 100 mil guias",()=>{
  const rows=Array.from({length:100000},(_,i)=>i);
  expect(paginateMunicipalItems(rows,1,25).items).toHaveLength(25);
  expect(paginateMunicipalItems(rows,4000,25).items.at(-1)).toBe(99999);
  expect(paginateMunicipalItems(rows.slice(0,2),4000,25).items).toEqual([0,1]);
  expect(page).toContain("paged.items.map");
  expect(page).not.toContain("filteredGuides.map");
 });
 it("usa tabela sem breakpoint que transforma todas as linhas em cartões",()=>{
  expect(page).toContain('data-payment-registry="compact-v96"');
  expect(page).toContain('<th scope="col">Situação</th>');
  expect(page).not.toContain("2xl:grid-cols");
  expect(page).not.toContain("<SideContent>");
  expect(()=>postcss.parse(css)).not.toThrow();
  expect(css).toContain("overflow-x:auto");
 });
 it("separa resumo e detalhes e resolve guia apenas entre as autorizadas",()=>{
  expect(page).toContain('params.get("guia")');
  expect(page).toContain('guides.find(item=>guideKey(item.process,item.guide)===selectedKey)');
  expect(page).toContain('params.get("visao")==="resumo"');
  expect(page).toContain("getVisibleProcessesByScope(session, effectiveScopeId, allProcesses)");
  expect(page).toContain("getExternallyVisibleProcessPaymentGuides");
 });
 it("mantém a abertura direta, emissão explícita, conciliação e QR de teste",()=>{
  for(const token of ["openExternalGuide(process,guide)","data-prod-issue-boleto","data-prod-reconcile-guide","data-qa-issue-pix","data-qa-pix-preview","onConfirm={issueRealBoleto}",'data-contrast-surface="light"'])expect(page).toContain(token);
  expect(page).toContain("financialSnapshot.bankVerifiedCount");
  expect(page).toContain("setInterval(refresh, 15000)");
 });
});

it("V96 aplica a mesma densidade e paginação aos rascunhos e pré-protocolos",()=>{const draft=readFileSync("src/pages/saas/ExternalDraftsPage.tsx","utf8");expect(draft).toContain('data-draft-registry="compact-v96"');expect(draft).toContain("paged.items.map");expect(draft).toContain("/externo/pagamentos?preprotocolo=");expect(draft).toContain("Editar rascunho");expect(draft).toContain("Ver guia e pagar");expect(draft).not.toContain("<article");});
