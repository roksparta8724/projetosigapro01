import { createHash, randomBytes } from "node:crypto";
import {getDataApiUrl as getScopedDataApiUrl} from "../server/municipal-storage.js";

type ApiReq = import("http").IncomingMessage & { method?: string; body?: unknown };
type Res = import("http").ServerResponse;

const VALIDATED_NEON_AUTH_URL =
  "https://ep-blue-cloud-b4hhgb4t.neonauth.c-6.us-east-2.aws.neon.tech/sigapro_migration_stage_20260923/auth";
const VALIDATED_NEON_DATA_API_URL =
  "https://ep-blue-cloud-b4hhgb4t.apirest.c-6.us-east-2.aws.neon.tech/sigapro_migration_stage_20260923/rest/v1";

// Somente o hash SHA-256 fica no código/banco. A chave real permanece exclusivamente no Vercel.
const EXPECTED_SIGNATURE_SECRET_HASH =
  "b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd";

type ArtifactContext = {
  auth_subject?: string;
  profile_id?: string;
  user_id?: string;
  email?: string;
  name?: string;
  role?: string;
  title?: string;
  registration?: string | null;
  signer_slot?: string;
  process_id?: string;
  tenant_id?: string;
  municipality_id?: string | null;
};

function readEnv(key: string) {
  const raw = process.env[key];
  if (!raw) return "";
  return String(raw).replace(/^['"]|['"]$/g, "").trim();
}

function readBearer(req: ApiReq) {
  const raw = String(req.headers.authorization || "");
  return /^Bearer\s+(.+)$/i.exec(raw)?.[1]?.trim() || "";
}

function getDataApiUrl() {
  if(process.env.VERCEL_ENV==="production")return VALIDATED_NEON_DATA_API_URL;
  return getScopedDataApiUrl();
}

function getNeonAuthUrl() {
  if(process.env.VERCEL_ENV==="production")return VALIDATED_NEON_AUTH_URL;
  const data=new URL(getDataApiUrl());
  const configured=process.env.VERCEL_ENV==="preview"||readEnv("VITE_SIGAPRO_NEON_ISOLATED")==="true"
   ?readEnv("VITE_NEON_AUTH_URL"):data.href===VALIDATED_NEON_DATA_API_URL
     ?VALIDATED_NEON_AUTH_URL:readEnv("NEON_AUTH_URL")||readEnv("VITE_NEON_AUTH_URL");
  const auth=new URL(configured);
  const expectedHost=data.hostname.replace(".apirest.",".neonauth.");
  const expectedPath=data.pathname.replace(/\/rest\/v1\/?$/,"/auth");
  if(!data.hostname.includes(".apirest.")||expectedPath===data.pathname||auth.protocol!=="https:"||auth.hostname!==expectedHost||
     auth.pathname.replace(/\/$/,"")!==expectedPath||auth.username||auth.password||auth.port||auth.search||auth.hash||
     data.username||data.password||data.port||data.search||data.hash||data.protocol!=="https:")throw Error("Ambiente de assinatura não corresponde à conexão autenticada.");
  return auth.href.replace(/\/$/,"");
}

function normalizeErrorMessage(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  for (const key of ["message", "error_description", "detail", "details", "hint", "code"]) {
    const nested = normalizeErrorMessage(record[key]);
    if (nested) return nested;
  }
  return normalizeErrorMessage(record.error);
}

function json(res: Res, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(JSON.stringify(body));
}

function fail(
  res: Res,
  status: number,
  stage: string,
  code: string,
  error: unknown,
  fallback: string,
) {
  json(res, status, {
    ok: false,
    error: normalizeErrorMessage(error) || fallback,
    stage,
    code,
  });
}

async function readJsonBody(req: ApiReq) {
  if (req.body && typeof req.body === "object") {
    return req.body as Record<string, unknown>;
  }

  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      throw new Error("Requisição inválida.");
    }
  }

  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on("data", (chunk) => {
      const part = Buffer.from(chunk);
      total += part.length;
      if (total > 512 * 1024) {
        reject(new Error("Corpo da requisição excede o limite."));
        return;
      }
      chunks.push(part);
    });

    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        reject(new Error("Requisição inválida."));
      }
    });

    req.on("error", reject);
  });
}

function normalizeOrigin(req: ApiReq) {
  const host = String(req.headers.host || "").trim().toLowerCase();
  const originHeader = String(req.headers.origin || "").trim();

  const allowedHost =
    host === "sigapromunicipal.com.br" ||
    host === "www.sigapromunicipal.com.br" ||
    host.endsWith(".sigapromunicipal.com.br") ||
    host.endsWith(".vercel.app") ||
    host.startsWith("localhost:") ||
    host.startsWith("127.0.0.1:");

  if (!host || !allowedHost) return "";

  if (!originHeader) return "https://sigapromunicipal.com.br";

  try {
    const origin = new URL(originHeader);
    const originHost = origin.host.toLowerCase();
    const allowedOrigin =
      originHost === host ||
      originHost === "sigapromunicipal.com.br" ||
      originHost === "www.sigapromunicipal.com.br" ||
      originHost.endsWith(".sigapromunicipal.com.br") ||
      originHost.startsWith("localhost:") ||
      originHost.startsWith("127.0.0.1:");

    return allowedOrigin ? origin.origin : "";
  } catch {
    return "";
  }
}

function stableStringify(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;

  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

function extractClientIp(req: ApiReq) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const real = String(req.headers["x-real-ip"] || "").trim();
  return forwarded || real || req.socket?.remoteAddress || "";
}

function findReauthenticatedIdentity(payload: unknown) {
  const source = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const data = source.data && typeof source.data === "object" ? (source.data as Record<string, unknown>) : {};
  const session = source.session && typeof source.session === "object" ? (source.session as Record<string, unknown>) : {};
  const directUser = source.user && typeof source.user === "object" ? (source.user as Record<string, unknown>) : null;
  const dataUser = data.user && typeof data.user === "object" ? (data.user as Record<string, unknown>) : null;
  const sessionUser = session.user && typeof session.user === "object" ? (session.user as Record<string, unknown>) : null;
  const user = directUser || dataUser || sessionUser || {};

  return {
    id: String(user.id || source.userId || data.userId || "").trim(),
    email: String(user.email || source.email || data.email || "").trim().toLowerCase(),
  };
}

