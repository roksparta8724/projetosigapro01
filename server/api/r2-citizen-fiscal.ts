import {createHash} from "node:crypto";
import {S3Client,PutObjectCommand,GetObjectCommand} from "@aws-sdk/client-s3";
import {callDataApiRpc,readBearer,readEnv,resolveMunicipalDocumentTarget,type ApiReq} from "../municipal-storage.js";
import {resolveR2Endpoint} from "../r2-runtime.js";
import {assertStoredDocumentBytes} from "../document-storage-integrity.js";
import {servicePdfObjectId,isConditionalObjectExists} from "../municipal-service-upload-id.js";
type Res=import("http").ServerResponse;
const MAX=3000000, UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const extensions:Record<string,string>={"application/pdf":"pdf","image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
export function fiscalAttachmentMime(bytes:Buffer):string{
 if(bytes.length>5&&bytes.subarray(0,5).toString("ascii")==="%PDF-"&&bytes.subarray(Math.max(0,bytes.length-2048)).includes(Buffer.from("%%EOF")))return "application/pdf";
 if(bytes.length>12&&bytes.subarray(0,3).equals(Buffer.from([255,216,255]))&&bytes.subarray(-2).equals(Buffer.from([255,217])))return "image/jpeg";
 if(bytes.length>20&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.subarray(-8,-4).toString("ascii")==="IEND")return "image/png";
 if(bytes.length>20&&bytes.subarray(0,4).toString("ascii")==="RIFF"&&bytes.subarray(8,12).toString("ascii")==="WEBP"&&bytes.readUInt32LE(4)+8===bytes.length)return "image/webp";
 return "";
}
function json(res:Res,status:number,data:unknown){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data));}
async function body(req:ApiReq){if(req.body&&typeof req.body==="object")return req.body as Record<string,unknown>;const chunks:Buffer[]=[];let size=0;if(typeof req.body==="string"){if(Buffer.byteLength(req.body)>4100000)throw Error("Limite excedido");return JSON.parse(req.body) as Record<string,unknown>;}for await(const part of req){const b=Buffer.from(part);size+=b.length;if(size>4100000)throw Error("Limite excedido");chunks.push(b);}return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string,unknown>;}
async function target(req:ApiReq,m:string,key:string){const bucket=readEnv("R2_BUCKET_DOCUMENTOS")||"sigapro-documentos";const own=await resolveMunicipalDocumentTarget(req,m,bucket,key);if(own)return own;const endpoint=resolveR2Endpoint();if(!endpoint||!readEnv("R2_ACCESS_KEY_ID")||!readEnv("R2_SECRET_ACCESS_KEY"))throw Error("Armazenamento indisponível");return {bucket,objectKey:key,client:new S3Client({region:"auto",endpoint,credentials:{accessKeyId:readEnv("R2_ACCESS_KEY_ID"),secretAccessKey:readEnv("R2_SECRET_ACCESS_KEY")}})};}
type Stored={id:string;object_key:string;sha256:string;size_bytes:number;filename:string;content_type:string};
export default async function handler(req:ApiReq,res:Res){
 if(req.method!=="POST"){json(res,405,{error:"Método inválido."});return;}
 if(!readBearer(req)){json(res,401,{error:"Autenticação necessária."});return;}
 try{
 const b=await body(req),m=String(b.municipalityId||"").toLowerCase(),caseId=String(b.caseId||"").toLowerCase();
 if(!UUID.test(m)||!UUID.test(caseId)){json(res,400,{error:"Protocolo inválido."});return;}
 const rpc=<T,>(a:string,payload:Record<string,unknown>)=>callDataApiRpc<T>(req,"citizen_fiscal_channel_v46",{m,a:"attachment_"+a,payload:{caseId,...payload}});
 const keyFor=(id:string,mime:string)=>"municipalities/"+m+"/citizen-fiscal/"+caseId+"/"+id+"."+extensions[mime];
 if(b.operation==="upload"){
 const filename=String(b.filename||"").trim(),encoded=String(b.base64||"");
 if(!filename||filename.length>180||/[\r\n/\\]/.test(filename)||encoded.length>4000000||!encoded){json(res,400,{error:"Selecione foto ou PDF de até 3 MB."});return;}
 const bytes=Buffer.from(encoded,"base64"),contentType=fiscalAttachmentMime(bytes);
 if(bytes.length>MAX||!contentType){json(res,415,{error:"Arquivo inválido. Use PDF, JPEG, PNG ou WebP de até 3 MB."});return;}
 const secret=readEnv("E_SIGNATURE_SERVER_SECRET");if(secret.length<32||createHash("sha256").update(secret).digest("hex")!=="b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd"){json(res,503,{error:"Serviço de anexos indisponível."});return;}
 const sha256=createHash("sha256").update(bytes).digest("hex"),meta={filename,sizeBytes:bytes.length,contentType,sha256};
 const permission=await rpc<{ok:boolean;id?:string}>("authorize_upload",meta);
 if(!permission.ok||permission.payload?.ok!==true){json(res,403,{error:"Não foi possível autorizar o envio. Confira a situação do protocolo e tente novamente."});return;}
 const id=permission.payload.id||servicePdfObjectId(m,caseId,"citizen-fiscal",sha256);
 if(!UUID.test(id))throw Error("Identificador inválido");
 const objectKey=keyFor(id,contentType),s=await target(req,m,objectKey);
 if(!permission.payload.id){try{await s.client.send(new PutObjectCommand({Bucket:s.bucket,Key:s.objectKey,Body:bytes,ContentType:contentType,Metadata:{sha256},IfNoneMatch:"*"}));}catch(e){if(!isConditionalObjectExists(e))throw e;}}
 await assertStoredDocumentBytes(s.client,{bucket:s.bucket,objectKey:s.objectKey,expectedSha256:sha256,expectedBytes:bytes.length,contentType,maxBytes:MAX,requirePdf:contentType==="application/pdf"});
 if(!permission.payload.id){
 const saved=await rpc<{ok:boolean;id:string}>("register",{...meta,attachmentId:id,objectKey,serverSecret:secret});
 if(!saved.ok||saved.payload?.ok!==true){const confirmed=await rpc<Stored>("read",{attachmentId:id});if(!confirmed.ok||confirmed.payload?.sha256!==sha256){json(res,409,{error:"Vínculo ainda não confirmado. Reenvie o mesmo arquivo."});return;}}
 }
 json(res,200,{ok:true,id});return;
 }
 if(b.operation==="read"){
 const attachmentId=String(b.attachmentId||"");if(!UUID.test(attachmentId)){json(res,400,{error:"Anexo inválido."});return;}
 const access=await rpc<Stored>("read",{attachmentId}),row=access.payload;
 if(!access.ok||!row||!extensions[row.content_type]||row.object_key!==keyFor(attachmentId,row.content_type)){json(res,403,{error:"Anexo não autorizado."});return;}
 const s=await target(req,m,row.object_key),o=await s.client.send(new GetObjectCommand({Bucket:s.bucket,Key:s.objectKey}));
 if(!o.Body||o.ContentLength!==Number(row.size_bytes)||Number(row.size_bytes)>MAX||o.ContentType!==row.content_type)throw Error("Integridade");
 const chunks:Buffer[]=[];let size=0;for await(const part of o.Body as AsyncIterable<Uint8Array>){const c=Buffer.from(part);size+=c.length;if(size>MAX)throw Error("Limite");chunks.push(c);}
 const bytes=Buffer.concat(chunks);if(size!==Number(row.size_bytes)||createHash("sha256").update(bytes).digest("hex")!==row.sha256||fiscalAttachmentMime(bytes)!==row.content_type)throw Error("Integridade");
 res.statusCode=200;res.setHeader("Content-Type",row.content_type);res.setHeader("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(row.filename));res.setHeader("Cache-Control","private, no-store");res.setHeader("X-Content-Type-Options","nosniff");res.end(bytes);return;
 }
 json(res,400,{error:"Operação inválida."});
 }catch{json(res,503,{error:"Não foi possível confirmar o armazenamento ou a integridade do anexo."});}
}
