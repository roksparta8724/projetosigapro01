import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
const sql=readFileSync("neon/migrations/20261202_zzzzzzzzzzzzzz_municipal_exit_v41.sql","utf8");
const ui=readFileSync("src/components/platform/MunicipalExitPanel.tsx","utf8");
describe("V41 portabilidade municipal",()=>{
 it("restringe exportação e autorização ao perfil e escopo corretos",()=>{expect(sql).toContain("municipality_id=m AND deleted_at IS NULL");expect(sql).toContain("NOT municipality_admin");expect(sql).toContain("NOT master OR NOT closed");expect(sql).toContain("FROM PUBLIC,anonymous");});
 it("não declara arquivos externos presentes nem elimina dados antes da homologação do pacote",()=>{expect(sql).toContain("'purge_enabled',false");expect(sql).toContain("'external_files_included',false");expect(sql).not.toMatch(/DELETE FROM public\./i);expect(ui).toContain("crypto.subtle.digest");expect(ui).toContain("Nenhum dado foi excluído");});
});

describe("V41 apresentação e recuperação",()=>{
 it("preserva contraste independente do tema",()=>{const css=readFileSync("src/components/platform/municipal-exit-panel.css","utf8");expect(css).toContain('[data-layout-mode="inverse-main"]');expect(css).toContain("--exit-ink:#edf5fb");expect(css).toContain("focus-visible");expect(ui).toContain("sig-exit-error");});
 it("repete apenas leitura de situação, não mutações",()=>{const recovery=readFileSync("src/lib/municipalRpcRecovery.ts","utf8");expect(recovery).toContain('municipal_exit_v41:["status"]');expect(ui).toContain('isMunicipalSchemaCacheError(result.error)');expect(ui).toContain("Nenhuma operação foi confirmada");});
});
