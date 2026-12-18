import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
describe("V174 — abertura fiscal coerente com a licença",()=>{
 it("altera somente a resposta de prontidão da função existente",()=>{
  const migration=readFileSync("neon/migrations/20261209_zzzzzzzzzz_fiscal_readiness_v174.sql","utf8");
  expect(migration).toContain("IF external AND units=1 THEN");
  expect(migration).toContain("module:Fiscalização");
  expect(migration).toContain("'ready',false");
  expect(migration).toContain("EXECUTE replace(definition,old_context,new_context)");
  expect(migration).toContain("revisão manual necessária");
 });
 it("não descarta a chave de criação antes de confirmar protocolo e identidade retornados",()=>{
  const page=readFileSync("src/pages/saas/CitizenFiscalChannelPage.tsx","utf8");
  const create=page.slice(page.indexOf("const create="),page.indexOf("const move="));
  expect(create).toContain("Registro ainda não confirmado");
  expect(create.indexOf("Date.parse(r.created_at)")).toBeLessThan(create.indexOf("requestKey.current=null"));
  expect(page).toContain("context.reason||");
 });
});
