import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const sql=readFileSync("neon/migrations/20261214_zzzzzzzzzzz_license_institutional_succession_v209.sql","utf8");
const ui=readFileSync("src/pages/saas/MunicipalLicensesPage.tsx","utf8");
describe("V209 — continuidade institucional auditada",()=>{
 it("restringe a execução à administração e ao sucessor formal único",()=>{
  expect(sql).toContain("actor.role<>'prefeitura_admin'");
  expect(sql).toContain("public.has_tenant_access(m)");
  expect(sql).toContain("cardinality(candidates),0)=1");
  expect(sql).toContain("private.license_formal_urbanism_grant_v209(m,successor)");
  expect(sql).toContain("private.license_urbanism_authority_v182(m,successor)");
 });
 it("só reage a desligamento ou alteração formal, nunca à troca de contexto",()=>{
  expect(sql).toContain("OLD.account_status IS DISTINCT FROM NEW.account_status");
  expect(sql).toContain("OLD.urbanism_authorized IS DISTINCT FROM NEW.urbanism_authorized");
  expect(sql).toContain("DEFERRABLE INITIALLY DEFERRED");
  expect(sql).not.toContain("UPDATE OF department_id");
 });
 it("preserva processos decididos, autor, parecer, pagamentos e histórico",()=>{
  expect(sql).toContain("z.author_id IS DISTINCT FROM successor");
  expect(sql).toContain("z.reviewer_id IS DISTINCT FROM successor");
  expect(sql).toContain("z.approved_by IS NULL AND z.issued_at IS NULL");
  expect(sql).toContain("SET authority_id=successor,updated_at=clock_timestamp()");
  expect(sql).toContain("private.license_succession_configuration_audit_v209");
  expect(sql).toContain("sigapro.license_authority_reason");
  expect(sql).not.toContain("SET status=");
  expect(sql).not.toContain("PM-2026-00009");
 });
 it("oferece reconciliação administrativa de pendências anteriores",()=>{
  expect(ui).toContain("Conferir substituições pendentes");
  expect(ui).toContain("reconcileMunicipalLicenseSuccession(m)");
 });
});
