import { getR2EndpointCandidates, resolveR2Endpoint } from "../r2-runtime.js";
/**
 * api/r2-upload.ts — Vercel Serverless handler
 *
 * Recebe { bucket, objectKey, contentType, fileName, base64 }
 * Retorna { bucket, objectKey, publicUrl }
 */

import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import { assertStoredDocumentBytes } from "../document-storage-integrity.js";
import { assertStoredDamOriginal } from "../dam-original-integrity.js";
import { getDataApiUrl, resolveMunicipalDocumentTarget } from "../municipal-storage.js";
import { safeAvatarMime } from "./profile-avatar-open.js";
import { authorizeProcessAttachmentWrite } from "../process-attachment-write-authorization.js";

type Req = import("http").IncomingMessage & { method?: string; body?: unknown };
type Res = import("http").ServerResponse;

function readEnv(key: string) {
  const raw = process.env[key];
  if (!raw) return "";
  return String(raw).replace(/^['"]|['"]$/g, "").trim();
}

function isR2CredentialError(error: unknown) {
  const name =
    error && typeof error === "object" && "name" in error
      ? String((error as { name?: unknown }).name || "")
      : "";
  const message = error instanceof Error ? error.message : String(error || "");
  return /SignatureDoesNotMatch|InvalidAccessKeyId|AccessDenied/i.test(name) ||
    /signature.*does not match|invalid access key|access denied/i.test(message);
}

/**
 * A conditional 412 on an immutable DAM original is NOT a successful upload.
 * Accept an idempotent retry only when the existing object has the expected
 * immutable sha256, exact byte count and PDF MIME. Otherwise propagate 412.
 */
export async function verifyExistingDamOriginal(
  client: S3Client,
  input: {
    bucket: string; objectKey: string; body: Buffer;
    contentType: string; metadata?: Record<string, string>;
  },
): Promise<boolean> {
  const expected = input.metadata?.sha256 || "";
  if (!input.objectKey.includes("/dam-originals/") ||
      !/^[a-f0-9]{64}$/.test(expected) ||
      input.contentType !== "application/pdf") return false;
  if (createHash("sha256").update(input.body).digest("hex") !== expected) return false;
  try {
    await assertStoredDamOriginal(client, {
      bucket: input.bucket, objectKey: input.objectKey,
      expectedSha256: expected, expectedBytes: input.body.length,
    });
    return true;
  } catch { return false; }
}

export function isCreateOnlyDocumentBucket(bucket: string) {
  // A newly uploaded process document gets a new object key (UUID and revision).
  // No common upload should silently overwrite an older document revision.
  return bucket === (readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos");
}

async function putR2ObjectWithFallback(input: {
  bucket: string;
  objectKey: string;
  body: Buffer;
  contentType: string;
  metadata?: Record<string, string>;
}) {
  const endpoints = getR2EndpointCandidates();
  let lastError: unknown;

  for (const endpoint of endpoints) {
    const client = new S3Client({
      region: "auto",
      endpoint,
      credentials: {
        accessKeyId: readEnv("R2_ACCESS_KEY_ID"),
        secretAccessKey: readEnv("R2_SECRET_ACCESS_KEY"),
      },
    });

    try {
      await client.send(new PutObjectCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
        Body: input.body,
        ContentType: input.contentType,
        Metadata: input.metadata,
        // Every process document is create-once, including ordinary attachments.
        ...(isCreateOnlyDocumentBucket(input.bucket) ? { IfNoneMatch: "*" } : {}),
      }));
      if (input.metadata?.sha256 && input.objectKey.includes("/dam-originals/")) {
        // A successful PUT alone does not prove the archive was durably stored.
        // HEAD + GET + actual bytes/hash are mandatory before returning HTTP 200.
        await assertStoredDamOriginal(client, {
          bucket: input.bucket, objectKey: input.objectKey,
          expectedSha256: input.metadata.sha256, expectedBytes: input.body.length,
        });
      } else if (isCreateOnlyDocumentBucket(input.bucket)) {
        // Verify persisted bytes, not merely object metadata.
        await assertStoredDocumentBytes(client,{
          bucket:input.bucket,objectKey:input.objectKey,
          expectedSha256:createHash("sha256").update(input.body).digest("hex"),
          expectedBytes:input.body.length,contentType:input.contentType,
          maxBytes:MAX_R2_UPLOAD_REQUEST_BYTES,requirePdf:input.contentType.toLowerCase()==="application/pdf",
        });
      }
      return;
    } catch (error) {
      if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 412 &&
          await verifyExistingDamOriginal(client, input)) return;
      lastError = error;
      if (!isR2CredentialError(error)) throw error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Falha de autenticação no armazenamento R2.");
}

export function isR2AuthRequired() {
  // A preview can share cloud credentials with production. NEVER let a
  // legacy QA flag bypass authentication on a deployed environment.
  // Local development may explicitly opt out using R2_REQUIRE_AUTH=false.
  const deployedEnvironment = readEnv("VERCEL_ENV").toLowerCase();
  if (deployedEnvironment === "production" || deployedEnvironment === "preview") return true;
  return readEnv("R2_REQUIRE_AUTH").toLowerCase() !== "false";
}

function readBearer(req: Req) {
  const raw = req.headers.authorization || "";
  const match = /^Bearer\s+(.+)$/i.exec(raw);
  return match?.[1]?.trim() || "";
}

function extractMunicipalityId(objectKey: string) {
  const match = /^municipalities\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\//i.exec(objectKey);
  return match?.[1] || "";
}

async function callDataApiRpc(req: Req, fn: string, body: Record<string, unknown>) {
  const token = readBearer(req);
  if (!token) {
    return { ok: false as const, status: 401, payload: null, error: "Autenticação necessária." };
  }

  try {
    const response = await fetch(`${getDataApiUrl()}/rpc/${fn}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);
    return {
      ok: response.ok,
      status: response.status,
      payload,
      error:
        payload && typeof payload === "object" && "message" in (payload as Record<string, unknown>)
          ? String((payload as Record<string, unknown>).message || "")
          : "",
    } as const;
  } catch {
    return { ok: false as const, status: 503, payload: null, error: "Validação contratual indisponível." };
  }
}

async function requireAuthenticatedProfile(req: Req, force = false) {
  if (!force && !isR2AuthRequired()) {
    return { ok: true as const, profileId: null as string | null };
  }

  const token = readBearer(req);
  if (!token) {
    return { ok: false as const, status: 401, error: "Autenticação necessária." };
  }

  const dataApiUrl = getDataApiUrl();

  try {
    const response = await fetch(`${dataApiUrl}/rpc/current_profile_id`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: "{}",
    });

    const payload = await response.json().catch(() => null);
    const profileId =
      typeof payload === "string"
        ? payload
        : payload && typeof payload === "object"
          ? ((payload as Record<string, unknown>).id ||
             (payload as Record<string, unknown>).profile_id ||
             null)
          : null;

    if (!response.ok || !profileId) {
      return { ok: false as const, status: 401, error: "Sessão inválida ou expirada." };
    }

    return { ok: true as const, profileId: String(profileId) };
  } catch {
    return { ok: false as const, status: 503, error: "Validação de autenticação indisponível." };
  }
}

function resolveRequestedBucket(value: string) {
  const logos = readEnv("R2_BUCKET_LOGOS") || "sigapro-logos";
  const documents = readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos";

  if (value === "process-documents") return documents;
  if (value === "institutional-branding" || value === "profile-assets") return logos;
  if (value === documents || value === logos) return value;
  return "";
}

const PROFILE_AVATAR_PATH =
  /^(?:platform|municipalities\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/profiles\/avatars\/([a-zA-Z0-9_-]+)\/([a-zA-Z0-9._-]+)$/i;
const AVATAR_BYTES_MAX = 12 * 1024 * 1024;

/**
 * An authenticated municipality membership does not permit overwriting a
 * different user's profile photo. Master avatars also require self-ownership.
 */
export function profileAvatarUploadAuthorized(
  requestedBucket: string,
  resolvedBucket: string,
  objectKey: string,
  profileId: string | null,
): boolean {
  const logosBucket = readEnv("R2_BUCKET_LOGOS") || "sigapro-logos";
  const match = PROFILE_AVATAR_PATH.exec(objectKey);
  return resolvedBucket === logosBucket &&
    match !== null &&
    typeof profileId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(profileId) &&
    match[1].toLowerCase() === profileId.toLowerCase() &&
    /\.(?:png|jpe?g|gif|webp|avif)$/i.test(match[2]) &&
    (requestedBucket === "profile-assets" ||
      requestedBucket === "institutional-branding" ||
      requestedBucket === logosBucket);
}

export function avatarUploadContentIsValid(
  contentType: unknown,
  bytes: Buffer,
): boolean {
  if (!bytes.length || bytes.length > AVATAR_BYTES_MAX) return false;
  const claimed = typeof contentType === "string" ? contentType.trim().toLowerCase() : "";
  return safeAvatarMime(bytes) === claimed;
}

/**
 * Uploading your own avatar is NOT a municipal settings operation.
 * Keep active-contract and storage-quota enforcement, but only institutional
 * branding needs the "Configurações" module entitlement.
 */
export function getR2UploadEntitlement(
  bucket: string,
  bytes: number,
  avatarUpload: boolean,
): { capability: "storage_bytes" | "module:Configurações"; increment: number } {
  const documentBucket = readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos";
  if (bucket === documentBucket || avatarUpload)
    return { capability: "storage_bytes", increment: bytes };
  return { capability: "module:Configurações", increment: 0 };
}

export function buildPublicUrl(bucket: string, objectKey: string) {
  // A configured public CDN for logos/legislation does not authorize publishing
  // payment originals, signed technical reports or private process attachments.
  const documentsBucket = readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos";
  // No public CDN URL for user avatars sharing the branding bucket.
  if (/\/profiles\/avatars\//i.test(objectKey)) return "";
  const publicLegalKey =
    /^municipalities\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/legislation(?:[-/]|$)/i.test(objectKey);
  if (bucket === documentsBucket && !publicLegalKey) return "";

  const base = readEnv("R2_PUBLIC_BASE_URL");
  if (base) return `${base.replace(/\/+$/, "")}/${objectKey.replace(/^\/+/, "")}`;

  // Without a public host, persist only the key and authorize a signed GET.
  return "";
}

function setCors(res: Res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function json(res: Res, status: number, body: unknown) {
  setCors(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

// Base64 increases payload by ~33%; keep below Vercel's ~4.5 MB request ceiling.
const MAX_R2_UPLOAD_REQUEST_BYTES = 4 * 1024 * 1024;

export function validateR2UploadJson(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("R2_BODY_INVALID");
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > MAX_R2_UPLOAD_REQUEST_BYTES)
    throw new Error("R2_BODY_LIMIT");
  return value as Record<string, unknown>;
}

async function readJsonBody(req: Req): Promise<Record<string, unknown>> {
  if (req.body !== undefined) return validateR2UploadJson(req.body);
  const chunks: Buffer[] = [];
  let count = 0;
  for await (const part of req) {
    const data = Buffer.from(part as Uint8Array);
    count += data.byteLength;
    if (count > MAX_R2_UPLOAD_REQUEST_BYTES) throw new Error("R2_BODY_LIMIT");
    chunks.push(data);
  }
  try {
    return validateR2UploadJson(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch (error) {
    if (error instanceof Error && error.message === "R2_BODY_LIMIT") throw error;
    throw new Error("R2_BODY_INVALID");
  }
}

export default async function handler(req: Req, res: Res) {
  setCors(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    json(res, 405, { error: "Método não permitido" });
    return;
  }

  const auth = await requireAuthenticatedProfile(req);
  if (!auth.ok) {
    json(res, auth.status, { error: auth.error });
    return;
  }

  let conflictObjectKey = "";
  try {
    const endpoint = resolveR2Endpoint();
    const accessKeyId = readEnv("R2_ACCESS_KEY_ID");
    const secretAccessKey = readEnv("R2_SECRET_ACCESS_KEY");
    const envOk = Boolean(endpoint && accessKeyId && secretAccessKey);

    const body = (await readJsonBody(req)) as {
      bucket?: unknown;
      objectKey?: unknown;
      contentType?: unknown;
      fileName?: unknown;
      base64?: unknown;
    };

    const {
      bucket: requestedBucket,
      objectKey,
      contentType,
      base64,
      fileName,
    } = body ?? {};
    const bucket =
      typeof requestedBucket === "string"
        ? resolveRequestedBucket(requestedBucket)
        : "";

    if (!bucket) {
      json(res, 400, { error: "Bucket inválido." });
      return;
    }

    if (typeof objectKey !== "string" || !objectKey) {
      json(res, 400, { error: "Chave do objeto inválida." });
      return;
    }

    if (typeof base64 !== "string" || !base64) {
      json(res, 400, { error: "Arquivo inválido." });
      return;
    }

    if(/\/(?:communication-pdfs|service-pdfs)\//i.test(objectKey)){json(res,403,{error:"Use a área protegida de anexos da comunicação."});return;}
    conflictObjectKey = objectKey;
    const municipalityId = extractMunicipalityId(objectKey);
    // Require a real profile identity for every avatar upload, regardless
    // of legacy QA's general R2_REQUIRE_AUTH setting or bucket alias.
    const avatarUpload =
      requestedBucket === "profile-assets" ||
      /\/profiles\/avatars\//i.test(objectKey);
    if (avatarUpload) {
      const avatarIdentity = auth.profileId
        ? auth
        : await requireAuthenticatedProfile(req, true);
      if (!avatarIdentity.ok) {
        json(res, avatarIdentity.status, { error: avatarIdentity.error });
        return;
      }
      if (!profileAvatarUploadAuthorized(
        String(requestedBucket), bucket, objectKey, avatarIdentity.profileId,
      )) {
        json(res, 403, { error: "A foto de perfil só pode ser enviada pelo próprio usuário." });
        return;
      }
    }

    const buffer = Buffer.from(base64, "base64");
    // Hash the bytes actually received by the server, never a filename or URL.
    const receivedSha256 = createHash("sha256").update(buffer).digest("hex");
    if (avatarUpload && !avatarUploadContentIsValid(contentType, buffer)) {
      json(res, 415, {
        error: "Foto inválida. Envie PNG, JPEG, GIF, WebP ou AVIF de até 12 MB.",
      });
      return;
    }
    // Tenantless/legacy keys are never writable by ordinary municipal accounts.
    // This also prevents malformed municipality paths from bypassing tenant checks.
    if (!municipalityId) {
      const platformPermission = await callDataApiRpc(req, "is_master", {});
      if (!platformPermission.ok || platformPermission.payload !== true) {
        json(res, platformPermission.status === 401 ? 401 : 403, {
          error: "Somente o administrador geral pode enviar arquivos sem identificação municipal.",
        });
        return;
      }
    }
    // A municipality-admin or Master may consult a process but must not
    // silently modify its files through the generic upload API.
    // Official DAM originals and municipal legislation have separate gates.
    if (bucket === (readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos") &&
        /^municipalities\/[a-f0-9-]{36}\/(?:protocols|habite-se|attachments|analysis|documents|comunique-se|qa-arquitetura)(?:\/|$)/i.test(objectKey)) {
      const permission = await authorizeProcessAttachmentWrite(req, objectKey);
      if (permission.ok === false) {
        json(res, permission.status, {
          code: permission.code,
          error: "Este perfil não está autorizado a modificar anexos do processo.",
        });
        return;
      }
    }
    let damOriginalMetadata: Record<string, string> | undefined;
    if (objectKey.includes("/dam-originals/")) {
      if (contentType !== "application/pdf" || buffer.byteLength > 25 * 1024 * 1024) {
        json(res, 400, { error: "O original DAM deve ser um PDF de até 25 MB." }); return;
      }
      const match = /^municipalities\/([a-f0-9-]{36})\/processes\/([a-f0-9-]{36})\/dam-originals\/([a-f0-9-]{36})\/([a-f0-9]{64})\.pdf$/.exec(objectKey);
      if (!match || buffer.subarray(0, 5).toString() !== "%PDF-" || createHash("sha256").update(buffer).digest("hex") !== match[4]) {
        json(res, 400, { error: "PDF original ou hash inválido." }); return;
      }
      const allowed = await callDataApiRpc(req, "authorize_payment_guide_original_upload_v2", {
        _guide_id: match[3], _municipality_id: match[1], _process_id: match[2],
      });
      if (!allowed.ok || allowed.payload !== true) {
        json(res, 403, { error: "Guia não permite arquivamento do PDF original." }); return;
      }
      damOriginalMetadata = { municipality: match[1], process: match[2], guide: match[3], sha256: match[4] };
    }
    const municipalTarget = municipalityId
      ? await resolveMunicipalDocumentTarget(req, municipalityId, bucket, objectKey)
      : null;

    // Base64 uploads of small legal PDFs must match the signed-upload policy.
    const isLegalDocumentUpload = municipalityId &&
      bucket === (readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos") &&
      /^municipalities\/[0-9a-f-]{36}\/legislation-(?:plano-diretor|uso-solo|zoneamento|leis-complementares|registry)\//i.test(objectKey);
    if (isLegalDocumentUpload) {
      if (contentType !== "application/pdf" || buffer.subarray(0, 5).toString() !== "%PDF-") {
        json(res, 400, { error: "Somente PDFs oficiais podem integrar o acervo legal." });
        return;
      }
      const grant = await callDataApiRpc(req, "can_manage_urban_legislation_registry_v1", {
        _municipality_id: municipalityId,
      });
      if (!grant.ok) {
        const missing = grant.status === 404 ||
          /PGRST202|schema cache|could not find|does not exist/i.test(grant.error);
        json(res, missing ? 503 : grant.status === 403 ? 403 : 503, {
          code: missing ? "LEGAL_AUTH_SCHEMA_MISSING" : "LEGAL_AUTH_UNAVAILABLE",
          error: missing
            ? "A autorização de legislação não está instalada no banco deste ambiente de homologação."
            : "A autorização de legislação da Prefeitura não pôde ser verificada.",
        });
        return;
      }
      if (grant.payload !== true && grant.payload !== "true") {
        json(res, 403, {
          code: "LEGAL_ROLE_DENIED",
          error: "Esta conta não está autorizada a cadastrar legislação nesta Prefeitura.",
        });
        return;
      }
    }

    if (municipalityId) {
      const accessCheck = await callDataApiRpc(req, "has_tenant_access", {
        target_tenant: municipalityId,
      });
      const hasTenantAccess =
        accessCheck.ok &&
        (accessCheck.payload === true ||
          accessCheck.payload === "true" ||
          (accessCheck.payload &&
            typeof accessCheck.payload === "object" &&
            Boolean((accessCheck.payload as Record<string, unknown>).has_tenant_access)));

      if (!hasTenantAccess) {
        json(res, accessCheck.status === 401 ? 401 : 403, {
          error: "Sem acesso ao armazenamento desta Prefeitura.",
        });
        return;
      }

      // Municipal crests and headers are controlled by the municipality administration.
      const brandingWrite = bucket === (readEnv("R2_BUCKET_LOGOS") || "sigapro-logos") &&
        /^municipalities\/[0-9a-f-]{36}\/branding(?:\/|$)/i.test(objectKey);
      if (brandingWrite) {
        const admin = await callDataApiRpc(req, "is_municipality_admin", {});
        if (!admin.ok || admin.payload !== true) {
          const master = await callDataApiRpc(req, "is_master", {});
          if (!master.ok || master.payload !== true) {
            json(res, 403, { error: "Somente a administração municipal pode alterar a identidade institucional." });
            return;
          }
        }
      }
      const documentBucket = readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos";
      // Quando a Prefeitura usa armazenamento próprio, os bytes deixam de consumir
      // a franquia física do R2 do SIGAPRO. As demais regras contratuais continuam.
      if (!municipalTarget || municipalTarget.config?.provider !== "s3_compatible" || bucket !== documentBucket) {
        const { capability, increment } =
          getR2UploadEntitlement(bucket, buffer.byteLength, avatarUpload);
        const entitlement = await callDataApiRpc(req, "assert_municipality_entitlement_v1", {
          _municipality_id: municipalityId,
          _capability: capability,
          _increment: increment,
        });

        if (!entitlement.ok) {
          json(res, 409, {
            error:
              entitlement.error ||
              (capability === "storage_bytes"
                ? "O envio excede o limite de armazenamento contratado."
                : "O plano desta Prefeitura não permite alterar arquivos institucionais."),
          });
          return;
        }
      }
    }

    const resolvedContentType =
      typeof contentType === "string" && contentType
        ? contentType
        : "application/octet-stream";

    if (municipalTarget) {
      await municipalTarget.client.send(new PutObjectCommand({
        Bucket: municipalTarget.bucket,
        Key: municipalTarget.objectKey,
        Body: buffer,
        ContentType: resolvedContentType,
        Metadata: bucket === (readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos")
          ? { ...damOriginalMetadata, sha256: receivedSha256 } : damOriginalMetadata,
        // Municipal S3 must preserve old document revisions as well.
        ...(isCreateOnlyDocumentBucket(bucket) ? { IfNoneMatch: "*" } : {}),
      })).catch(async (error) => {
        if (error?.$metadata?.httpStatusCode === 412 && damOriginalMetadata) {
          // The BYOS physical key may include a protected municipal base path.
          await assertStoredDamOriginal(municipalTarget.client, {
            bucket: municipalTarget.bucket, objectKey: municipalTarget.objectKey,
            logicalObjectKey: objectKey,
            expectedSha256: damOriginalMetadata.sha256, expectedBytes: buffer.length,
          });
          return;
        }
        throw error;
      });
      if (damOriginalMetadata) {
        await assertStoredDamOriginal(municipalTarget.client, {
          bucket: municipalTarget.bucket, objectKey: municipalTarget.objectKey,
          logicalObjectKey: objectKey,
          expectedSha256: damOriginalMetadata.sha256, expectedBytes: buffer.length,
        });
      } else if (isCreateOnlyDocumentBucket(bucket)) {
        await assertStoredDocumentBytes(municipalTarget.client,{
          bucket:municipalTarget.bucket,objectKey:municipalTarget.objectKey,
          expectedSha256:receivedSha256,expectedBytes:buffer.length,contentType:resolvedContentType,
          maxBytes:MAX_R2_UPLOAD_REQUEST_BYTES,requirePdf:resolvedContentType.toLowerCase()==="application/pdf",
        });
      }

      json(res, 200, {
        bucket: requestedBucket,
        resolvedBucket: bucket,
        objectKey,
        publicUrl: "",
        storageProvider: "municipal_s3",
        sha256: receivedSha256,
        fileSizeBytes: buffer.length,
      });
      return;
    }

    if (!envOk) {
      throw new Error("Variáveis R2 ausentes no ambiente.");
    }

    await putR2ObjectWithFallback({
      bucket,
      objectKey,
      body: buffer,
      contentType: resolvedContentType,
      metadata: bucket === (readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos")
        ? { ...damOriginalMetadata, sha256: receivedSha256 } : damOriginalMetadata,
    });

    json(res, 200, {
      bucket: requestedBucket,
      resolvedBucket: bucket,
      objectKey,
      publicUrl: buildPublicUrl(bucket, objectKey),
      storageProvider: "sigapro_r2",
      sha256: receivedSha256,
      fileSizeBytes: buffer.length,
    });
  } catch (error) {
    // Conditional write conflicts must never overwrite signed originals.
    const writeStatus = (error as { $metadata?: { httpStatusCode?: number } } | null)?.$metadata?.httpStatusCode;
    if (writeStatus === 412) {
      if (conflictObjectKey.includes("/analysis-signed-fiches/") || conflictObjectKey.includes("/dam-originals/")) {
        json(res, 409, { error: "Este PDF assinado ou original já existe e não pode ser substituído.", code: "SIGNED_PDF_IMMUTABLE" });
      } else {
        json(res, 409, { error: "Documento já armazenado. Envie uma nova versão com outra referência.", code: "DOCUMENT_ALREADY_EXISTS" });
      }
      return;
    }
    const errorCode = error instanceof Error ? error.message : "";
    if (errorCode === "R2_BODY_LIMIT") {
      json(res, 413, { error: "Envio maior que o limite permitido. Use o fluxo de arquivo grande.", code: "R2_BODY_LIMIT" });
      return;
    }
    if (errorCode === "R2_BODY_INVALID") {
      json(res, 400, { error: "Corpo da solicitação inválido.", code: "R2_BODY_INVALID" });
      return;
    }
    const signatureMismatch = isR2CredentialError(error);
    // Never include raw S3/AWS errors, signed URLs, filenames, object keys or
    // provider endpoint details in public responses and operational logs.
    console.warn("[SIGAPRO][R2] upload_failed", {
      code: signatureMismatch ? "R2_SIGNATURE_MISMATCH" : "R2_UNAVAILABLE",
    });
    json(res, 503, {
      error: signatureMismatch
        ? "O armazenamento de arquivos está temporariamente indisponível por autenticação."
        : "Não foi possível completar o envio ao armazenamento. Tente novamente.",
      code: signatureMismatch ? "R2_SIGNATURE_MISMATCH" : "R2_UNAVAILABLE",
    });
  }
}
