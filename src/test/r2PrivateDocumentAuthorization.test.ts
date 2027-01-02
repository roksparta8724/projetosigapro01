import { afterEach, describe, expect, it, vi } from "vitest";
import { authorizePrivateR2DocumentRead, authorizeUnregisteredProtocolDraftRead } from "../../server/api/r2-sign-get";

const municipalityA = "11111111-1111-4111-8111-111111111111";
const municipalityB = "22222222-2222-4222-8222-222222222222";
const objectKey = `municipalities/${municipalityA}/analysis-signed-fiches/a/b.pdf`;
const request = (token = "") => ({
  headers: { authorization: token ? `Bearer ${token}` : "" },
}) as Parameters<typeof authorizePrivateR2DocumentRead>[0];

afterEach(() => vi.unstubAllGlobals());

describe("R2 signed GET municipal document access", () => {
  it("rejects unauthenticated access before calling Neon or R2", async () => {
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    await expect(authorizePrivateR2DocumentRead(request(), objectKey, municipalityA))
      .resolves.toMatchObject({ ok: false, status: 401 });
    expect(mock).not.toHaveBeenCalled();
  });
  it("uses the authenticated and RLS-filtered process_documents row", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: "33333333-3333-4333-8333-333333333333", process_id: "44444444-4444-4444-8444-444444444444", municipality_id: municipalityA, tenant_id: municipalityA, file_path: objectKey, version: 1, is_valid: true, invalidated_at: null }],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => true,
      });
    vi.stubGlobal("fetch", mock);
    await expect(authorizePrivateR2DocumentRead(request("test-token"), objectKey, municipalityA))
      .resolves.toEqual({ ok: true });
    const [url, options] = mock.mock.calls[0];
    expect(url).toContain("/process_documents?");
    expect(String(url)).toContain("file_path=");
    expect(options.method).toBe("GET");
    expect(options.headers.Authorization).toBe("Bearer test-token");
    const [rpcUrl, rpcOptions] = mock.mock.calls[1];
    expect(String(rpcUrl)).toContain("/rpc/authorize_technical_document_signing_v1");
    expect(rpcOptions.method).toBe("POST");
    expect(rpcOptions.headers.Authorization).toBe("Bearer test-token");
  });
  it("rejects private document signing before payment, triage and release", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ id: "33333333-3333-4333-8333-333333333333", process_id: "44444444-4444-4444-8444-444444444444", municipality_id: municipalityA, tenant_id: municipalityA, file_path: objectKey, version: 1, is_valid: true, invalidated_at: null }],
      })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => false });
    vi.stubGlobal("fetch", mock);
    await expect(authorizePrivateR2DocumentRead(request("test-token"), objectKey, municipalityA))
      .resolves.toMatchObject({ ok: false, status: 403 });
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it("rejects an RLS-invisible file without falling back to a public URL", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => [] }));
    await expect(authorizePrivateR2DocumentRead(request("test-token"), objectKey, municipalityA))
      .resolves.toMatchObject({ ok: false, status: 403 });
  });
  it("rejects cross-municipal file rows even if supplied by a broken upstream policy", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, status: 200, json: async () => [{ municipality_id: municipalityB }],
    }));
    await expect(authorizePrivateR2DocumentRead(request("test-token"), objectKey, municipalityA))
      .resolves.toMatchObject({ ok: false, status: 403 });
  });
  it("fails closed when database authentication, transport or row permission fails", async () => {
    for (const status of [401, 403, 503]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status }));
      const response = await authorizePrivateR2DocumentRead(request("test-token"), objectKey, municipalityA);
      expect(response.ok).toBe(false);
    }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(authorizePrivateR2DocumentRead(request("test-token"), objectKey, municipalityA))
      .resolves.toMatchObject({ ok: false, status: 503 });
  });
  it("keeps the delete endpoint restricted by municipality and preserves permanent signed PDFs", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("server/api/r2-delete.ts", "utf8");
    expect(src).toContain('await authorizeR2Delete(req, bucket, objectKey, municipalityId, auth.profileId)');
    expect(src).toContain('"has_tenant_access", { target_tenant: municipalityId }');
    expect(src).toContain('await callDataApiRpc(req, "is_master", {})');
    expect(src).toContain('scope.payload !== true');
    expect(src).toContain('analysis-signed-fiches');
    const auth = src.indexOf("const scope = municipalityId");
    const deleteFile = src.indexOf("new DeleteObjectCommand");
    expect(auth).toBeGreaterThan(-1);
    expect(deleteFile).toBeGreaterThan(auth);
  });
  it("requires authorization before generating a signed URL on either R2 or municipal S3", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("server/api/r2-sign-get.ts", "utf8");
    const guard = src.indexOf("const permission = await authorizePrivateR2DocumentRead(req, objectKey, municipalityId)");
    const municipal = src.indexOf("const municipalTarget = municipalityId");
    const signer = src.indexOf("let signedUrl =");
    expect(guard).toBeGreaterThan(-1);
    expect(municipal).toBeGreaterThan(guard);
    expect(signer).toBeGreaterThan(guard);
    expect(src).toContain("!isPublicLegislationPdfKey(objectKey)");
    expect(src).toContain("authorize_payment_guide_original_read_v1");
  });
  it("enforces create-once signed-analysis PDFs in both SIGAPRO R2 and municipal S3", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("server/api/r2-upload.ts", "utf8");
    expect(src).toContain('isCreateOnlyDocumentBucket(input.bucket)');
    expect(src).toContain('isCreateOnlyDocumentBucket(bucket)');
    expect(src).toContain('conflictObjectKey.includes("/analysis-signed-fiches/")');
    expect(src.split('IfNoneMatch: "*"').length - 1).toBe(2);
    expect(src).toContain('code: "SIGNED_PDF_IMMUTABLE"');
    expect(src).toContain("writeStatus === 412");
  });
});


