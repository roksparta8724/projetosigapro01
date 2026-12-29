import { timingSafeEqual } from "node:crypto";

type Claim = { request_id: string; lease_id: string; recipient: string; category: "sales" | "quote" };
type DeliveryResult = "empty" | "accepted" | "failed";
const dataApi = (host: string) =>
  `https://${host}.apirest.c-6.us-east-2.aws.neon.tech/sigapro_migration_stage_20260923/rest/v1`;

function settings(env = process.env) {
  const qa = env.VERCEL_ENV === "preview" &&
    ["fix/homologacao-geral-sei-dashboard-bank-20261113", "feat/landing-comercial-premium-20261202"].includes(env.VERCEL_GIT_COMMIT_REF || "");
  const prod = env.VERCEL_ENV === "production" && env.VERCEL_GIT_COMMIT_REF === "main";
  if (!qa && !prod) return null;
  const expected = dataApi(qa ? "ep-misty-breeze-b4ri8ig0" : "ep-blue-cloud-b4hhgb4t");
  const overrides = [env.VITE_NEON_DATA_API_URL, env.R2_AUTH_DATA_API_URL]
    .filter(Boolean).map(url => String(url).replace(/\/+$/, ""));
  // Production uses the same pinned URL as the browser and municipal RPCs.
  // Explicit conflicting overrides and unconfigured QA fail closed.
  if (overrides.some(url => url !== expected) || (qa && !overrides.length)) return null;
  const secret = env.SIGAPRO_COMMERCIAL_WORKER_SECRET || "";
  const resend = env.SIGAPRO_COMMERCIAL_RESEND_API_KEY || env.RESEND_API_KEY || "";
  const testRecipient = env.SIGAPRO_COMMERCIAL_QA_RECIPIENT || "";
  if (!/^[\s\S]{64,128}$/.test(secret) || !resend || (qa && !testRecipient)) return null;
  return { url: expected, authUrl: expected.replace(".apirest.", ".neonauth.").replace("/rest/v1", "/auth"), secret, resend, qa, testRecipient };
}

type Config = NonNullable<ReturnType<typeof settings>>;

// Neon Auth issues the same limited anonymous JWT used by the public portal.
// The worker secret remains a separate database authorization requirement.
async function anonymousToken(cfg: Config) {
  const response = await fetch(cfg.authUrl + "/token/anonymous", {
    method: "GET", cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("Commercial auth unavailable (" + response.status + ")");
  const payload = await response.json() as { token?: unknown };
  if (typeof payload.token !== "string" || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(payload.token) || payload.token.length > 8192) {
    throw Error("Commercial auth invalid");
  }
  return payload.token;
}

async function rpc<T>(cfg: Config, token: string, fn: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(cfg.url + "/rpc/" + fn, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ _secret: cfg.secret, ...body }), signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("Commercial RPC unavailable (" + response.status + ")");
  return await response.json() as T;
}

async function deliver(cfg: Config, token: string, requestId: string | null): Promise<DeliveryResult> {
  const item = await rpc<Claim | null>(cfg, token, "sigapro_claim_commercial_email", { _request_id: requestId });
  if (!item) return "empty";

  let providerId: string | null = null;
  try {
    const to = cfg.qa ? cfg.testRecipient : item.recipient;
    const label = item.category === "quote" ? "orçamento" : "vendas e demonstração";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + cfg.resend, "Content-Type": "application/json",
        "Idempotency-Key": "sigapro-commercial-" + item.request_id,
      },
      body: JSON.stringify({
        from: "SIGAPRO Comercial <notificacoes@sigapromunicipal.com.br>", to: [to],
        subject: (cfg.qa ? "[Homologação] " : "") + "SIGAPRO — nova solicitação de " + label,
        text: "Uma nova solicitação comercial foi registrada. Consulte os dados completos no Master → Central comercial.\n\nProtocolo: " + item.request_id + "\nAcesso: https://sigapromunicipal.com.br/master/comercial",
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const payload = await response.json() as { id?: unknown };
      if (typeof payload.id === "string" && payload.id.length > 0 && payload.id.length <= 100) providerId = payload.id;
    }
  } catch { /* The persistent queue retains the request for retry. */ }
  const finished = await rpc<boolean>(cfg, token, "sigapro_finish_commercial_email", {
    _request_id: item.request_id, _lease_id: item.lease_id, _provider_id: providerId,
  });
  if (!finished) throw Error("Commercial delivery lease expired");
  return providerId ? "accepted" : "failed";
}

export async function dispatchCommercialEmail(id: string) {
  const cfg = settings();
  if (!cfg) return;
  await deliver(cfg, await anonymousToken(cfg), id);
}

export function authorizeCommercialDrain(authorization: string | undefined, env = process.env) {
  if (env.VERCEL_ENV !== "production" || env.VERCEL_GIT_COMMIT_REF !== "main") return false;
  const secret = env.CRON_SECRET || "";
  if (secret.length < 32 || !authorization) return false;
  const actual = Buffer.from(authorization);
  const expected = Buffer.from("Bearer " + secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function drainCommercialEmailQueue() {
  const cfg = settings();
  if (!cfg || cfg.qa) throw Error("Commercial delivery unavailable");
  const token = await anonymousToken(cfg);
  const summary = { accepted: 0, failed: 0 };
  const deadline = Date.now() + 45_000;
  // Bounded batch; every row has its own lease and backoff in the database.
  for (let i = 0; i < 10 && Date.now() < deadline; i++) {
    const result = await deliver(cfg, token, null);
    if (result === "empty") break;
    summary[result]++;
  }
  return summary;
}

export function commercialErrorCategory(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return /^Commercial (?:auth unavailable \(\d{3}\)|auth invalid|RPC unavailable \(\d{3}\)|delivery unavailable|delivery lease expired)$/.test(message)
    ? message : "Commercial unexpected failure";
}
