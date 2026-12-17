import { afterEach, describe, expect, it, vi } from "vitest";
import uploadHandler, { buildPublicUrl, isR2AuthRequired as uploadRequiresAuth } from "../../server/api/r2-upload";
import { isR2AuthRequired as deleteRequiresAuth } from "../../server/api/r2-delete";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const municipality = "11111111-1111-4111-8111-111111111111";

describe("SIGAPRO R2: production authentication and private URL policy", () => {
  it("never permits R2 upload/delete auth bypass in production", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("R2_REQUIRE_AUTH", "false");
    expect(uploadRequiresAuth()).toBe(true);
    expect(deleteRequiresAuth()).toBe(true);
  });

  it("preview is always authenticated; only explicit local development may opt out", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("R2_REQUIRE_AUTH", "false");
    expect(uploadRequiresAuth()).toBe(true);
    expect(deleteRequiresAuth()).toBe(true);
    vi.stubEnv("VERCEL_ENV", "development");
    vi.stubEnv("R2_REQUIRE_AUTH", "");
    expect(uploadRequiresAuth()).toBe(true);
    expect(deleteRequiresAuth()).toBe(true);
    vi.stubEnv("R2_REQUIRE_AUTH", "false");
    expect(uploadRequiresAuth()).toBe(false);
    expect(deleteRequiresAuth()).toBe(false);
  });

  it("never publishes private process PDFs through the R2 public-base setting", () => {
    vi.stubEnv("R2_PUBLIC_BASE_URL", "https://assets.example.invalid");
    for (const key of [
      `municipalities/${municipality}/protocols/owner/deed.pdf`,
      `municipalities/${municipality}/analysis-signed-fiches/analyst/signed.pdf`,
      `municipalities/${municipality}/processes/p/dam-originals/g/sha.pdf`,
      "unscoped/private.pdf",
    ]) {
      expect(buildPublicUrl("sigapro-documentos", key)).toBe("");
    }
    const legalKey = `municipalities/${municipality}/legislation/zoneamento.pdf`;
    expect(buildPublicUrl("sigapro-documentos", legalKey))
      .toBe(`https://assets.example.invalid/${legalKey}`);
    expect(buildPublicUrl("sigapro-logos", `municipalities/${municipality}/branding/municipal.png`))
      .toContain("/branding/municipal.png");
  });

  it("rejects tenantless uploads from non-master accounts before contacting storage", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("R2_REQUIRE_AUTH", "false");
    const requests: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      requests.push(url);
      const payload = url.endsWith("/rpc/current_profile_id")
        ? "11111111-1111-4111-8111-111111111111" : false;
      return new Response(JSON.stringify(payload), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }));
    const req = {
      method: "POST",
      headers: { authorization: "Bearer unit-test-token" },
      body: {
        bucket: "process-documents",
        objectKey: "unscoped/arbitrary-upload.pdf",
        contentType: "application/pdf",
        base64: Buffer.from("%PDF-test").toString("base64"),
      },
    } as Parameters<typeof uploadHandler>[0];
    let result = "";
    const res = {
      statusCode: 200,
      setHeader: vi.fn(),
      end: vi.fn((body?: string) => { result = String(body || ""); }),
    } as unknown as Parameters<typeof uploadHandler>[1];
    await uploadHandler(req, res);
    expect(res.statusCode).toBe(403);
    expect(result).toContain("administrador geral");
    expect(requests).toHaveLength(2);
    expect(requests[0]).toContain("/rpc/current_profile_id");
    expect(requests[1]).toContain("/rpc/is_master");
  });
});

import { qaProtocolFixtureStorage } from "../../server/municipal-storage";

describe("QA: isolated authenticated protocol fixture storage", () => {
  const tenant = "49dac0b6-6352-4744-9aab-9ff91c59d970";
  const key = `municipalities/${tenant}/protocols/2244ccaa-1111-4111-8111-123456abcdef/3234ccaa-1111-4111-8111-123456abcdef-SIGAPRO-QA-UI-ROUNDTRIP.pdf`;
  const env = {
    VERCEL_ENV:"preview", VERCEL_GIT_COMMIT_REF:"fix/homologacao-geral-sei-dashboard-bank-20261113",
    VITE_SIGAPRO_NEON_ISOLATED:"true", VITE_NEON_DATA_API_URL:"https://ep-misty-breeze-b4ri8ig0.apirest.c-6.us-east-2.aws.neon.tech/sigapro_migration_stage_20260923/rest/v1",
    SIGAPRO_QA_RECOVERY_R2_ENABLED:"true", SIGAPRO_QA_RECOVERY_R2_ENDPOINT:"https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.r2.cloudflarestorage.com",
    SIGAPRO_QA_RECOVERY_R2_BUCKET:"sigapro-qa-recovery-homolog", SIGAPRO_QA_RECOVERY_R2_ACCESS_KEY_ID:"qa-id", SIGAPRO_QA_RECOVERY_R2_SECRET_ACCESS_KEY:"qa-secret",
    R2_BUCKET_DOCUMENTOS:"sigapro-documentos", R2_ACCESS_KEY_ID:"official-id", R2_SECRET_ACCESS_KEY:"official-secret",
  };
  it("routes only the reserved fictitious document, preserving ordinary keys", () => {
    expect(qaProtocolFixtureStorage(key,tenant,env)).toMatchObject({bucket:"sigapro-qa-recovery-homolog",accessKeyId:"qa-id"});
    expect(qaProtocolFixtureStorage(key.replace("SIGAPRO-QA-UI-ROUNDTRIP","ordinary"),tenant,env)).toBeNull();
  });
  it("fails closed outside the exact QA branch, with shared secrets or when storage is unavailable", () => {
    for (const invalid of [{...env,VERCEL_ENV:"production"}, {...env,VERCEL_GIT_COMMIT_REF:"main"}, {...env,SIGAPRO_QA_RECOVERY_R2_ENABLED:"false"}, {...env,SIGAPRO_QA_RECOVERY_R2_BUCKET:"sigapro-documentos"}, {...env,SIGAPRO_QA_RECOVERY_R2_SECRET_ACCESS_KEY:"official-secret"}]) {
      expect(() => qaProtocolFixtureStorage(key,tenant,invalid)).toThrow(/isolado/);
    }
    expect(() => qaProtocolFixtureStorage(key,"11111111-1111-4111-8111-111111111111",env)).toThrow(/isolado/);
  });
});
