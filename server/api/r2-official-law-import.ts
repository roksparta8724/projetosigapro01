import type { IncomingMessage,ServerResponse } from "node:http";
import {createHash} from "node:crypto";
import {S3Client,PutObjectCommand,HeadObjectCommand} from "@aws-sdk/client-s3";
import {callDataApiRpc,readBearer,readEnv,resolveMunicipalDocumentTarget} from "../municipal-storage.js";
import {resolveR2Endpoint} from "../r2-runtime.js";
import {assertStoredDocumentBytes} from "../document-storage-integrity.js";
import {getOfficialImportSources, type OfficialImportSource} from "../../src/lib/officialLegalImport.js";
import {downloadOfficialPdf,LEGAL_SOURCE_MAX_BYTES} from "../official-legal-sources.js";
import {parseCamaraSourceId} from "../../src/lib/camaraLegalDiscovery.js";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP} from "../../src/lib/urbanOfficialLegalSources.js";
import {getCamaraLawPage,camaraLawImportSource} from "../camara-legal-discovery.js";
type Req=IncomingMessage&{body?:unknown};
function json(res:ServerResponse,status:number,value:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","private, no-store");res.end(JSON.stringify(value));}
export function stableImportId(municipalityId:string,sourceId:string,hash:string){
 const h=createHash("sha256").update("sigapro-official-law-v1:"+municipalityId+":"+sourceId+":"+hash).digest("hex");
 return h.slice(0,8)+"-"+h.slice(8,12)+"-5"+h.slice(13,16)+"-8"+h.slice(17,20)+"-"+h.slice(20,32);
}
function status(error:unknown){return (error as {$metadata?:{httpStatusCode?:number}})?.$metadata?.httpStatusCode;}
export default async function handler(req:Req,res:ServerResponse){
 if(req.method!=="POST")return json(res,405,{error:"Método não permitido."});
 try{if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return json(res,403,{error:"Origem inválida."});}catch{return json(res,403,{error:"Origem inválida."});}
 if(!readBearer(req))return json(res,401,{error:"Entre novamente no SIGAPRO."});
 const body=req.body as {sourceId?:unknown}|undefined;
 if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).length!==1||typeof body.sourceId!=="string"||body.sourceId.length>80)return json(res,400,{error:"Selecione uma referência oficial do catálogo."});
 const identity=await callDataApiRpc<Record<string,unknown>>(req,"get_current_profile_context",{});
 const user=identity.payload; const municipalityId=String(user?.municipality_id||"");
 if(!identity.ok||!user||user.account_status!=="active"||user.deleted_at||user.is_master===true||(user.tenant_id!=null&&user.tenant_id!==municipalityId))return json(res,403,{error:"Conta municipal não autorizada."});
 let selectedSource:OfficialImportSource|undefined=getOfficialImportSources(municipalityId).find(s=>s.id===body.sourceId);
 const discovery=municipalityId===CLP?parseCamaraSourceId(body.sourceId):null;
 if(!selectedSource&&!discovery)return json(res,404,{error:"Fonte indisponível para esta Prefeitura."});
 const grant=await callDataApiRpc(req,"can_manage_urban_legislation_registry_v1",{_municipality_id:municipalityId});
 if(!grant.ok||!(grant.payload===true||grant.payload==="true"))return json(res,403,{error:"Somente o administrador municipal autorizado pode importar."});
 if(!selectedSource&&discovery){
  try{
   const page=await getCamaraLawPage(discovery.year,discovery.offset);
   const law=page.laws.find(item=>item.id===discovery.id);
   if(!law)return json(res,404,{error:"Norma não encontrada nesta página oficial. Atualize a consulta."});
   selectedSource=camaraLawImportSource(law);
  }catch{return json(res,503,{error:"Não foi possível confirmar a identidade da norma na API da Câmara. Nenhum PDF foi cadastrado."});}
 }
 if(!selectedSource)return json(res,404,{error:"Fonte indisponível para esta Prefeitura."});
 const source=selectedSource;
 let pdf:Awaited<ReturnType<typeof downloadOfficialPdf>>;
 try{pdf=await downloadOfficialPdf(source.pdfUrl,fetch,source.expectedSha256);}catch(e){return json(res,502,{error:e instanceof Error?e.message:"Não foi possível obter o PDF original. Use o envio manual."});}
 const requestId=stableImportId(municipalityId,source.id,pdf.sha256);
 const fileName=source.id+".pdf";
 const key="municipalities/"+municipalityId+"/legislation-registry/official-source/"+requestId+"-"+fileName;
 try{
  // Search all bounded pages: identical manually imported PDF is not a revision.
  let offset=0;
  for(let page=0;page<20;page++){
   const result=await callDataApiRpc<{items:Record<string,unknown>[];next_offset:number|null}>(req,"list_urban_legislation_documents_v1",{_municipality_id:municipalityId,_offset:offset,_limit:100});
   if(!result.ok||!Array.isArray(result.payload?.items))return json(res,503,{error:"Não foi possível conferir as revisões existentes."});
   const same=result.payload.items.find(r=>r.municipality_id===municipalityId&&r.document_kind===source.kind&&r.document_number===source.number&&r.document_year===source.year&&r.sha256===pdf.sha256);
   if(same)return json(res,200,{status:"existing",id:same.id,revision:same.revision,archived:same.archived===true,readyForAi:false});
   if(result.payload.next_offset===null)break;
   if(!Number.isInteger(result.payload.next_offset)||result.payload.next_offset<=offset||page===19)return json(res,503,{error:"Acervo extenso: confira o PDF existente no cadastro manual."});
   offset=result.payload.next_offset;
  }
  const allowance=await callDataApiRpc(req,"assert_municipality_entitlement_v1",{_municipality_id:municipalityId,_capability:"storage_bytes",_increment:pdf.bytes.length});
  if(!allowance.ok)return json(res,allowance.status===409?409:503,{error:"Não foi possível confirmar a franquia de armazenamento."});
  const platformBucket=readEnv("R2_BUCKET_DOCUMENTOS")||"sigapro-documentos";
  const target=await resolveMunicipalDocumentTarget(req,municipalityId,platformBucket,key);
  const bucket=target?.bucket||platformBucket,objectKey=target?.objectKey||key;
  const client=target?.client||new S3Client({region:"auto",endpoint:resolveR2Endpoint(),credentials:{accessKeyId:readEnv("R2_ACCESS_KEY_ID"),secretAccessKey:readEnv("R2_SECRET_ACCESS_KEY")},maxAttempts:1});
  try{await client.send(new HeadObjectCommand({Bucket:bucket,Key:objectKey}));}
  catch(e){if(status(e)!==404)throw e;
   try{await client.send(new PutObjectCommand({Bucket:bucket,Key:objectKey,Body:pdf.bytes,ContentType:"application/pdf",Metadata:{sha256:pdf.sha256},IfNoneMatch:"*"}));}
   catch(e){if(status(e)!==412)throw e;}
  }
  await assertStoredDocumentBytes(client,{bucket,objectKey,expectedSha256:pdf.sha256,expectedBytes:pdf.bytes.length,contentType:"application/pdf",maxBytes:LEGAL_SOURCE_MAX_BYTES,requirePdf:true});
  const payload={documentKind:source.kind,documentNumber:source.number,documentYear:source.year,title:source.title,legalScope:source.scope,officialSourceUrl:source.officialPageUrl,publicationDate:"",effectiveFrom:"",relatedDocumentId:"",relationType:"",storageKey:key,fileName,fileSizeBytes:pdf.bytes.length,sha256:pdf.sha256};
  const saved=await callDataApiRpc<{id:string;revision:number;ready_for_ai:false}>(req,"register_urban_legislation_document_v1",{_municipality_id:municipalityId,_payload:payload,_request_id:requestId});
  if(!saved.ok||!saved.payload?.id||saved.payload.ready_for_ai!==false)return json(res,503,{error:"PDF armazenado e verificado, mas o cadastro não foi confirmado. Tente novamente; nenhuma revisão será sobrescrita."});
  return json(res,200,{status:"imported",id:saved.payload.id,revision:saved.payload.revision,readyForAi:false});
 }catch{return json(res,503,{error:"Não foi possível concluir a importação. O acervo anterior foi preservado; tente novamente."});}
}
