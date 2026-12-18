import {describe,it,expect} from "vitest";import {readFileSync} from "node:fs";const read=(p:string)=>readFileSync(p,"utf8");describe("V79 ficha cadastral municipal",()=>{it("mantém lista paginada e ficha individual com titularidades, exercício e origem",()=>{const ui=read("src/pages/saas/MunicipalPropertyRegistry.tsx"),detail=read("src/pages/saas/MunicipalPropertyDetail.tsx");expect(ui).toContain("<MunicipalPropertyTable");expect(ui).toContain('params.get("imovel")');expect(ui).toContain("offset+30");for(const field of ["Coproprietário","Compromissário","Valor venal total","Exercício fiscal","Cadastro Imobiliário Brasileiro","Inscrição divergente","property_save"])expect(detail).toContain(field);});it("versiona sem alterar registros originais e impede acesso direto",()=>{const sql=read("neon/migrations/20261204_property_registry_v79.sql");expect(sql).toContain("PRIMARY KEY(municipality_id,property_id,version)");expect(sql).toContain("ENABLE ROW LEVEL SECURITY");expect(sql).toContain("REVOKE ALL ON private.municipal_property_versions_v79");expect(sql).toContain("expectedVersion");expect(sql).toContain("AND duplicates=1");expect(sql).not.toMatch(/UPDATE public\.properties|DELETE FROM public\.properties/i);});});
it("V92 preserva conferência cadastral, reduz instruções e trata valores inválidos",()=>{
 const registry=read("src/pages/saas/MunicipalPropertyRegistry.tsx"),detail=read("src/pages/saas/MunicipalPropertyDetail.tsx"),sources=read("src/pages/saas/MunicipalRegistrySources.tsx"),css=read("src/pages/saas/municipal-registry-sources.css"),fiscal=read("src/pages/saas/IptuDeskPage.tsx");
 expect(registry).toContain("Campos aceitos e orientações de importação");
 expect(registry).toContain("Amostra para conferência");
 expect(registry).toContain("não serão sobrescritas");
 expect(detail).toContain("Number.isFinite(Number(v))&&Number(v)>=0");
 expect(detail).toContain("dateLabel(h.updated_at)");
 expect(sources).toContain("registryDate(data.last_registry_event)");
 expect(css).toContain("@container registry-sources");
 expect(fiscal).not.toContain('title="⛔');
 expect(fiscal).toContain("Nenhuma guia conciliada.");
 expect(fiscal).toContain("Nenhuma movimentação recente.");
});
