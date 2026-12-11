import {createHash} from "node:crypto";
import {GetObjectCommand,PutObjectCommand} from "@aws-sdk/client-s3";
import {jsPDF} from "jspdf";
import {resolveServicePdfTarget} from "./municipal-license-storage.js";
import {assertStoredDocumentBytes} from "./document-storage-integrity.js";
import {isConditionalObjectExists} from "./municipal-service-upload-id.js";
import type {ApiReq} from "./municipal-storage.js";
export type PredialSnapshot={municipalityId:string;municipalityName:string;caseId:string;protocol:string;applicant:string;address:string;inscription:string;number:string;signerId:string;signerName:string;signerTitle:string;method:string;documentType:string;certificateId:string;signedAt:string};
export type PredialCertificate={id:string;municipality_id:string;request_id:string;snapshot:PredialSnapshot;snapshot_sha256:string;pdf_sha256:string;pdf_bytes:number;object_key:string;signed_at:string};
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const HASH=/^[a-f0-9]{64}$/;
const MAX=3000000;
const digest=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
export function renderPredialCertificate(s:PredialSnapshot,hash:string,qa:boolean){
 if(![s.municipalityId,s.caseId,s.signerId,s.certificateId].every(x=>UUID.test(x))||!HASH.test(hash)||s.documentType!=="certidao_numeracao_predial"||s.method!=="password_reauthenticated_sigapro"||!Number.isFinite(Date.parse(s.signedAt)))throw Error("CERTIFICATE_SNAPSHOT_INVALID");
 const pdf=new jsPDF({format:"a4",unit:"mm"});
 let y=23;
 const write=(value:string)=>{for(const line of pdf.splitTextToSize(value,174) as string[]){if(y>269){pdf.addPage();y=23;}pdf.text(line,18,y);y+=5.5;}y+=3;};
 pdf.setFontSize(11);write(s.municipalityName);
 pdf.setFontSize(16);write("CERTIDÃO DE NUMERAÇÃO PREDIAL");
 pdf.setFontSize(10);
 if(qa)write("HOMOLOGAÇÃO — DOCUMENTO FICTÍCIO, SEM VALIDADE ADMINISTRATIVA");
 write("Protocolo: "+s.protocol);
 write("Certifica-se, conforme conferência cadastral e conclusão do requerimento acima, a numeração predial registrada abaixo.");
 write("Requerente: "+s.applicant);write("Endereço: "+s.address);write("Inscrição imobiliária: "+s.inscription);
 pdf.setFontSize(13);write("Número predial conferido: "+s.number);pdf.setFontSize(10);
 write("Autoridade: "+s.signerName+" — "+s.signerTitle);
 write("Assinatura eletrônica institucional mediante confirmação de identidade e senha: "+new Date(s.signedAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}));
 write("Identificador da certidão: "+s.certificateId);write("SHA-256 do registro eletrônico: "+hash);
 write("Documento eletrônico registrado no SIGAPRO. Não constitui assinatura criptográfica ICP-Brasil incorporada ao PDF.");
 return Buffer.from(pdf.output("arraybuffer"));
}
export async function archivePredialCertificate(req:ApiReq,s:PredialSnapshot,hash:string,qa:boolean){
 const bytes=renderPredialCertificate(s,hash,qa),pdfHash=digest(bytes),objectKey="municipalities/"+s.municipalityId+"/predial-certificates/"+s.caseId+"/"+pdfHash+".pdf";
 if(bytes.length<6||bytes.length>MAX)throw Error("CERTIFICATE_SIZE_INVALID");
 const target=await resolveServicePdfTarget(req,s.municipalityId,objectKey);
 try{
  try{await target.client.send(new PutObjectCommand({Bucket:target.bucket,Key:target.objectKey,Body:bytes,ContentType:"application/pdf",Metadata:{sha256:pdfHash},IfNoneMatch:"*"}),{abortSignal:AbortSignal.timeout(15000)});}catch(error){if(!isConditionalObjectExists(error))throw error;}
  await assertStoredDocumentBytes(target.client,{bucket:target.bucket,objectKey:target.objectKey,expectedSha256:pdfHash,expectedBytes:bytes.length,contentType:"application/pdf",maxBytes:MAX,requirePdf:true});
  return {objectKey,pdfHash,pdfBytes:bytes.length};
 }finally{target.client.destroy();}
}
export async function readPredialCertificate(req:ApiReq,m:string,id:string,c:PredialCertificate){
 if(c.municipality_id!==m||c.request_id!==id||!UUID.test(c.id)||!HASH.test(c.pdf_sha256)||c.object_key!=="municipalities/"+m+"/predial-certificates/"+id+"/"+c.pdf_sha256+".pdf"||!Number.isSafeInteger(c.pdf_bytes)||c.pdf_bytes<6||c.pdf_bytes>MAX)throw Error("CERTIFICATE_RECORD_INVALID");
 const target=await resolveServicePdfTarget(req,m,c.object_key);
 try{
  const r=await target.client.send(new GetObjectCommand({Bucket:target.bucket,Key:target.objectKey}),{abortSignal:AbortSignal.timeout(15000)});
  if(!r.Body||r.ContentLength!==c.pdf_bytes||r.ContentType!=="application/pdf")throw Error("CERTIFICATE_METADATA_INVALID");
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of r.Body as AsyncIterable<Uint8Array>){const b=Buffer.from(chunk);size+=b.length;if(size>MAX||size>c.pdf_bytes)throw Error("CERTIFICATE_SIZE_INVALID");chunks.push(b);}
  const bytes=Buffer.concat(chunks);
  if(size!==c.pdf_bytes||digest(bytes)!==c.pdf_sha256||bytes.subarray(0,5).toString("ascii")!=="%PDF-")throw Error("CERTIFICATE_INTEGRITY_INVALID");
  return bytes;
 }finally{target.client.destroy();}
}
