import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authorizeCommercialDrain, commercialErrorCategory, dispatchCommercialEmail, drainCommercialEmailQueue } from "./commercial-email";

const prod = "https://ep-blue-cloud-b4hhgb4t.apirest.c-6.us-east-2.aws.neon.tech/sigapro_migration_stage_20260923/rest/v1";
const qa = prod.replace("blue-cloud-b4hhgb4t", "misty-breeze-b4ri8ig0");
const token = "fixture.anonymous.jwt";
const auth = prod.replace(".apirest.", ".neonauth.").replace("/rest/v1", "/auth") + "/token/anonymous";
const secret = "a".repeat(64);
const cron = "b".repeat(64);
const claim = { request_id: "fa8df588-2ba3-41c1-98fd-6e903baf37b2", lease_id: "fixture-lease", recipient: "commercial@example.invalid", category: "quote" };
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const fetchMock = vi.fn();

beforeEach(() => {
  for (const [key, value] of Object.entries({
    VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main",
    VITE_NEON_DATA_API_URL: "", R2_AUTH_DATA_API_URL: "",
    SIGAPRO_COMMERCIAL_WORKER_SECRET: secret, SIGAPRO_COMMERCIAL_RESEND_API_KEY: "",
    RESEND_API_KEY: "fixture-only", SIGAPRO_COMMERCIAL_QA_RECIPIENT: "", CRON_SECRET: cron,
  })) vi.stubEnv(key, value);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("commercial notification runtime", () => {
  it("uses the pinned official Data API even without redundant production variables", async () => {
    fetchMock.mockResolvedValueOnce(response({ token })).mockResolvedValueOnce(response(claim)).mockResolvedValueOnce(response({ id: "provider-id" })).mockResolvedValueOnce(response(true));
    await dispatchCommercialEmail(claim.request_id);
    expect(fetchMock.mock.calls[0][0]).toBe(auth);
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer " + token);
    expect(fetchMock.mock.calls[1][0]).toBe(prod + "/rpc/sigapro_claim_commercial_email");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ _secret: secret, _request_id: claim.request_id });
    const provider = fetchMock.mock.calls[2];
    expect(provider[0]).toBe("https://api.resend.com/emails");
    expect(provider[1].headers["Idempotency-Key"]).toBe("sigapro-commercial-" + claim.request_id);
    expect(JSON.parse(provider[1].body)).toMatchObject({ to: [claim.recipient], subject: "SIGAPRO — nova solicitação de orçamento" });
    expect(JSON.parse(provider[1].body).text).toContain("\n\nProtocolo:");
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toMatchObject({ _lease_id: claim.lease_id, _provider_id: "provider-id" });
  });
  it("never dispatches if production has a contradictory database override", async () => {
    vi.stubEnv("VITE_NEON_DATA_API_URL", qa);
    await dispatchCommercialEmail(claim.request_id);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("keeps the lead queued when the provider rejects", async () => {
    fetchMock.mockResolvedValueOnce(response({ token })).mockResolvedValueOnce(response(claim)).mockResolvedValueOnce(response({ message: "rejected" }, 422)).mockResolvedValueOnce(response(true));
    await dispatchCommercialEmail(claim.request_id);
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)._provider_id).toBeNull();
  });
  it("retains the lead when the worker is not configured", async () => {
    vi.stubEnv("SIGAPRO_COMMERCIAL_WORKER_SECRET", "");
    await dispatchCommercialEmail(claim.request_id);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("only permits approved QA and replaces the recipient with its test address", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "fix/homologacao-geral-sei-dashboard-bank-20261113");
    vi.stubEnv("VITE_NEON_DATA_API_URL", qa);
    await dispatchCommercialEmail(claim.request_id);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("SIGAPRO_COMMERCIAL_QA_RECIPIENT", "qa@example.invalid");
    fetchMock.mockResolvedValueOnce(response({ token })).mockResolvedValueOnce(response(claim)).mockResolvedValueOnce(response({ id: "provider-id" })).mockResolvedValueOnce(response(true));
    await dispatchCommercialEmail(claim.request_id);
    expect(fetchMock.mock.calls[1][0]).toBe(qa + "/rpc/sigapro_claim_commercial_email");
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toMatchObject({ to: ["qa@example.invalid"], subject: expect.stringContaining("[Homologação]") });
  });
  it("does not execute in an arbitrary preview or a mismatched QA environment", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "fix/unrelated");
    vi.stubEnv("SIGAPRO_COMMERCIAL_QA_RECIPIENT", "qa@example.invalid");
    vi.stubEnv("VITE_NEON_DATA_API_URL", qa);
    await dispatchCommercialEmail(claim.request_id);
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "fix/homologacao-geral-sei-dashboard-bank-20261113");
    vi.stubEnv("R2_AUTH_DATA_API_URL", prod);
    await dispatchCommercialEmail(claim.request_id);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("authenticates cron strictly and never accepts a preview", () => {
    expect(authorizeCommercialDrain("Bearer " + cron)).toBe(true);
    expect(authorizeCommercialDrain("Bearer " + secret)).toBe(false);
    expect(authorizeCommercialDrain(undefined)).toBe(false);
    expect(authorizeCommercialDrain("Bearer short")).toBe(false);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(authorizeCommercialDrain("Bearer " + cron)).toBe(false);
  });
  it("drains the durable queue and stops when it is empty", async () => {
    fetchMock.mockResolvedValueOnce(response({ token })).mockResolvedValueOnce(response(claim)).mockResolvedValueOnce(response({ id: "provider-id" })).mockResolvedValueOnce(response(true)).mockResolvedValueOnce(response(null));
    expect(await drainCommercialEmailQueue()).toEqual({ accepted: 1, failed: 0 });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)._request_id).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
  it("rejects unconfigured drain rather than reporting a false success", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(drainCommercialEmailQueue()).rejects.toThrow("Commercial delivery unavailable");
  });
  it("does not call the Data API if anonymous token issuance fails", async () => {
    fetchMock.mockResolvedValueOnce(response({ message: "unauthorized" }, 401));
    await expect(drainCommercialEmailQueue()).rejects.toThrow("Commercial auth unavailable (401)");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("exposes only approved diagnostic categories to operational logs", () => {
    expect(commercialErrorCategory(Error("Commercial RPC unavailable (401)"))).toBe("Commercial RPC unavailable (401)");
    expect(commercialErrorCategory(Error("private recipient and secret"))).toBe("Commercial unexpected failure");
  });
  it("does not mark an expired delivery lease as successful", async () => {
    fetchMock.mockResolvedValueOnce(response({ token })).mockResolvedValueOnce(response(claim)).mockResolvedValueOnce(response({ id: "provider-id" })).mockResolvedValueOnce(response(false));
    await expect(drainCommercialEmailQueue()).rejects.toThrow("Commercial delivery lease expired");
  });
});
