import { createHmac } from "node:crypto";
import { S3Client } from "@aws-sdk/client-s3";
import { assertStoredDocumentBytes } from "../document-storage-integrity.js";
import { getR2EndpointCandidates } from "../r2-runtime.js";
import { isSafeR2ObjectKey } from "../r2-object-key-validation.js";
import { isEligiblePrivateR2Document, authorizePrivateR2DocumentRead, type PrivateR2DocumentRow } from "./r2-sign-get.js";
import { callDataApiRpc, getDataApiUrl, readBearer, readEnv, resolveMunicipalDocumentTarget, type ApiReq } from "../municipal-storage.js";

type Res = import("http").ServerResponse;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 100 * 1024 * 1024;
type Row = PrivateR2DocumentRow & { file_hash?: string; file_size_bytes?: number | string; mime_type?: string };
function json(res: Res, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "private, no-store");
  res.end(JSON.stringify(data));
}
export function makeDocumentReviewMac(root: string, fields: string[]) {
  if (!/^[a-f0-9]{64}$/.test(root)) throw Error("DOCUMENT_REVIEW_PROOF_UNAVAILABLE");
  const domain = createHmac("sha256", Buffer.from(root, "hex")).update("sigapro-document-review-domain-v170").digest();
  return createHmac("sha256", domain).update(["sigapro-document-review-v170", ...fields].join("\n")).digest("hex");
}
export default async function handler(req: ApiReq, res: Res) {
  if (req.method !== "POST") return json(res, 405, { error: "Método não permitido." });
  const token = readBearer(req);
  if (!token) return json(res, 401, { error: "Entre novamente no SIGAPRO." });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const id = typeof body?.documentId === "string" ? body.documentId.toLowerCase() : "";
    if (!UUID.test(id)) return json(res, 400, { error: "Documento inválido." });
    const identity = await callDataApiRpc<{ profile_id?: string; account_status?: string }>(req, "get_current_profile_context", {});
    const actor = String(identity.payload?.profile_id || "").toLowerCase();
    if (!identity.ok || !UUID.test(actor) || identity.payload?.account_status !== "active") return json(res, 403, { error: "Perfil não autorizado." });
    const query = new URLSearchParams({id: "eq."+id, select: "id,process_id,municipality_id,tenant_id,file_path,version,is_valid,invalidated_at,file_hash,file_size_bytes,mime_type",limit:"2"});
    const response = await fetch(getDataApiUrl()+"/process_documents?"+query, {headers:{Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
    if (!response.ok) return json(res, 403, {error:"Documento não autorizado."});
    const rows = await response.json();
    const d: Row | undefined = Array.isArray(rows) && rows.length === 1 ? rows[0] : undefined;
    const key = String(d?.file_path || ""), tenant = String(d?.municipality_id || d?.tenant_id || "").toLowerCase();
    if (!d || !isSafeR2ObjectKey(key) || !isEligiblePrivateR2Document(d,key,tenant) || !key.startsWith("municipalities/"+tenant+"/")) return json(res,403,{error:"Documento vigente não autorizado."});
    const authorization = await authorizePrivateR2DocumentRead(req,key,tenant);
    if (authorization.ok === false) return json(res,authorization.status,{error:authorization.error});
    const write = await callDataApiRpc<boolean>(req,"can_write_process_analysis",{_process_id:d.process_id});
    if (!write.ok || write.payload !== true) return json(res,403,{error:"Perfil técnico não autorizado."});
    const hash = String(d.file_hash || "").toLowerCase(), size = Number(d.file_size_bytes), mime = String(d.mime_type || "");
    if (!/^[a-f0-9]{64}$/.test(hash) || !Number.isSafeInteger(size) || size<1 || size>MAX_BYTES || !mime) return json(res,409,{error:"Metadados de integridade do documento indisponíveis."});
    const bucket = readEnv("R2_BUCKET_DOCUMENTOS") || "sigapro-documentos";
    const owned = await resolveMunicipalDocumentTarget(req,tenant,bucket,key);
    const sources = owned ? [{client:owned.client,bucket:owned.bucket,key:owned.objectKey}] : getR2EndpointCandidates().map(endpoint=>({client:new S3Client({region:"auto",endpoint,credentials:{accessKeyId:readEnv("R2_ACCESS_KEY_ID"),secretAccessKey:readEnv("R2_SECRET_ACCESS_KEY")}}),bucket,key}));
    let verified = false;
    try {
      for (const source of sources) {
        try {
          await assertStoredDocumentBytes(source.client,{bucket:source.bucket,objectKey:source.key,expectedSha256:hash,expectedBytes:size,contentType:mime,maxBytes:MAX_BYTES,requirePdf:mime.toLowerCase()==="application/pdf"});
          verified=true; break;
        } catch (error) {
          // Only an absent object may move to a configured fallback. Never ignore integrity failures.
          const status=(error as {$metadata?:{httpStatusCode?:number}})?.$metadata?.httpStatusCode;
          if (owned || status !== 404) throw error;
        }
      }
    } finally { for (const source of sources) source.client.destroy(); }
    if (!verified) return json(res,409,{error:"Arquivo não localizado para verificar a integridade."});
    const epoch = String(Math.floor(Date.now()/1000));
    const mac = makeDocumentReviewMac(readEnv("SIGAPRO_BANK_CHARGE_SIGNING_SECRET"),[actor,id,String(d.version),key,hash,String(size),epoch]);
    const result = await callDataApiRpc(req,"review_process_document_verified_v170",{_document_id:id,_epoch:epoch,_mac:mac});
    if (!result.ok) return json(res,result.status>=500?503:403,{error:"A aprovação não foi autorizada ou a versão foi alterada."});
    return json(res,200,result.payload);
  } catch (error) {
    const code=error instanceof Error?error.message:"";
    return json(res,code.startsWith("DOCUMENT_STORAGE_")?409:503,{error:code.startsWith("DOCUMENT_STORAGE_")?"Integridade do arquivo divergente; regularize a versão antes de aprovar.":"Verificação de integridade indisponível; nenhuma aprovação confirmada."});
  }
}