async function callDataApiRpc<T>(
  bearer: string,
  fn: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; payload: T | null; error: string }> {
  try {
    const response = await fetch(`${getDataApiUrl()}/rpc/${fn}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${bearer}`,
      },
      cache: "no-store",
      body: JSON.stringify(body),
    });

    const raw = await response.text();
    let payload: unknown = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    return {
      ok: response.ok,
      status: response.status,
      payload: payload as T | null,
      error: normalizeErrorMessage(payload) || (!response.ok ? raw.slice(0, 500) : ""),
    };
  } catch (error) {
    return {
      ok: false,
      status: 503,
      payload: null,
      error: error instanceof Error ? error.message : "Neon Data API indisponível.",
    };
  }
}

async function reauthenticateWithPassword(email: string, password: string) {
  try {
    const response = await fetch(`${getNeonAuthUrl()}/sign-in/email`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Origin: readEnv("E_SIGNATURE_AUTH_ORIGIN") || "https://sigapromunicipal.com.br",
        "Cache-Control": "no-store",
      },
      cache: "no-store",
      body: JSON.stringify({
        email,
        password,
        rememberMe: false,
      }),
    });

    const raw = await response.text();
    let payload: unknown = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    return {
      ok: response.ok,
      status: response.status,
      identity: findReauthenticatedIdentity(payload),
      error: normalizeErrorMessage(payload) || (!response.ok ? raw.slice(0, 500) : ""),
    };
  } catch (error) {
    return {
      ok: false,
      status: 503,
      identity: { id: "", email: "" },
      error: error instanceof Error ? error.message : "Neon Auth indisponível.",
    };
  }
}

function validateServerSecret() {
  const secret = readEnv("E_SIGNATURE_SERVER_SECRET");
  if (secret.length < 32) {
    return { ok: false as const, secret: "", error: "Chave de assinatura ausente." };
  }

  const fingerprint = createHash("sha256").update(secret, "utf8").digest("hex");
  if (fingerprint !== EXPECTED_SIGNATURE_SECRET_HASH) {
    return { ok: false as const, secret: "", error: "Chave de assinatura fora de sincronismo." };
  }

  return { ok: true as const, secret, error: "" };
}

