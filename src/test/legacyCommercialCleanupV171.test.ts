import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
describe("V171 — limpeza comercial sem perda de histórico",()=>{
 it("mantém um único gerador PDF canônico",()=>{const page=readFileSync("src/pages/saas/MasterPlansPage.tsx","utf8");expect(page).toContain('import { buildCommercialPdfBlob } from "@/lib/commercialPdf"');expect(page).not.toContain("const buildCommercialPdfBlob =");expect(page).not.toContain("sigapro.govtech");});
 it("atualiza somente a redação padrão antiga",()=>{const sql=readFileSync("neon/migrations/20261209_zzzzzzz_commercial_copy_refresh_v171.sql","utf8");expect(sql.match(/UPDATE public\.plans SET/g)).toHaveLength(4);expect(sql.match(/IS NOT DISTINCT FROM/g)).toHaveLength(20);expect(sql).not.toMatch(/DELETE FROM|DROP TABLE|TRUNCATE|\bprice\s*=|\bmax_departments\s*=/i);});
});
