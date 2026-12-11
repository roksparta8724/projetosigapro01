// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { verifyDocumentPdfPreviewIntegrity } from "@/lib/documentPdfPreviewIntegrity";
import { readFileSync } from "node:fs";
describe("integridade do leitor técnico", () => {
  const bytes = new TextEncoder().encode("%PDF-ficticio");
  const hash = createHash("sha256").update(bytes).digest("hex");
  it("aceita bytes exatos e rejeita outros bytes mesmo com o mesmo tamanho", async () => {
    expect(await verifyDocumentPdfPreviewIntegrity(bytes, hash, bytes.length)).toBe("verified");
    const altered = new Uint8Array(bytes); altered[0] ^= 1;
    expect(await verifyDocumentPdfPreviewIntegrity(altered, hash, bytes.length)).toBe("mismatch");
    expect(await verifyDocumentPdfPreviewIntegrity(bytes, hash, bytes.length + 1)).toBe("mismatch");
    expect(await verifyDocumentPdfPreviewIntegrity(bytes, "", bytes.length)).toBe("missing");
  });
  it("bloqueia ações técnicas sem impedir consulta", () => {
    const page = readFileSync("src/pages/saas/DocumentAnalysisPage.tsx", "utf8");
    expect(page).toContain('currentSource?.integrity === "verified"');
    expect(page).toContain('data-document-integrity-block="true"');
    expect(page).toContain("!process || !document || !technicalPreviewReady");
    expect(page).toContain("tool !== \"navigate\" && technicalPreviewReady");
  });
});
