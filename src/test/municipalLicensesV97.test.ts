import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {licenseCatalogTemplates,licenseDocumentLabels,missingLicenseDocuments,licenseDate} from "@/lib/municipalLicenses";
const read=(p:string)=>readFileSync(p,"utf8");
const base=read("neon/migrations/20261204_zz_municipal_licenses_v97.sql");
const sql=read("neon/migrations/20261204_zzz_municipal_licenses_v97_routing.sql");
const ui=read("src/pages/saas/MunicipalLicensesPage.tsx");
describe("V97 licenciamento municipal",()=>{
 it("oferece 22 modalidades únicas, checklists conhecidos e catálogo referencial",()=>{
 expect(licenseCatalogTemplates).toHaveLength(22);
 expect(new Set(licenseCatalogTemplates.map(c=>c.id)).size).toBe(22);
 for(const c of licenseCatalogTemplates){expect(c.documents.every(k=>Boolean(licenseDocumentLabels[k]))).toBe(true);expect(c.suggested.every(k=>c.documents.includes(k))).toBe(true);expect(c.suggested).toContain("identificacao");}
 expect(base).toContain("active boolean NOT NULL DEFAULT false");
 expect(sql).toContain("Selecione a unidade técnica e a autoridade legalmente designada.");
 });
 it("protege tenant, autor, unidade, aprovação e arquivo final",()=>{
 expect(base).toContain("ENABLE ROW LEVEL SECURITY");
 expect(base).toContain("FROM PUBLIC,authenticated,anonymous");
 expect(sql).toContain("p.municipality_id IS DISTINCT FROM m");
 expect(sql).toContain("mode='externo' AND r.author_id=p.id");
 expect(sql).toContain("d.review_department_id=p.department_id");
 expect(sql).toContain("d.authority_id=p.id");
 expect(sql).toContain("d.reviewer_id IS DISTINCT FROM p.id");
 expect(sql).toContain("licenca_assinada");
 expect(sql).toContain("d.status='emitido'");
 });
 it("usa protocolo compartilhado, idempotência, documentos e paginação no servidor",()=>{
 expect(sql).toContain("public.next_tenant_protocol_number");
 expect(sql).toContain("client_key=key_id");
 expect(sql).toContain("Checklist documental incompleto.");
 expect(sql).toContain("LIMIT lim+1 OFFSET off");
 expect(missingLicenseDocuments(["identificacao","layout"],[{document_kind:"identificacao"}])).toEqual(["layout"]);
 expect(licenseDate("2026-12-04")).toBe("04/12/2026");
 });
 it("não fabrica pagamento ou assinatura e separa as telas",()=>{
 expect(sql).toContain("comprovação da taxa ou fundamento da dispensa");
 expect(ui).toContain("não substitui a assinatura criptográfica do PDF");
 expect(ui).toContain("Catálogo de serviços");
 expect(ui).toContain("Fila de licenciamento");
 expect(ui).toContain("Configuração municipal");
 expect(ui).toContain("transferMunicipalServicePdf");
 expect(read("server/api/r2-service-pdf.ts")).toContain('license?"municipal_license_v97":"municipal_service_v1"');
 expect(read("src/App.tsx")).toContain('path="/externo/alvaras"');
 });
});