describe("V176 — restriction of own unregistered draft reads", () => {
  const key = `municipalities/${municipalityA}/protocols/2244ccaa-1111-4111-8111-123456abcdef/3234ccaa-1111-4111-8111-123456abcdef-draft.pdf`;
  it("does not authorize anonymous or non-draft paths", async () => {
    const mock = vi.fn(); vi.stubGlobal("fetch",mock);
    expect(await authorizeUnregisteredProtocolDraftRead(request(),key)).toBe(false);
    expect(await authorizeUnregisteredProtocolDraftRead(request("test-token"),objectKey)).toBe(false);
    expect(mock).not.toHaveBeenCalled();
  });
  it("requires the independent database owner/registry authorization", async () => {
    for (const [status, body, allowed] of [[200,true,true],[200,false,false],[403,false,false],[503,true,false]] as const) {
      const mock = vi.fn().mockResolvedValue({ok:status===200,status,json:async()=>body});
      vi.stubGlobal("fetch",mock);
      expect(await authorizeUnregisteredProtocolDraftRead(request("test-token"),key)).toBe(allowed);
      expect(mock.mock.calls[0][0]).toContain("/rpc/authorize_unregistered_protocol_attachment_v176");
    }
  });
  it("requires integrity metadata before either provider signs a draft", async () => {
    const {readFileSync}=await import("node:fs");
    const src=readFileSync("server/api/r2-sign-get.ts","utf8");
    expect(src).toContain("permission.status === 403 && await authorizeUnregisteredProtocolDraftRead");
    expect(src.split("unregisteredDraftRead &&").length - 1).toBe(2);
    const sql=readFileSync("neon/migrations/20261210_protocol_draft_read_v176.sql","utf8");
    expect(sql).toContain("SET row_security TO 'off'");
    expect(sql).toContain("NOT EXISTS (SELECT 1 FROM public.process_documents");
    expect(sql).toContain("_parts[2]::uuid IS DISTINCT FROM _actor");
  });
});