export default async function handler(req: ApiReq, res: Res) {
  // Keep the Vercel Hobby function budget; sandbox is a separate, guarded handler.
  const route = new URL(req.url || "/", "https://sigapro.invalid");
  if (route.searchParams.get("action") === "certified-icp-configuration") {
    const { default: setup } = await import("../server/municipal-iti-config-http.js");
    return setup(req, res);
  }
  if (route.pathname === "/api/certified-icp-sandbox" || route.searchParams.get("action") === "certified-icp-sandbox") {
    const { default: certifiedSandbox } = await import("../server/certified-icp-sandbox-http.js");
    return certifiedSandbox(req, res);
  }
  if (route.searchParams.get("action")==="municipal-communication") {
    if(req.method!=="POST"){json(res,405,{ok:false,error:"Método não permitido."});return;}
    try{
      const bearer=readBearer(req), key=validateServerSecret();
      if(!bearer||!normalizeOrigin(req)){json(res,401,{ok:false,code:"COMM_SESSION",error:"Sessão não autorizada. Entre novamente."});return;}
      if(!key.ok){json(res,503,{ok:false,code:"COMM_CONFIGURATION",error:"Serviço de assinatura indisponível. A configuração segura precisa ser verificada."});return;}
      getNeonAuthUrl();
      const body=await readJsonBody(req);
      const municipalityId=typeof body.municipalityId==="string"?body.municipalityId:"";
      const documentId=typeof body.documentId==="string"?body.documentId:"";
      const password=typeof body.password==="string"?body.password:"";
      if(!/^[0-9a-f-]{36}$/i.test(municipalityId)||!/^[0-9a-f-]{36}$/i.test(documentId)||!password||password.length>512){json(res,400,{ok:false,error:"Informe a senha da sua conta e o documento."});return;}
      const identity=await callDataApiRpc<{auth_subject?:string;email?:string;profile_id?:string;municipality_id?:string}>(bearer,"get_current_profile_context",{});
      const c=identity.payload;
      if(!identity.ok||!c?.auth_subject||!c.email||c.municipality_id!==municipalityId){json(res,identity.status>=500?503:403,{ok:false,code:"COMM_IDENTITY",error:"Não foi possível confirmar sua identidade municipal."});return;}
      const detail=await callDataApiRpc<{canSign?:boolean;document?:{status?:string}}>(bearer,"municipal_ti_workspace_v1",{m:municipalityId,a:"doc_detail",payload:{id:documentId,folder:"comunicacoes"}});
      if(!detail.ok||detail.payload?.canSign!==true||detail.payload?.document?.status!=="draft"){json(res,detail.status>=500?503:403,{ok:false,code:"COMM_AUTHORIZATION",error:"Documento não autorizado para assinatura ou consulta indisponível. Confira o signatário e a situação."});return;}
      const confirmed=await reauthenticateWithPassword(c.email,password);
      if(!confirmed.ok||confirmed.identity.id!==c.auth_subject){const unavailable=confirmed.status>=500||confirmed.status===429;json(res,unavailable?503:401,{ok:false,code:unavailable?"COMM_AUTH_UNAVAILABLE":"COMM_PASSWORD",error:unavailable?"Autenticação temporariamente indisponível.":"Senha incorreta ou identidade divergente. Nada foi assinado."});return;}
      const signed=await callDataApiRpc<Record<string,unknown>>(bearer,"municipal_ti_workspace_v1",{m:municipalityId,a:"doc_sign",payload:{id:documentId,folder:"comunicacoes",consent:true,serverSecret:key.secret,reauthEpoch:String(Math.floor(Date.now()/1000)),authSubject:c.auth_subject}});
      if(!signed.ok||!signed.payload){json(res,signed.status>=500?503:409,{ok:false,code:"COMM_RECORD",error:"Gravação da assinatura não confirmada. Consulte o expediente antes de repetir."});return;}
      json(res,200,{ok:true,result:signed.payload});
    }catch{json(res,503,{ok:false,code:"COMM_UNAVAILABLE",error:"Serviço de assinatura temporariamente indisponível."});}
    return;
  }
  if (route.searchParams.get("action")==="municipal-case-manifestation") {
    if(req.method!=="POST"){json(res,405,{ok:false,code:"CASE_NOT_SIGNED",error:"Método não permitido."});return;}
    try{
      const bearer=readBearer(req), key=validateServerSecret();
      if(!bearer||!normalizeOrigin(req)){json(res,401,{ok:false,code:"CASE_NOT_SIGNED",error:"Sessão não autorizada."});return;}
      if(!key.ok){json(res,503,{ok:false,code:"CASE_NOT_SIGNED",error:"Serviço de assinatura indisponível."});return;}
      getNeonAuthUrl();
      const body=await readJsonBody(req);
      const m=typeof body.municipalityId==="string"?body.municipalityId:"";
      const caseId=typeof body.caseId==="string"?body.caseId:"";
      const module=typeof body.module==="string"?body.module:"";
      const clientKey=typeof body.clientKey==="string"?body.clientKey:"";
      const subject=typeof body.subject==="string"?body.subject.trim():"";
      const text=typeof body.body==="string"?body.body.trim():"";
      const password=typeof body.password==="string"?body.password:"";
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if(!uuid.test(m)||!uuid.test(caseId)||!uuid.test(clientKey)||!["servicos","licencas","reurb"].includes(module)||subject.length<3||subject.length>200||text.length<5||text.length>10000||!password||password.length>512||body.consent!==true){json(res,400,{ok:false,code:"CASE_NOT_SIGNED",error:"Confira o expediente, o assunto, o conteúdo e a confirmação de assinatura."});return;}
      const identity=await callDataApiRpc<{auth_subject?:string;email?:string;municipality_id?:string}>(bearer,"get_current_profile_context",{});
      const c=identity.payload;
      if(!identity.ok||!c?.auth_subject||!c.email||c.municipality_id!==m){json(res,identity.status>=500?503:403,{ok:false,code:"CASE_NOT_SIGNED",error:"Identidade municipal não confirmada."});return;}
      const detail=await callDataApiRpc<{canSign?:boolean}>(bearer,"municipal_case_manifestation_v163",{m,a:"list",payload:{module,caseId}});
      if(!detail.ok||detail.payload?.canSign!==true){json(res,detail.status>=500?503:403,{ok:false,code:"CASE_NOT_SIGNED",error:"Assinatura não autorizada neste expediente."});return;}
      const confirmed=await reauthenticateWithPassword(c.email,password);
      if(!confirmed.ok||confirmed.identity.id!==c.auth_subject){const unavailable=confirmed.status>=500||confirmed.status===429;json(res,unavailable?503:401,{ok:false,code:"CASE_NOT_SIGNED",error:unavailable?"Autenticação temporariamente indisponível.":"Senha incorreta ou identidade divergente. Nada foi assinado."});return;}
      const signed=await callDataApiRpc<Record<string,unknown>>(bearer,"municipal_case_manifestation_v163",{m,a:"sign",payload:{module,caseId,clientKey,subject,body:text,consent:true,serverSecret:key.secret,reauthEpoch:String(Math.floor(Date.now()/1000)),authSubject:c.auth_subject}});
      if(!signed.ok||!signed.payload){json(res,signed.status>=500?503:409,{ok:false,error:"Gravação não confirmada. Confira o histórico antes de repetir."});return;}
      json(res,200,{ok:true,result:signed.payload});
    }catch{json(res,503,{ok:false,error:"Serviço de assinatura temporariamente indisponível."});}
    return;
  }
  if(route.searchParams.get("action")==="municipal-reurb-copy"){
    if(req.method!=="POST"){json(res,405,{ok:false,error:"Método não permitido."});return;}
    try{
      const bearer=readBearer(req),key=validateServerSecret();
      if(!bearer||!normalizeOrigin(req)||!key.ok){json(res,403,{ok:false,error:"Acesso não confirmado."});return;}
      const {municipalityId:m,documentId:id,receiptId}=await readJsonBody(req);
      const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
      if(![m,id,receiptId].every(v=>typeof v==="string"&&uuid.test(v))||typeof m!=="string"||typeof receiptId!=="string"){
        json(res,400,{ok:false,error:"Identificação da CRF inválida."});return;
      }
      const base={m,a:"crf_copy_v226",payload:{id,receiptId,serverSecret:key.secret}};
      type CopySource={evidence:import("../server/reurb-signed-copy.js").CrfEvidence;attachmentId:string;objectKey:string;bytes:number};
      const record=await callDataApiRpc<CopySource>(bearer,"municipal_reurb_v157",base);
      const data=record.payload;
      if(!record.ok||!data?.evidence||!uuid.test(data.attachmentId)||
         data.objectKey!=="municipalities/"+m+"/service-pdfs/"+id+"/"+data.attachmentId+".pdf"||
         data.evidence.verification_code!=="CR"+receiptId.replace(/-/g,"").toUpperCase()||
         !Number.isSafeInteger(data.bytes)||data.bytes<6||data.bytes>3000000){
        json(res,403,{ok:false,error:"A via assinada não está disponível para este expediente ou perfil."});return;
      }
      const {resolveServicePdfTarget}=await import("../server/municipal-license-storage.js");
      const {assertStoredDocumentBytes}=await import("../server/document-storage-integrity.js");
      const {renderCrfCopy}=await import("../server/reurb-signed-copy.js");
      const target=await resolveServicePdfTarget(req,m,data.objectKey);
      const chunks:Buffer[]=[];
      try{
        await assertStoredDocumentBytes(target.client,{bucket:target.bucket,objectKey:target.objectKey,expectedSha256:data.evidence.pdf_sha256,
          expectedBytes:data.bytes,contentType:"application/pdf",maxBytes:3000000,requirePdf:true,collect:chunk=>chunks.push(chunk)});
      }finally{target.client.destroy();}
      const qa=process.env.VERCEL_ENV!=="production";
      const origin=qa&&process.env.VERCEL_GIT_COMMIT_REF==="fix/homologacao-geral-sei-dashboard-bank-20261113"
        ?"https://projetosigapro01-git-fix-homolog-53807b-roksparta8724s-projects.vercel.app"
        :qa?normalizeOrigin(req):"https://sigapromunicipal.com.br";
      const bytes=await renderCrfCopy(Buffer.concat(chunks),data.evidence,origin,qa);
      const copyHash=createHash("sha256").update(bytes).digest("hex");
      const registered=await callDataApiRpc<{ok:boolean}>(bearer,"municipal_reurb_v157",{...base,payload:{...base.payload,
        originalHash:data.evidence.pdf_sha256,recordHash:data.evidence.artifact_hash,copyHash}});
      if(!registered.ok||!registered.payload?.ok)throw Error("CRF_COPY_NOT_CONFIRMED");
      res.statusCode=200;
      res.setHeader("Content-Type","application/pdf");
      res.setHeader("Cache-Control","private, no-store");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Content-Disposition","attachment; filename=CRF-"+receiptId+".pdf");
      res.setHeader("X-Sigapro-SHA256",copyHash);
      res.end(bytes);
    }catch{json(res,503,{ok:false,error:"Não foi possível gerar a via com assinatura. O original e o comprovante continuam disponíveis."});}
    return;
  }
  if (route.searchParams.get("action")==="municipal-reurb-crf") {
    if(req.method!=="POST"){json(res,405,{ok:false,error:"Método não permitido."});return;}
    try{
      const bearer=readBearer(req);
      if(!bearer||!normalizeOrigin(req)){json(res,401,{ok:false,error:"Sessão não autorizada."});return;}
      const body=await readJsonBody(req);
      const m=typeof body.municipalityId==="string"?body.municipalityId:"",id=typeof body.documentId==="string"?body.documentId:"";
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if(!uuid.test(m)||!uuid.test(id)){json(res,400,{ok:false,error:"Expediente inválido."});return;}
      const {attachmentId,documentHash,signatureMode,password,consent,note}=body;
      if(typeof attachmentId!=="string"||!uuid.test(attachmentId)||typeof documentHash!=="string"||!/^[a-f0-9]{64}$/.test(documentHash)
         ||typeof password!=="string"||!password||password.length>512||consent!==true||typeof note!=="string"||note.trim().length<5||note.length>3000
         ||(signatureMode!=="institutional"&&signatureMode!=="external")){
        json(res,400,{ok:false,error:"Confira a CRF, o fundamento, a modalidade e sua senha."});return;
      }
      const detail=await callDataApiRpc<{request?:{phase:string};canDecide?:boolean;attachments?:{id:string;sha256:string;document_kind:string}[]}>(bearer,"municipal_reurb_v157",{m,a:"detail",payload:{id}});
      if(!detail.ok||detail.payload?.canDecide!==true||detail.payload.request?.phase!=="aprovado"||
       !detail.payload.attachments?.some(d=>d.id===attachmentId&&d.document_kind==="crf"&&d.sha256===documentHash)){
        json(res,403,{ok:false,error:"CRF indisponível para assinatura nesta etapa ou perfil."});return;
      }
      const key=validateServerSecret();
      if(!key.ok){json(res,503,{ok:false,error:"Serviço de assinatura indisponível."});return;}
      getNeonAuthUrl();
      const identity=await callDataApiRpc<{auth_subject?:string;email?:string;profile_id?:string;municipality_id?:string}>(bearer,"get_current_profile_context",{});
      const c=identity.payload;
      if(!identity.ok||!c?.auth_subject||!c.email||c.municipality_id!==m){json(res,403,{ok:false,error:"Identidade municipal não confirmada."});return;}
      const confirmed=await reauthenticateWithPassword(c.email,password);
      if(!confirmed.ok||confirmed.identity.id!==c.auth_subject){json(res,confirmed.status>=500||confirmed.status===429?503:401,{ok:false,error:"Não foi possível confirmar sua identidade. Nenhuma certidão assinada."});return;}
      const epoch=String(Math.floor(Date.now()/1000));
      const stored=await callDataApiRpc<{object_key:string;sha256:string;size_bytes:number}>(bearer,"municipal_reurb_v157",{m,a:"read",payload:{id,attachmentId}});
      const doc=stored.payload;
      if(!stored.ok||!doc||doc.sha256!==documentHash||doc.object_key!=="municipalities/"+m+"/service-pdfs/"+id+"/"+attachmentId+".pdf"
        ||!Number.isSafeInteger(Number(doc.size_bytes))||Number(doc.size_bytes)<6||Number(doc.size_bytes)>3000000){
        json(res,409,{ok:false,error:"O PDF mudou. Confira a CRF novamente."});return;
      }
      const {resolveServicePdfTarget}=await import("../server/municipal-license-storage.js");
      const {assertStoredDocumentBytes}=await import("../server/document-storage-integrity.js");
      const target=await resolveServicePdfTarget(req,m,doc.object_key);
      try{
        await assertStoredDocumentBytes(target.client,{bucket:target.bucket,objectKey:target.objectKey,expectedSha256:documentHash,
          expectedBytes:Number(doc.size_bytes),contentType:"application/pdf",maxBytes:3000000,requirePdf:true});
      }finally{target.client.destroy();}
      const result=await callDataApiRpc<{ok?:boolean}>(bearer,"municipal_reurb_v157",{m,a:"issue_crf",
        payload:{id,attachmentId,documentHash,signatureMode,note,consent:true,serverSecret:key.secret,authSubject:c.auth_subject,reauthEpoch:epoch}});
      if(!result.ok||result.payload?.ok!==true){json(res,409,{ok:false,error:"Emissão não confirmada. Consulte a etapa, os anexos e a competência da autoridade."});return;}
      json(res,200,{ok:true});
    }catch{json(res,503,{ok:false,error:"Consulte o histórico antes de repetir a emissão da CRF."});}
    return;
  }
  if (route.searchParams.get("action")==="municipal-predial-certificate") {
    if(req.method!=="POST"){json(res,405,{ok:false,error:"Método não permitido."});return;}
    try{
      const bearer=readBearer(req);
      if(!bearer||!normalizeOrigin(req)){json(res,401,{ok:false,error:"Sessão não autorizada."});return;}
      const body=await readJsonBody(req);
      const m=typeof body.municipalityId==="string"?body.municipalityId:"",id=typeof body.documentId==="string"?body.documentId:"";
      const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if(!uuid.test(m)||!uuid.test(id)){json(res,400,{ok:false,error:"Expediente inválido."});return;}
      const {archivePredialCertificate,readPredialCertificate}=await import("../server/predial-certificate.js");
      type Certificate=import("../server/predial-certificate.js").PredialCertificate;
      type Snapshot=import("../server/predial-certificate.js").PredialSnapshot;
      const current=await callDataApiRpc<{canIssue?:boolean;certificate?:Certificate|null}>(bearer,"municipal_predial_certificate_v184",{m,a:"get",payload:{id}});
      if(!current.ok||!current.payload){json(res,current.status>=500?503:403,{ok:false,error:"Certidão não autorizada."});return;}
      if(body.operation==="download"){
        if(!current.payload.certificate){json(res,404,{ok:false,error:"Certidão ainda não emitida."});return;}
        const bytes=await readPredialCertificate(req,m,id,current.payload.certificate);
        res.statusCode=200;res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Disposition","attachment; filename=certidao-numeracao-"+current.payload.certificate.id+".pdf");res.setHeader("Cache-Control","private, no-store");res.setHeader("X-Content-Type-Options","nosniff");res.end(bytes);return;
      }
      if(body.operation!=="issue"||body.consent!==true||typeof body.password!=="string"||!body.password||body.password.length>512){json(res,400,{ok:false,error:"Confirme a emissão e sua senha pessoal."});return;}
      const key=validateServerSecret();
      if(!key.ok){json(res,503,{ok:false,error:"Serviço de assinatura indisponível."});return;}
      getNeonAuthUrl();
      if(current.payload.certificate){json(res,200,{ok:true,certificate:current.payload.certificate});return;}
      if(current.payload.canIssue!==true){json(res,403,{ok:false,error:"Emissão reservada à autoridade competente."});return;}
      const identity=await callDataApiRpc<{auth_subject?:string;email?:string;profile_id?:string;municipality_id?:string}>(bearer,"get_current_profile_context",{});
      const c=identity.payload;
      if(!identity.ok||!c?.auth_subject||!c.email||c.municipality_id!==m){json(res,403,{ok:false,error:"Identidade municipal não confirmada."});return;}
      const confirmed=await reauthenticateWithPassword(c.email,body.password);
      if(!confirmed.ok||confirmed.identity.id!==c.auth_subject){json(res,confirmed.status>=500||confirmed.status===429?503:401,{ok:false,error:"Não foi possível confirmar sua identidade. Nenhuma certidão assinada."});return;}
      const epoch=String(Math.floor(Date.now()/1000));
      const prepared=await callDataApiRpc<{snapshot?:Snapshot;snapshotHash?:string;certificate?:Certificate}>(bearer,"municipal_predial_certificate_v184",{m,a:"prepare",payload:{id}});
      if(prepared.ok&&prepared.payload?.certificate){json(res,200,{ok:true,certificate:prepared.payload.certificate});return;}
      const snap=prepared.payload?.snapshot,hash=prepared.payload?.snapshotHash;
      if(!prepared.ok||!snap||!hash||snap.caseId!==id||snap.municipalityId!==m||snap.signerId!==c.profile_id){json(res,409,{ok:false,error:"Dados cadastrais ou autoridade não confirmados."});return;}
      const original=await archivePredialCertificate(req,snap,hash,process.env.VERCEL_ENV!=="production",normalizeOrigin(req));
      const saved=await callDataApiRpc<{certificate?:Certificate}>(bearer,"municipal_predial_certificate_v184",{m,a:"publish",payload:{id,snapshot:snap,snapshotHash:hash,...original,consent:true,serverSecret:key.secret,reauthEpoch:epoch,authSubject:c.auth_subject}});
      if(!saved.ok||!saved.payload?.certificate){json(res,409,{ok:false,error:"Emissão não confirmada. Consulte o expediente antes de repetir."});return;}
      json(res,200,{ok:true,certificate:saved.payload.certificate});
    }catch{json(res,503,{ok:false,error:"Serviço de certidão temporariamente indisponível."});}
    return;
  }
  if (route.searchParams.get("action")==="municipal-license") {
    if(req.method!=="POST"){json(res,405,{ok:false,error:"Método não permitido."});return;}
    try{
      const bearer=readBearer(req), key=validateServerSecret();
      if(!bearer||!normalizeOrigin(req)){json(res,401,{ok:false,code:"LICENSE_SESSION",error:"Sessão não autorizada. Entre novamente."});return;}
      if(!key.ok){json(res,503,{ok:false,code:"LICENSE_CONFIGURATION",error:"Serviço de assinatura indisponível. A configuração segura precisa ser verificada."});return;}
      getNeonAuthUrl();
      const body=await readJsonBody(req);
      const municipalityId=typeof body.municipalityId==="string"?body.municipalityId:"";
      const documentId=typeof body.documentId==="string"?body.documentId:"";
      const password=typeof body.password==="string"?body.password:"";
      const direct=body.signatureMode==="institutional";
      if(body.signatureMode!==undefined&&!direct&&body.signatureMode!=="external"){json(res,400,{ok:false,error:"Modalidade de assinatura inválida."});return;}
      const documentHash=typeof body.documentHash==="string"?body.documentHash:"";const note=typeof body.note==="string"?body.note.trim():"";const validUntil=typeof body.validUntil==="string"?body.validUntil:"";
      if(body.consent!==true||(!direct&&!/^[a-f0-9]{64}$/.test(documentHash))||note.length<5||note.length>5000||!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)){json(res,400,{ok:false,error:"Confirme os dados, o PDF e a validade."});return;}
      if(!/^[0-9a-f-]{36}$/i.test(municipalityId)||!/^[0-9a-f-]{36}$/i.test(documentId)||!password||password.length>512){json(res,400,{ok:false,error:"Informe a senha da sua conta e o documento."});return;}
      const identity=await callDataApiRpc<{auth_subject?:string;email?:string;profile_id?:string;municipality_id?:string}>(bearer,"get_current_profile_context",{});
      const c=identity.payload;
      if(!identity.ok||!c?.auth_subject||!c.email||c.municipality_id!==municipalityId){json(res,identity.status>=500?503:403,{ok:false,code:"LICENSE_IDENTITY",error:"Não foi possível confirmar sua identidade municipal."});return;}
      const detail=await callDataApiRpc<{canIssue?:boolean;request?:{status?:string};attachments?:{id:string;document_kind:string;sha256:string;size_bytes:number}[]}>(bearer,"municipal_license_v97",{m:municipalityId,a:"detail",payload:{id:documentId}});
      if(!detail.ok||detail.payload?.canIssue!==true||detail.payload?.request?.status!=="deferido"||(direct?detail.payload?.attachments?.some(x=>x.document_kind==="licenca_assinada"):!detail.payload?.attachments?.some(x=>x.document_kind==="licenca_assinada"&&x.sha256===documentHash))){json(res,detail.status>=500?503:403,{ok:false,code:"LICENSE_AUTHORIZATION",error:"Documento não autorizado para assinatura ou consulta indisponível. Confira o signatário e a situação."});return;}
      const confirmed=await reauthenticateWithPassword(c.email,password);
      if(!confirmed.ok||confirmed.identity.id!==c.auth_subject){const unavailable=confirmed.status>=500||confirmed.status===429;json(res,unavailable?503:401,{ok:false,code:unavailable?"LICENSE_AUTH_UNAVAILABLE":"LICENSE_PASSWORD",error:unavailable?"Autenticação temporariamente indisponível.":"Senha incorreta ou identidade divergente. Nada foi assinado."});return;}
      if(direct){
        const epoch=String(Math.floor(Date.now()/1000));
        type Snapshot=import("../server/municipal-license-signature.js").LicenseSignatureSnapshot;
        const prepared=await callDataApiRpc<{snapshot?:Snapshot;snapshotHash?:string}>(bearer,"municipal_license_signature_v217",{m:municipalityId,a:"prepare",payload:{id:documentId,validUntil,note,reauthEpoch:epoch}});
        const snapshot=prepared.payload?.snapshot,snapshotHash=prepared.payload?.snapshotHash;
        if(!prepared.ok||!snapshot||!snapshotHash||snapshot.caseId!==documentId||snapshot.municipalityId!==municipalityId||snapshot.signerId!==c.profile_id){json(res,409,{ok:false,code:"LICENSE_SNAPSHOT",error:"Confira a validade, a autoridade e os dados oficiais da licença. Nenhum PDF publicado."});return;}
        const {archiveSignedMunicipalLicense}=await import("../server/municipal-license-signature.js");
        const original=await archiveSignedMunicipalLicense(req,snapshot,snapshotHash,normalizeOrigin(req),process.env.VERCEL_ENV!=="production");
        const signed=await callDataApiRpc<Record<string,unknown>>(bearer,"municipal_license_signature_v217",{m:municipalityId,a:"publish",payload:{id:documentId,snapshot,snapshotHash,...original,note,validUntil,consent:true,serverSecret:key.secret,reauthEpoch:epoch,authSubject:c.auth_subject}});
        if(!signed.ok||!signed.payload){json(res,signed.status>=500?503:409,{ok:false,code:"LICENSE_RECORD",error:"Emissão não confirmada. Consulte o expediente antes de repetir."});return;}
        json(res,200,{ok:true,result:signed.payload});return;
      }
      const attachment=detail.payload.attachments?.find(x=>x.document_kind==="licenca_assinada"&&x.sha256===documentHash);
      if(!attachment){json(res,409,{ok:false,code:"LICENSE_PDF_MISSING",error:"PDF final não localizado."});return;}
      const stored=await callDataApiRpc<{id:string;object_key:string;sha256:string;size_bytes:number;document_kind:string}>(bearer,"municipal_license_v97",{m:municipalityId,a:"read",payload:{id:documentId,attachmentId:attachment.id}});
      if(!stored.ok||!stored.payload||stored.payload.id!==attachment.id){json(res,409,{ok:false,code:"LICENSE_PDF_ACCESS",error:"Não foi possível confirmar o acesso ao PDF final."});return;}
      try{
        const {verifyLicensePublicationObject}=await import("../server/municipal-license-storage.js");
        await verifyLicensePublicationObject(req,{municipalityId,requestId:documentId,attachmentId:attachment.id,objectKey:stored.payload.object_key,sha256:stored.payload.sha256,expectedHash:documentHash,sizeBytes:Number(stored.payload.size_bytes),documentKind:stored.payload.document_kind});
      }catch{json(res,503,{ok:false,code:"LICENSE_PDF_INTEGRITY",error:"Publicação bloqueada: não foi possível confirmar a integridade do PDF no armazenamento."});return;}
      const signed=await callDataApiRpc<Record<string,unknown>>(bearer,"municipal_license_v97",{m:municipalityId,a:"issue",payload:{id:documentId,documentHash,note,validUntil,consent:true,serverSecret:key.secret,reauthEpoch:String(Math.floor(Date.now()/1000)),authSubject:c.auth_subject}});
      if(!signed.ok||!signed.payload){json(res,signed.status>=500?503:409,{ok:false,code:"LICENSE_RECORD",error:"Gravação da assinatura não confirmada. Consulte a licença antes de repetir."});return;}
      json(res,200,{ok:true,result:signed.payload});
    }catch{json(res,503,{ok:false,code:"LICENSE_UNAVAILABLE",error:"Serviço de assinatura temporariamente indisponível."});}
    return;
  }
  if (req.method === "GET") {
    const serverSecret = validateServerSecret();
    let scopeReady=false;try{scopeReady=Boolean(getNeonAuthUrl()&&getDataApiUrl());}catch{/* fail closed */}
    json(res, serverSecret.ok&&scopeReady ? 200 : 503, {
      ok: serverSecret.ok&&scopeReady,
      service: "sigapro-electronic-signature",
      version: 2,
      checks: {
        serverKey: serverSecret.ok,
        neonAuth: scopeReady,
        neonDataApi: scopeReady,
      },
    });
    return;
  }

  if (req.method !== "POST") {
    fail(res, 405, "request", "METHOD_NOT_ALLOWED", null, "Método não permitido.");
    return;
  }

  const requestId = randomBytes(9).toString("base64url");

  try {
    const bearer = readBearer(req);
    if (!bearer) {
      fail(res, 401, "session", "SESSION_EXPIRED", null, "Sua sessão expirou. Entre novamente para assinar.");
      return;
    }

    if (!normalizeOrigin(req)) {
      fail(res, 403, "origin", "ORIGIN_NOT_ALLOWED", null, "Origem não autorizada para assinatura eletrônica.");
      return;
    }

    const serverSecret = validateServerSecret();
    if (!serverSecret.ok) {
      fail(res, 503, "configuration", "SIGNATURE_KEY_MISMATCH", serverSecret.error, "Serviço de assinatura não configurado.");
      return;
    }

    try{getNeonAuthUrl();getDataApiUrl();}catch{
      fail(res,503,"configuration","SIGNATURE_ENVIRONMENT_INVALID",null,"Ambiente de assinatura não configurado corretamente.");return;
    }

    const body = await readJsonBody(req);
    const processId = typeof body.processId === "string" ? body.processId.trim() : "";
    const artifactType = typeof body.artifactType === "string" ? body.artifactType.trim().toLowerCase() : "";
    const artifactKey = typeof body.artifactKey === "string" ? body.artifactKey.trim().toLowerCase() : "";
    const signerSlot = typeof body.signerSlot === "string" ? body.signerSlot.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const payload = body.payload;

    if (!/^[0-9a-f-]{36}$/i.test(processId)) {
      fail(res, 400, "request", "PROCESS_INVALID", null, "Processo inválido para assinatura.");
      return;
    }

    if (!artifactType || !artifactKey || !signerSlot) {
      fail(res, 400, "request", "SIGNATURE_STEP_INVALID", null, "Etapa de assinatura inválida.");
      return;
    }

    if (
      artifactType === "urban_analysis_checklist" &&
      !["analise_tecnica", "diretoria"].includes(signerSlot)
    ) {
      fail(
        res,
        403,
        "authorization",
        "SIGNER_SLOT_NOT_ALLOWED_FOR_ARTIFACT",
        null,
        "Nesta ficha, somente o Analista Técnico e a Diretoria podem assinar.",
      );
      return;
    }

    if (
      artifactType === "habite_se_permit" &&
      !["diretoria", "secretaria"].includes(signerSlot)
    ) {
      fail(
        res,
        403,
        "authorization",
        "HABITE_SE_PERMIT_SIGNER_NOT_ALLOWED",
        null,
        "No Alvará de Habite-se, a assinatura obrigatória é da Diretoria; a Secretaria pode assinar de forma complementar e opcional.",
      );
      return;
    }

    if (
      artifactType === "construction_permit" &&
      !["diretoria", "secretaria"].includes(signerSlot)
    ) {
      fail(
        res,
        403,
        "authorization",
        "PERMIT_SIGNER_SLOT_NOT_ALLOWED",
        null,
        "No Alvará, a assinatura municipal obrigatória é da Diretoria; a Secretaria pode assinar de forma complementar.",
      );
      return;
    }

    if (!password || password.length > 512) {
      fail(res, 400, "password", "PASSWORD_REQUIRED", null, "Informe sua senha de acesso para confirmar a assinatura.");
      return;
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      fail(res, 400, "request", "ARTIFACT_INVALID", null, "Conteúdo da ficha inválido para assinatura.");
      return;
    }

    if (
      artifactType === "urban_analysis_checklist" &&
      signerSlot === "analise_tecnica"
    ) {
      const ownershipResult = await callDataApiRpc<boolean>(
        bearer,
        "can_write_process_analysis",
        { _process_id: processId },
      );

      if (!ownershipResult.ok || ownershipResult.payload !== true) {
        fail(
          res,
          403,
          "authorization",
          "ANALYSIS_ASSIGNEE_REQUIRED",
          ownershipResult.error,
          "Somente o Analista Técnico atualmente responsável pode assinar esta versão da análise.",
        );
        return;
      }
    }

    if (artifactType === "urban_analysis_checklist") {
      // A client UI check is not an authorization boundary. Require a real
      // municipal DB readback before accepting ANY analyst/director signature.
      const officialSheet = await callDataApiRpc<{
        found?: boolean;
        revision?: number;
        payload?: Record<string, unknown> | null;
      }>(
        bearer,
        "get_process_analysis_sheet_v2",
        { _process_id: processId },
      );

      const official = officialSheet.payload;
      if (!officialSheet.ok || !official || official.found !== true ||
          !Number.isSafeInteger(official.revision) || Number(official.revision) <= 0 ||
          !official.payload || typeof official.payload !== "object" ||
          Array.isArray(official.payload) ||
          official.payload.schema !== "sigapro.urban-analysis-checklist.v2" ||
          official.payload.processId !== processId ||
          stableStringify(official.payload) !== stableStringify(payload)) {
        fail(
          res,
          409,
          "integrity",
          "ANALYSIS_SHEET_NOT_SAVED",
          officialSheet.error,
          "A ficha enviada não corresponde à versão salva no banco. Salve e valide a ficha antes de assinar.",
        );
        return;
      }
    }

    if (artifactType === "habite_se_permit" && signerSlot === "secretaria") {
      const signatureState = await callDataApiRpc<{
        signers?: Array<{ slot?: string; status?: string }>;
      }>(
        bearer,
        "get_process_artifact_signatures_v1",
        {
          _process_id: processId,
          _artifact_key: artifactKey,
        },
      );

      const directorSigned = Boolean(
        signatureState.ok &&
        signatureState.payload?.signers?.some(
          (item) => item.slot === "diretoria" && item.status === "concluido",
        ),
      );

      const secretaryRequest = await callDataApiRpc<{
        request?: { status?: string } | null;
      }>(
        bearer,
        "get_process_artifact_signature_request_v1",
        {
          _process_id: processId,
          _artifact_key: artifactKey,
          _signer_slot: "secretaria",
        },
      );

      if (!directorSigned) {
        fail(
          res,
          409,
          "authorization",
          "HABITE_SE_DIRECTOR_SIGNATURE_REQUIRED",
          signatureState.error,
          "A assinatura complementar da Secretaria só pode ocorrer após a assinatura da Diretoria.",
        );
        return;
      }

      if (
        !secretaryRequest.ok ||
        secretaryRequest.payload?.request?.status !== "pending"
      ) {
        fail(
          res,
          409,
          "authorization",
          "HABITE_SE_SECRETARY_REQUEST_REQUIRED",
          secretaryRequest.error,
          "A assinatura complementar da Secretaria precisa ser solicitada formalmente antes da assinatura.",
        );
        return;
      }
    }

    if (artifactType === "habite_se_permit" && signerSlot === "diretoria") {
      const permitResult = await callDataApiRpc<{
        permit?: { status?: string } | null;
      }>(
        bearer,
        "get_habite_se_permit_v1",
        { _process_id: processId },
      );

      const permitState = permitResult.payload?.permit;
      if (
        !permitResult.ok ||
        !permitState ||
        permitState.status !== "aguardando_diretor"
      ) {
        fail(
          res,
          409,
          "authorization",
          "HABITE_SE_DIRECTOR_REQUEST_REQUIRED",
          permitResult.error,
          "O Alvará de Habite-se precisa estar formalmente encaminhado à Diretoria antes desta assinatura.",
        );
        return;
      }
    }

    if (artifactType === "construction_permit" && signerSlot === "diretoria") {
      const permitResult = await callDataApiRpc<{
        permit?: { status?: string; signature_mode?: string } | null;
      }>(
        bearer,
        "get_construction_permit_v1",
        { _process_id: processId },
      );

      const permitState = permitResult.payload?.permit;
      if (
        !permitResult.ok ||
        !permitState ||
        permitState.status !== "awaiting_director" ||
        permitState.signature_mode !== "electronic"
      ) {
        fail(
          res,
          409,
          "authorization",
          "PERMIT_DIRECTOR_REQUEST_REQUIRED",
          permitResult.error,
          "O Analista Técnico precisa solicitar a assinatura eletrônica da Diretoria antes desta assinatura.",
        );
        return;
      }
    }

    if (artifactType === "construction_permit" && signerSlot === "secretaria") {
      const signatureState = await callDataApiRpc<{
        signers?: Array<{ slot?: string; status?: string }>;
      }>(
        bearer,
        "get_process_artifact_signatures_v1",
        {
          _process_id: processId,
          _artifact_key: artifactKey,
        },
      );

      const directorSigned = Boolean(
        signatureState.ok &&
        signatureState.payload?.signers?.some(
          (item) => item.slot === "diretoria" && item.status === "concluido",
        ),
      );

      if (!directorSigned) {
        fail(
          res,
          409,
          "authorization",
          "PERMIT_DIRECTOR_SIGNATURE_REQUIRED",
          signatureState.error,
          "A assinatura opcional da Secretaria só pode ser registrada depois da assinatura eletrônica da Diretoria.",
        );
        return;
      }
    }

    const contextResult = await callDataApiRpc<ArtifactContext>(
      bearer,
      "get_process_artifact_signature_context_v1",
      { _process_id: processId, _signer_slot: signerSlot },
    );

    if (!contextResult.ok || !contextResult.payload) {
      fail(
        res,
        contextResult.status || 403,
        "authorization",
        "SIGNER_CONTEXT_DENIED",
        contextResult.error,
        "Não foi possível validar sua atribuição para assinar.",
      );
      return;
    }

    const context = contextResult.payload;
    const email = String(context.email || "").trim().toLowerCase();
    const authSubject = String(context.auth_subject || "").trim();

    if (!email || !authSubject) {
      fail(res, 403, "identity", "SIGNER_IDENTITY_INVALID", null, "A conta atual não possui identidade válida para assinatura.");
      return;
    }

    const reauth = await reauthenticateWithPassword(email, password);

    if (!reauth.ok) {
      if (reauth.status === 400 || reauth.status === 401 || reauth.status === 403) {
        fail(res, 401, "password", "PASSWORD_REAUTH_FAILED", null, "Senha de acesso incorreta. A assinatura não foi realizada.");
      } else {
        fail(
          res,
          503,
          "password",
          "AUTH_SERVICE_UNAVAILABLE",
          reauth.error,
          "O serviço de autenticação não respondeu corretamente. Tente novamente.",
        );
      }
      return;
    }

    const identityMatches =
      (reauth.identity.id && reauth.identity.id === authSubject) ||
      (reauth.identity.email && reauth.identity.email === email);

    if (!identityMatches) {
      fail(res, 403, "identity", "PASSWORD_IDENTITY_MISMATCH", null, "A senha confirmada não pertence ao usuário desta sessão.");
      return;
    }

    const canonicalPayload = stableStringify(payload);
    const artifactHash = createHash("sha256").update(canonicalPayload, "utf8").digest("hex");
    const epoch = Math.floor(Date.now() / 1000);
    const nonce = randomBytes(24).toString("base64url");
    const ip = extractClientIp(req);
    const userAgent = String(req.headers["user-agent"] || "").slice(0, 1000);

    const signResult = await callDataApiRpc<Record<string, unknown>>(
      bearer,
      "sign_process_artifact_v2",
      {
        _process_id: processId,
        _artifact_type: artifactType,
        _artifact_key: artifactKey,
        _artifact_hash: artifactHash,
        _artifact_payload: payload,
        _signer_slot: signerSlot,
        _server_secret: serverSecret.secret,
        _nonce: nonce,
        _reauthenticated_at_epoch: epoch,
        _ip: ip,
        _user_agent: userAgent,
        _auth_method: "password_reauth",
      },
    );

    if (!signResult.ok || !signResult.payload) {
      const message = signResult.error || "Não foi possível concluir a assinatura eletrônica.";
      fail(
        res,
        /já assinou|já possui/i.test(message) ? 409 : signResult.status || 400,
        "database",
        /já assinou|já possui/i.test(message) ? "SIGNATURE_ALREADY_EXISTS" : "SIGNATURE_RPC_FAILED",
        message,
        "Não foi possível concluir a assinatura eletrônica.",
      );
      return;
    }

    json(res, 200, {
      ok: true,
      requestId,
      signature: signResult.payload,
      artifact: {
        type: artifactType,
        key: artifactKey,
        hash: artifactHash,
      },
    });
  } catch (error) {
    fail(
      res,
      500,
      "server",
      "SIGNATURE_SERVER_ERROR",
      error,
      "Falha ao realizar a assinatura eletrônica.",
    );
  }
}
