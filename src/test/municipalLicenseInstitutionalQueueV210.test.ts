import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const sql=readFileSync("neon/migrations/20261214_zzzzzzzzzzzz_license_succession_queue_v210.sql","utf8");
const ui=readFileSync("src/pages/saas/MunicipalLicensesPage.tsx","utf8");
describe("V210 — fila institucional de sucessão",()=>{
 it("avalia candidatos por expediente e não altera autoria nem parecer",()=>{
  expect(sql).toContain("c IS DISTINCT FROM r.author_id AND c IS DISTINCT FROM r.reviewer_id");
  expect(sql).toContain("cardinality(available),0)=1");
  expect(sql).toContain("private.license_urbanism_authority_v182(m,available[1])");
  expect(sql).toContain("SET authority_id=case_successor,updated_at=clock_timestamp()");
  expect(sql).not.toContain("SET author_id=");
  expect(sql).not.toContain("SET status=");
 });
 it("registra exceções uma vez por alteração de motivo e conserva histórico",()=>{
  expect(sql).toContain("participant_conflict");
  expect(sql).toContain("authority_succession_pending");
  expect(sql).toContain("ON CONFLICT(municipality_id,request_id)");
  expect(sql).toContain("IF changed>0");
  expect(sql).toContain("SET resolved_at=clock_timestamp()");
 });
 it("reavalia o processo quando o sucessor autorizado ativa seu contexto",()=>{
  expect(sql).toContain("NEW.id=public.current_profile_id()");
  expect(sql).toContain("private.license_formal_urbanism_grant_v209(NEW.municipality_id,NEW.id)");
  expect(sql).toContain("resume_license_succession_context_v210");
  expect(sql).toContain("REVOKE ALL ON FUNCTION private.reconcile_license_succession_v210");
 });
 it("mostra fila isolada por município sem conceder decisão administrativa",()=>{
  expect(sql).toContain("public.has_tenant_access(m)");
  expect(sql).toContain("q.municipality_id=m AND q.resolved_at IS NULL");
  expect(sql).toContain("r.id,r.protocol_number,r.status,q.reason");
  expect(ui).toContain("Fila institucional de Urbanismo");
  expect(ui).toContain('ctx.mode==="admin"||row.canOpen===true');
 });
});
