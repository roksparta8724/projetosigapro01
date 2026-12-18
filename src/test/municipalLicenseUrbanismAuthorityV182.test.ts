import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const sql=readFileSync("neon/migrations/20261211_zz_urbanism_license_authority_v182.sql","utf8");
const ui=readFileSync("src/pages/saas/MunicipalLicensesPage.tsx","utf8");
describe("V182 — autoridade competente de Urbanismo",()=>{
 it("reaproveita designações institucionais e exclui administração e TI",()=>{
 expect(sql).toContain("p.role='prefeitura_supervisor'");
 expect(sql).toContain("_municipal_urbanism_authority_title_v1");
 expect(sql).toContain("NOT coalesce(public.is_municipal_ti_department_v1");
 expect(sql).toContain("NEW.approved_by IS DISTINCT FROM NEW.authority_id");
 expect(sql).toContain("NEW.issued_by IS DISTINCT FROM NEW.authority_id");
 });
 it("corrige autoridade sem reescrever parecer ou históricos emitidos",()=>{
 expect(sql).toContain("SET authority_id=target_authority,updated_at=clock_timestamp()");
 expect(sql).toContain("INSERT INTO private.license_authority_audit_v182");
 expect(sql).toContain("OLD.status IN ('deferido','indeferido','emitido')");
 expect(sql).not.toContain("PM-2026-00009");
 });
 it("frontend só oferece decisão e emissão com autorização confirmada",()=>{
 expect(ui).toContain("detail.canDecide&&detail.authorityEligible===true");
 expect(ui).toContain("detail.canIssue&&detail.authorityEligible===true");
 expect(ui).toContain('move("reassign_authority")');
 });
});
