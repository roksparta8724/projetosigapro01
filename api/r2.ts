import handleDelete from "../server/api/r2-delete.js";
import handleListUserFiles from "../server/api/r2-list-user-files.js";
import handleMasterLogoSource from "../server/api/r2-master-logo-source.js";
import handleProfileAvatarOpen from "../server/api/profile-avatar-open.js";
import handleReviewDocument from "../server/api/r2-review-document.js";
import handleSignGet from "../server/api/r2-sign-get.js";
import handleUpload from "../server/api/r2-upload.js";
import handleCommunicationPdf from "../server/api/r2-communication-pdf.js";
import handleCitizenFiscal from "../server/api/r2-citizen-fiscal.js";
import handleServicePdf from "../server/api/r2-service-pdf.js";
import handleLegalSignPut from "../server/api/r2-legal-sign-put.js";
import handleLegalProxyUpload from "../server/api/r2-legal-proxy-upload.js";
import handleProcessProxyUpload from "../server/api/r2-process-proxy-upload.js";

type Req = import("http").IncomingMessage & { method?: string };
type Res = import("http").ServerResponse;

function resolveAction(req: Req) {
  try {
    const url = new URL(req.url || "/api/r2", "https://sigapro.local");
    return String(url.searchParams.get("action") || "").trim().toLowerCase();
  } catch {
    return "";
  }
}

export default async function handler(req: Req, res: Res) {
  const action = resolveAction(req);

  if (action === "citizen-fiscal") return handleCitizenFiscal(req as never,res);
  if (action === "service-pdf") return handleServicePdf(req as never,res);
  if (action === "communication-pdf") return handleCommunicationPdf(req as never,res);
  if (action === "upload") return handleUpload(req as never, res);
  if (action === "official-law-import") {
    const {default:handleOfficialLawImport}=await import("../server/api/r2-official-law-import.js");
    return handleOfficialLawImport(req as never,res);
  }
  if (action === "camara-legal-index") {
    const {default:handleCamaraLegalIndex}=await import("../server/api/r2-camara-legal-index.js");
    return handleCamaraLegalIndex(req as never,res);
  }
  if (action === "legal-gazette" || action === "legal-gazette-cron") {
    const {default:handleLegalGazette}=await import("../server/api/r2-legal-gazette.js");
    return handleLegalGazette(req as never,res,action==="legal-gazette-cron");
  }
  if (action === "legal-sign-put") return handleLegalSignPut(req as never, res);
  if (action === "legal-proxy-upload") return handleLegalProxyUpload(req as never, res);
  if (action === "process-proxy-upload") return handleProcessProxyUpload(req as never, res);
  if (action === "delete") return handleDelete(req as never, res);
  if (action === "review-document") return handleReviewDocument(req as never, res);
  if (action === "sign-get") return handleSignGet(req as never, res);
  if (action === "list-user-files") return handleListUserFiles(req as never, res);
  if (action === "master-logo-source") return handleMasterLogoSource(req as never, res);
  if (action === "profile-avatar-open") return handleProfileAvatarOpen(req as never, res);

  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({
    error: "Rota de armazenamento inválida.",
    code: "R2_ROUTE_NOT_FOUND",
  }));
}
