import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import {licenseCatalogTemplates,licenseDocumentLabels,licenseTechnicalDocumentLabels,missingLicenseDocuments,licenseDate} from "@/lib/municipalLicenses";
import {additionalTechnicalLabels,technicalAttachmentLabels} from "@/lib/technicalAttachmentCatalog";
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
 expect(ui).toContain("Não equivale a assinatura criptográfica ICP-Brasil incorporada ao arquivo");
 expect(ui).toContain("Assinar eletronicamente no SIGAPRO");
 expect(ui).toContain("Anexar PDF assinado externamente");
 expect(ui).toContain("Catálogo de serviços");
 expect(ui).toContain("Fila de licenciamento");
 expect(ui).toContain("Configuração municipal");
 expect(ui).toContain("transferMunicipalServicePdf");
 expect(read("server/api/r2-service-pdf.ts")).toContain('license?"municipal_license_v97":"municipal_service_v1"');
 expect(read("src/App.tsx")).toContain('path="/externo/alvaras"');
 });
});

describe("V119–V123 anexos técnicos múltiplos",()=>{
 it("preserva as categorias originais e exclui duplicidade de disciplinas por nome normalizado",()=>{
   expect(new Set(technicalAttachmentLabels).size).toBe(26);
   expect(additionalTechnicalLabels(["  projeto eletrico  "])).not.toContain("Projeto Elétrico");
   expect(additionalTechnicalLabels([])).toContain("Projeto de Drenagem Pluvial");
   expect(Object.keys(licenseTechnicalDocumentLabels)).toHaveLength(14);
   expect(licenseDocumentLabels.art_estrutural).toContain("Estruturas");
   expect(licenseDocumentLabels.art_eletrica).toContain("elétricas");
   expect(missingLicenseDocuments(["art_estrutural","art_eletrica"],[{document_kind:"art_estrutural"},{document_kind:"art_estrutural"}])).toEqual(["art_eletrica"]);
 });
 it("mantém seleção múltipla separada de guia e licença final",()=>{
   expect(ui).toContain('multiple={!["licenca_assinada","guia_taxa"].includes(id)}');
   expect(ui).toContain("await validateMunicipalPdfContents(files)");
   expect(ui).toContain("for(const file of files)");
   expect(ui).toContain("finally{await read(id);}");
   const sql=read("neon/migrations/20261207_zzzzzzzzzzzz_license_technical_attachments_v121.sql");
   expect(sql).toContain("SET documents=");
   expect(sql).not.toContain("SET suggested=");
 });
 it("vincula arquivos com nomes iguais pelo identificador, mantendo hash e rascunho",()=>{
   const protocol=read("src/pages/saas/ProtocolarProjetoPage.tsx");
   expect(protocol).toContain("item.id === document.uploadItemId");
   expect(protocol).toContain("fileHash: uploaded.fileHash");
   expect(protocol).toContain("previewInitiallyCollapsed");
   expect(read("src/lib/protocolDraft.ts")).toContain("fileHash: item.fileHash");
   expect(read("src/pages/saas/ProcessDetailPage.tsx")).toContain("canAppendTechnicalDocuments");
 });
});

describe("V126 — estabilidade das páginas e isolamento das consultas",()=>{
 it("atualiza catálogo sem reiniciar o expediente ou perder campos de edição",()=>{
   expect(ui).toContain("const contextMode=ctx?.mode;");
   expect(ui).toContain("[contextMode,section,requestId,rpc,detailRetry]");
   expect(ui).not.toContain("[ctx,section,requestId,rpc]");
   expect(ui).toContain('loadedDetail?.request.id===requestId');
   expect(ui).toContain('requestedSection==="config"&&ctx&&ctx.mode!=="admin"');
   expect(ui).toContain('setDetailRetry(x=>x+1)');
 });
 it("mantém somente a fila confirmada para o mesmo filtro",()=>{
   const fiscal=read("src/pages/saas/CitizenFiscalChannelPage.tsx");
   expect(fiscal).toContain("JSON.stringify([offset,serverQuery,filter,archiveView,unitArchive,natureFilter,categoryFilter])");
   expect(fiscal).toContain("confirmedScope===listScope");
   expect(fiscal).toContain("rows={(currentList?rows:[]).slice");
   expect(fiscal).toContain("disabled={!currentList||loading||busy");
 });
 it("preserva geometria sem remover estados acessíveis de carregamento",()=>{
   const css=read("src/styles/sigapro-stable-navigation-20261203.css");
   expect(css).toContain(".ml97-queue,.fisc-list-body,.registry-list-body");
   expect(css).toContain("transition-duration:0ms!important;");
   expect(css).toContain("min-inline-size:0;max-inline-size:100%");
   expect(ui).toContain('aria-busy={loading||contextLoading}');
   expect(ui).toContain('role="alert"');
 });
});

describe("V137 leitura única e cabeçalho permanente",()=>{
 it("delegates authorization to the original RPC without new privilege escalation",()=>{
  const sql=read("neon/migrations/20261208_municipal_license_workspace_v137.sql");
  expect(sql).toContain("SECURITY INVOKER");
  expect(sql).toContain("public.municipal_license_v97(m,'context'");
  expect(sql).toContain("public.municipal_license_v97(m,'list'");
  expect(sql).toContain("FROM PUBLIC, anonymous");
  expect(sql).not.toContain("SECURITY DEFINER");
  expect(ui).toContain('rpc<{context:Context;list:');
  expect(ui).toContain('title="Alvarás e Licenças" hideSectionHeader');
  expect(ui).toContain('key="operational-main" title="Atendimento municipal"');
 });
});
