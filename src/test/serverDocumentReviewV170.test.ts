// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { makeDocumentReviewMac } from "../../server/api/r2-review-document";
describe("aprovação documental com prova de servidor v170", () => {
  const root="ab".repeat(32);
  const fields=["actor","document","2","municipalities/test/file.pdf","cd".repeat(32),"100","1796811111"];
  it("usa domínio exclusivo e vincula identidade, versão e bytes",()=>{
    const domain=createHmac("sha256",Buffer.from(root,"hex")).update("sigapro-document-review-domain-v170").digest();
    const expected=createHmac("sha256",domain).update(["sigapro-document-review-v170",...fields].join("\n")).digest("hex");
    expect(makeDocumentReviewMac(root,fields)).toBe(expected);
    for(let i=0;i<fields.length;i++){const changed=[...fields];changed[i]+="x";expect(makeDocumentReviewMac(root,changed)).not.toBe(expected);}
    expect(()=>makeDocumentReviewMac("",fields)).toThrow();
  });
  it("verifica bytes antes de emitir prova; não aceita aprovação direta",()=>{
    const server=readFileSync("server/api/r2-review-document.ts","utf8");
    const sql=readFileSync("neon/migrations/20261209_zzzzzzz_verified_document_review_v170.sql","utf8");
    const client=readFileSync("src/integrations/backend/platformImpl.ts","utf8");
    expect(server.indexOf("await assertStoredDocumentBytes")).toBeLessThan(server.indexOf("const mac = makeDocumentReviewMac"));
    expect(server).toContain("authorizePrivateR2DocumentRead(req,key,tenant)");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("REVOKE ALL ON FUNCTION private.review_process_document_legacy_v170");
    expect(sql).toContain("_status IS DISTINCT FROM 'rejeitado'");
    expect(client).toContain('/api/r2?action=review-document');
  });
});
