import type { IncomingMessage, ServerResponse } from "node:http";
import { callDataApiRpc, readBearer } from "../municipal-storage.js";
import { getCamaraLawPage } from "../camara-legal-discovery.js";
import { validCamaraQuery } from "../../src/lib/camaraLegalDiscovery.js";
import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP } from "../../src/lib/urbanOfficialLegalSources.js";

function json(res:ServerResponse,status:number,value:unknown) {
  res.statusCode=status; res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","private, no-store"); res.end(JSON.stringify(value));
}
export default async function handler(req:IncomingMessage,res:ServerResponse) {
  if (req.method !== "GET") return json(res,405,{error:"Método não permitido."});
  if (!readBearer(req)) return json(res,401,{error:"Sessão necessária."});
  const identity = await callDataApiRpc<Record<string,unknown>>(req,"get_current_profile_context",{});
  const u=identity.payload;
  if (!identity.ok || !u || u.municipality_id!==CLP || u.is_master===true || u.account_status!=="active" || u.deleted_at || (u.tenant_id!=null && u.tenant_id!==CLP)) return json(res,403,{error:"Fonte indisponível para esta Prefeitura."});
  const q=new URL(req.url||"/","https://sigapro.local").searchParams;
  const yr=q.get("year")||"", start=q.get("offset")||"0";
  const year=Number(yr),offset=Number(start);
  if (!/^\d{4}$/.test(yr) || !/^\d{1,6}$/.test(start) || !validCamaraQuery(year,offset)) return json(res,400,{error:"Selecione um ano e uma página válidos."});
  try { return json(res,200,await getCamaraLawPage(year,offset)); }
  catch (e) {
    const code=e instanceof Error && /^CAMARA_[A-Z0-9_]+$/.test(e.message)?e.message:"CAMARA_UNAVAILABLE";
    console.warn("[sigapro-camara-index]",code);
    return json(res,code==="CAMARA_RATE_LIMIT"?429:503,{error:code==="CAMARA_RATE_LIMIT"?"Aguarde alguns segundos antes de consultar outro período.":"A API da Câmara não respondeu a esta consulta. Utilize o portal oficial; nenhuma norma foi alterada."});
  }
}
