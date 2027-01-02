import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const server = readFileSync("server/api/r2-sign-get.ts", "utf8");
const client = readFileSync("src/integrations/r2/client.ts", "utf8");
describe("transporte privado da prévia PDF", () => {
  it("reutiliza autorização do documento vigente antes de responder aos blocos", () => {
    const handler = server.slice(server.indexOf("export default async function handler"));
    expect(handler.indexOf("await authorizePrivateR2DocumentRead")).toBeLessThan(handler.indexOf("await sendPrivatePreviewChunk"));
    expect(handler).toContain("bucket !== documentsBucket || isGuideOriginal || isPublicLegislationPdfKey(objectKey)");
    expect(server).toContain('IfMatch: head.ETag');
    expect(server).toContain('"Cache-Control", "private, no-store"');
  });
  it("limita respostas e recusa mistura de versões", () => {
    expect(server).toContain("PREVIEW_CHUNK_BYTES = 2 * 1024 * 1024");
    expect(client).toContain("tag !== etag");
    expect(client).toContain("response.status !== 206");
    expect(client).toContain('fetch("/api/r2-sign-get"');
  });
});
