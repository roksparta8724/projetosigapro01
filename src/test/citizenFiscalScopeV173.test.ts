import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
describe("V173 — escopo fiscal e arquivo comercial",()=>{
 const sql=readFileSync("neon/migrations/20261209_zzzzzzzzz_citizen_fiscal_scope_v173.sql","utf8");
 it("exige Fiscalização somente para novas reclamações, sem modificar o fluxo existente",()=>{expect(sql).toContain("module:Escopo municipal v1");expect(sql).toContain("module:Fiscalização");expect(sql).toContain("BEFORE INSERT ON private.citizen_fiscal_cases_v46");expect(sql).not.toMatch(/BEFORE UPDATE ON private\.citizen_fiscal_cases_v46|DELETE FROM|DROP TABLE|TRUNCATE/i);});
 it("impede renomear código histórico para reativar a oferta",()=>{expect(sql).toContain("OLD.code IN ('starter-governo','growth-governo','enterprise-governo')");expect(sql).toContain("NEW.code IS DISTINCT FROM OLD.code");});
});
