import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
const sql=readFileSync("neon/migrations/20261214_zzzzzzzz_leadership_context_exact_v202.sql","utf8");
describe("V202 — contexto efetivo e autoridade exata",()=>{
 it("requer papel e departamento coincidentes para marcar lotação operacional como ativa",()=>{
  expect(sql).toContain("v_target_role text");
  expect(sql).toContain("a.department_id=v_current_department AND a.role_code=v_target_role");
  expect(sql).toContain("a.profile_id=v_target AND a.municipality_id=v_municipality AND a.is_active");
 });
 it("não herda competência histórica de outra designação ao alternar gestão",()=>{
  expect(sql).toContain("c.designation_id=a.id AND c.department_id=d.id");
  expect(sql).toContain("a.is_active AND a.urbanism_authorized AND d.is_active");
  expect(sql).toContain("p.department_id=d.id");
  expect(sql).toContain("private.is_urbanism_leadership_unit_v200(_municipality_id,d.id)");
  const guard=sql.indexOf("IF EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=_profile_id AND c.municipality_id=_municipality_id) THEN RETURN NULL; END IF;");
  expect(guard).toBeGreaterThan(0);
  expect(guard).toBeLessThan(sql.indexOf("IF EXISTS(SELECT 1 FROM public.municipal_authority_designations a"));
  expect(sql).not.toMatch(/GRANT\s+EXECUTE/i);
 });
});
