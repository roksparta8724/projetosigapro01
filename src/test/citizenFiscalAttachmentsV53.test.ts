import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {fiscalAttachmentMime} from "../../server/api/r2-citizen-fiscal";
describe("Evidências da fiscalização V53",()=>{
 it("reconhece conteúdo permitido, rejeita HTML, SVG e arquivos truncados",()=>{
  expect(fiscalAttachmentMime(Buffer.from("%PDF-1.7\n%%EOF"))).toBe("application/pdf");
  expect(fiscalAttachmentMime(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK9sAAAAASUVORK5CYII=","base64"))).toBe("image/png");
  expect(fiscalAttachmentMime(Buffer.from("<svg onload='alert(1)'/>"))).toBe("");
  expect(fiscalAttachmentMime(Buffer.from("%PDF-1.7"))).toBe("");
  expect(fiscalAttachmentMime(Buffer.from([255,216,255]))).toBe("");
 });
 it("preserva autorização, conteúdo original e unicidade",()=>{
  const sql=readFileSync("neon/migrations/20261203_zzzzz_citizen_fiscal_attachments_v53.sql","utf8");
  expect(sql).toContain("UNIQUE(case_id,sha256)");
  expect(sql).toContain("municipality_id=m AND ((external AND author_id=p.id) OR (fiscal AND unit_id=p.department_id))");
  expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
  expect(sql).toContain("serverSecret");
  expect(sql).toContain("FOR UPDATE");
  expect(sql).toContain("c.status='concluida'");
  expect(sql).toContain("VALUES(cid,p.id,'anexo',nm)");
  const api=readFileSync("server/api/r2-citizen-fiscal.ts","utf8");
  expect(api).toContain("IfNoneMatch:");
  expect(api).toContain("assertStoredDocumentBytes");
  expect(api).toContain("private, no-store");
 });
 it("não perde arquivos ainda não confirmados no envio sequencial",()=>{
  const page=readFileSync("src/pages/saas/CitizenFiscalChannelPage.tsx","utf8");
  expect(page).toContain('await transferFiscalAttachment(m,id,"upload",file);setPending');
  expect(page).toContain("uploadFiles(r.id,pending)");
  expect(page).toContain("Os arquivos não confirmados continuam selecionados");
 });
});
