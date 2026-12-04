import {createHash} from "node:crypto";
import {servicePdfObjectId,isConditionalObjectExists} from "../municipal-service-upload-id.js";
import {S3Client,PutObjectCommand,GetObjectCommand} from "@aws-sdk/client-s3";
import {callDataApiRpc,readBearer,readEnv,resolveMunicipalDocumentTarget,type ApiReq} from "../municipal-storage.js";
import {resolveR2Endpoint} from "../r2-runtime.js";
import {assertStoredDocumentBytes} from "../document-storage-integrity.js";
type Res=import("http").ServerResponse;
const MAX=3000000;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function json(res:Res,status:number,data:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data));}
async function body(req:ApiReq){if(req.body&&typeof req.body==="object")return req.body as Record<string,unknown>;const chunks:Buffer[]=[];let size=0;if(typeof req.body==="string"){if(Buffer.byteLength(req.body)>4100000)throw Error("Limite excedido");return JSON.parse(req.body) as Record<string,unknown>;}for await(const part of req){const b=Buffer.from(part);size+=b.length;if(size>4100000)throw Error("Limite excedido");chunks.push(b);}return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string,unknown>;}
async function target(req:ApiReq,m:string,key:string){const bucket=readEnv("R2_BUCKET_DOCUMENTOS")||"sigapro-documentos";const own=await resolveMunicipalDocumentTarget(req,m,bucket,key);if(own)return own;const endpoint=resolveR2Endpoint();if(!endpoint||!readEnv("R2_ACCESS_KEY_ID")||!readEnv("R2_SECRET_ACCESS_KEY"))throw Error("Armazenamento indisponível");return {bucket,objectKey:key,client:new S3Client({region:"auto",endpoint,credentials:{accessKeyId:readEnv("R2_ACCESS_KEY_ID"),secretAccessKey:readEnv("R2_SECRET_ACCESS_KEY")}})};}
export default async function handler(req:ApiReq,res:Res){
 if(req.method!=="POST"){json(res,405,{error:"Método inválido."});return;}
 if(!readBearer(req)){json(res,401,{error:"Autenticação necessária."});return;}
 try{
 const b=await body(req),m=String(b.municipalityId||""),documentId=String(b.documentId||"");
 if(!UUID.test(m)||!UUID.test(documentId)){json(res,400,{error:"Requerimento inválido."});return;}
 const license=b.module==="licencas";
 const rpc=<T,>(a:string,payload:Record<string,unknown>)=>callDataApiRpc<T>(req,license?"municipal_license_v97":"municipal_service_v1",{m,a,payload:{id:documentId,...payload}});
 if(b.operation==="upload"){
 const filename=String(b.filename||"").trim(),encoded=String(b.base64||""),documentKind=String(b.documentKind||"complementar");
 if(license?!/^[a-z_]{2,40}$/.test(documentKind):!["identificacao","iptu","matricula","propriedade","cnd","projeto_habite","procuracao","complementar"].includes(documentKind)){json(res,400,{error:"Categoria documental inválida."});return;}
 if(!filename||filename.length>180||!filename.toLowerCase().endsWith(".pdf")||/[\r\n/\\]/.test(filename)||encoded.length>4000000||!encoded){json(res,400,{error:"Selecione um PDF de até 3 MB."});return;}
 const bytes=Buffer.from(encoded,"base64");
 if(bytes.length<6||bytes.length>MAX||bytes.subarray(0,5).toString("ascii")!=="%PDF-"||!bytes.subarray(Math.max(0,bytes.length-2048)).includes(Buffer.from("%%EOF"))){json(res,415,{error:"O arquivo não é um PDF válido de até 3 MB."});return;}
 const secret=readEnv("E_SIGNATURE_SERVER_SECRET");if(secret.length<32||createHash("sha256").update(secret).digest("hex")!=="b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd"){json(res,503,{error:"Serviço de anexos indisponível."});return;}
 const sha256=createHash("sha256").update(bytes).digest("hex");
 // A previous successful upload may have lost its HTTP response. Verify the exact registered bytes before treating it as successful.
 const existing=await rpc<{attachments:{id:string;sha256:string;document_kind:string;size_bytes:number}[]}>("detail",{});
 const previous=existing.ok?existing.payload?.attachments?.find(a=>a.sha256===sha256&&a.document_kind===documentKind&&Number(a.size_bytes)===bytes.length):undefined;
 if(previous&&UUID.test(previous.id)){const key="municipalities/"+m+"/service-pdfs/"+documentId+"/"+previous.id+".pdf";const prior=await target(req,m,key);await assertStoredDocumentBytes(prior.client,{bucket:prior.bucket,objectKey:prior.objectKey,expectedSha256:sha256,expectedBytes:bytes.length,contentType:"application/pdf",maxBytes:MAX,requirePdf:true});json(res,200,{ok:true,id:previous.id,replayed:true});return;}
 const permission=await rpc<{ok:boolean}>("authorize_upload",{filename,sizeBytes:bytes.length,documentKind});
 if(!permission.ok||permission.payload?.ok!==true){json(res,403,{error:permission.error||"Envio não autorizado."});return;}
 const id=servicePdfObjectId(m,documentId,documentKind,sha256),objectKey="municipalities/"+m+"/service-pdfs/"+documentId+"/"+id+".pdf";
 const s=await target(req,m,objectKey);
 try{await s.client.send(new PutObjectCommand({Bucket:s.bucket,Key:s.objectKey,Body:bytes,ContentType:"application/pdf",Metadata:{sha256},IfNoneMatch:"*"}));}catch(e){if(!isConditionalObjectExists(e))throw e;}
 await assertStoredDocumentBytes(s.client,{bucket:s.bucket,objectKey:s.objectKey,expectedSha256:sha256,expectedBytes:bytes.length,contentType:"application/pdf",maxBytes:MAX,requirePdf:true});
 const saved=await rpc<{ok:boolean}>("register",{filename,sizeBytes:bytes.length,attachmentId:id,objectKey,sha256,documentKind,serverSecret:secret});
 if(!saved.ok||saved.payload?.ok!==true){const confirmed=await rpc<{attachments:{id:string;sha256:string;document_kind:string;size_bytes:number}[]}>("detail",{});if(!confirmed.ok||!confirmed.payload?.attachments?.some(a=>a.id===id&&a.sha256===sha256&&a.document_kind===documentKind&&Number(a.size_bytes)===bytes.length)){json(res,409,{error:saved.error||"Não foi possível vincular o PDF ao requerimento."});return;}}
 json(res,200,{ok:true,id});return;
 }
 if(b.operation==="read"){
 const attachmentId=String(b.attachmentId||"");if(!UUID.test(attachmentId)){json(res,400,{error:"Anexo inválido."});return;}
 const access=await rpc<{object_key:string;sha256:string;size_bytes:number;filename:string}>("read",{attachmentId});
 const row=access.payload;if(!access.ok||!row||row.object_key!=="municipalities/"+m+"/service-pdfs/"+documentId+"/"+attachmentId+".pdf"){json(res,403,{error:"Anexo não autorizado."});return;}
 const s=await target(req,m,row.object_key),o=await s.client.send(new GetObjectCommand({Bucket:s.bucket,Key:s.objectKey}));
 if(!o.Body||o.ContentLength!==Number(row.size_bytes)||Number(row.size_bytes)>MAX||o.ContentType!=="application/pdf")throw Error("Integridade do anexo");
 const chunks:Buffer[]=[];let size=0;for await(const part of o.Body as AsyncIterable<Uint8Array>){const c=Buffer.from(part);size+=c.length;if(size>MAX)throw Error("Limite");chunks.push(c);}
 const bytes=Buffer.concat(chunks);if(size!==Number(row.size_bytes)||createHash("sha256").update(bytes).digest("hex")!==row.sha256||bytes.subarray(0,5).toString()!=="%PDF-")throw Error("Integridade do anexo");
 res.statusCode=200;res.setHeader("Content-Type","application/pdf");res.setHeader("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(row.filename));res.setHeader("Cache-Control","private, no-store");res.setHeader("X-Content-Type-Options","nosniff");res.end(bytes);return;
 }
 json(res,400,{error:"Operação inválida."});
 }catch{json(res,503,{error:"Não foi possível confirmar o armazenamento ou a integridade do PDF."});}
}
