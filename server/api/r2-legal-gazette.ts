import type {IncomingMessage,ServerResponse} from "node:http";
import {GetObjectCommand,PutObjectCommand,S3Client} from "@aws-sdk/client-s3";
import {timingSafeEqual} from "node:crypto";
import {readEnv,readBearer,callDataApiRpc} from "../municipal-storage.js";
import {resolveR2Endpoint} from "../r2-runtime.js";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP} from "../../src/lib/urbanOfficialLegalSources.js";
import {MUNICIPAL_GAZETTE_URL,type GazetteObservation} from "../../src/lib/officialLegalImport.js";
import {fetchGazetteEdition} from "../official-legal-sources.js";
function logSourceFailure(error:unknown){const code=error instanceof Error&&/^(?:SOURCE_[A-Z0-9_]+|LATEST_SECTION_MISSING|EDITION_OR_DATE_MISSING|INVALID_EDITION_DATE|OLDER_EDITION|CHANGED_EDITION_DATE)$/.test(error.message)?error.message:"MONITOR_UNAVAILABLE";console.warn("[sigapro-gazette]",code);return code;}
const key="municipalities/"+CLP+"/official-gazette-monitor/latest.json";
function json(res:ServerResponse,status:number,body:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","private, no-store");res.end(JSON.stringify(body));}
export function cronAuthorized(header:string|undefined,secret:string){if(!secret||!header)return false;const expected=Buffer.from("Bearer "+secret);const actual=Buffer.from(header);return expected.length===actual.length&&timingSafeEqual(expected,actual);}
function storage(){return {bucket:readEnv("R2_BUCKET_DOCUMENTOS")||"sigapro-documentos",client:new S3Client({region:"auto",endpoint:resolveR2Endpoint(),credentials:{accessKeyId:readEnv("R2_ACCESS_KEY_ID"),secretAccessKey:readEnv("R2_SECRET_ACCESS_KEY")},maxAttempts:1})};}
async function latest(client:S3Client,bucket:string):Promise<GazetteObservation|null>{
 try{const r=await client.send(new GetObjectCommand({Bucket:bucket,Key:key}));if(!r.Body||!r.ContentLength||r.ContentLength>8192)throw Error("invalid");
  const x=JSON.parse(await r.Body.transformToString()) as GazetteObservation;
  if(x.sourceUrl!==MUNICIPAL_GAZETTE_URL||!Number.isSafeInteger(x.edition)||x.edition<1||x.editionSuffix!==undefined&&!/^[A-Z]{1,3}$/.test(x.editionSuffix)||x.previousEditionSuffix!==undefined&&!/^[A-Z]{1,3}$/.test(x.previousEditionSuffix)||!Number.isFinite(Date.parse(x.checkedAt))||!Number.isFinite(Date.parse(x.publishedOn))||!Number.isFinite(Date.parse(x.detectedAt)))throw Error("invalid");
  return x;
 }catch(e){if((e as {$metadata?:{httpStatusCode?:number}})?.$metadata?.httpStatusCode===404)return null;throw e;}
}
export default async function handler(req:IncomingMessage,res:ServerResponse,cron:boolean){
 if(req.method!=="GET")return json(res,405,{error:"Método não permitido."});
 if(cron){
  if(process.env.VERCEL_ENV!=="production"||!cronAuthorized(req.headers.authorization,readEnv("CRON_SECRET")))return json(res,401,{error:"Acesso não autorizado."});
 }else{
  if(!readBearer(req))return json(res,401,{error:"Sessão necessária."});
  const identity=await callDataApiRpc<Record<string,unknown>>(req,"get_current_profile_context",{});
  const u=identity.payload;
  if(!identity.ok||!u||u.municipality_id!==CLP||u.is_master===true||u.account_status!=="active"||u.deleted_at||(u.tenant_id!=null&&u.tenant_id!==CLP))return json(res,403,{error:"Monitor indisponível para esta Prefeitura."});
 }
 try{
  const {client,bucket}=storage();const previous=await latest(client,bucket);
  if(cron){
   let current:GazetteObservation;
   try{current=await fetchGazetteEdition(previous);}catch(e){logSourceFailure(e);return json(res,503,{error:"Fonte oficial indisponível; registro anterior preservado."});}
   await client.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:JSON.stringify(current),ContentType:"application/json"}));
   return json(res,200,{ok:true,edition:current.edition,checkedAt:current.checkedAt});
  }
  if(new URL(req.url||"/","https://sigapro.local").searchParams.get("live")==="1"){
   try{return json(res,200,{observation:await fetchGazetteEdition(previous),mode:"live"});}
   catch(e){logSourceFailure(e);return json(res,503,{observation:previous,error:previous?"O Diário Oficial não respondeu. Última consulta registrada preservada.":"A consulta automática não está disponível neste momento. Utilize o link oficial abaixo."});}
  }
  return json(res,200,{observation:previous,mode:"scheduled"});
 }catch{return json(res,503,{error:"Monitor temporariamente indisponível. Consulte a fonte oficial."});}
}
