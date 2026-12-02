import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
const sql=readFileSync("neon/migrations/20261202_zzzzzzzzzzzzzz_municipal_exit_v41.sql","utf8");
const ui=readFileSync("src/components/platform/MunicipalExitPanel.tsx","utf8");
describe("V41 portabilidade municipal",()=>{
 it("restringe exportação e autorização ao perfil e escopo corretos",()=>{expect(sql).toContain("municipality_id=m AND deleted_at IS NULL");expect(sql).toContain("NOT municipality_admin");expect(sql).toContain("NOT master OR NOT closed");expect(sql).toContain("FROM PUBLIC,anonymous");});
 it("não declara arquivos externos presentes nem elimina dados antes da homologação do pacote",()=>{expect(sql).toContain("'purge_enabled',false");expect(sql).toContain("'external_files_included',false");expect(sql).not.toMatch(/DELETE FROM public\./i);expect(ui).toContain("crypto.subtle.digest");expect(ui).toContain("Nenhum dado foi excluído");});
});
