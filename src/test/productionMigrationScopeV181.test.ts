import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
describe("V181 — compatibilidade de publicação sem promover infraestrutura QA",()=>{
 it("não instala o conciliador de teste em produção e rejeita infraestrutura parcial",()=>{
  const sql=readFileSync("neon/migrations/20261210_qa_boleto_webhook_settlement_v177.sql","utf8");
  expect(sql).toContain("IF NOT has_worker AND NOT has_receipts AND NOT has_evidence AND NOT has_pix THEN");
  expect(sql.indexOf("RETURN;")).toBeLessThan(sql.indexOf("EXECUTE $qa_ddl$"));
  expect(sql).toContain("IF NOT (has_worker AND has_receipts AND has_evidence AND has_pix)");
  expect(sql).toContain("TO sigapro_qa_webhook_worker");
  expect(sql).not.toMatch(/CREATE\s+ROLE|GRANT[^;]+TO authenticated/i);
 });
 it("reproduz V178 no Neon sem substituir as proteções existentes",()=>{
  const sql=readFileSync("neon/migrations/20261211_payment_resolver_test_status_v178.sql","utf8");
  const work=readFileSync("supabase/migrations/20261211120000_v178_payment_resolver_test_status.sql","utf8");
  expect(work).toContain("'last_test_status',_row.last_test_status");
  expect(sql).toContain("'last_test_status',_row.last_test_status");
  expect(sql).toContain("pg_get_functiondef");
  expect(sql).toContain("EXECUTE changed");
  expect(sql).not.toMatch(/GRANT |REVOKE |CREATE ROLE|UPDATE public\./i);
 });
});
