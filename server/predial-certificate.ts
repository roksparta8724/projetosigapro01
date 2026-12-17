import {createHash} from "node:crypto";
import {GetObjectCommand,PutObjectCommand} from "@aws-sdk/client-s3";
import {jsPDF} from "jspdf";
import {
 documentPalette,drawPremiumDocumentHeader,drawPremiumDocumentFooter,
 drawPremiumHash,drawPremiumVerification,
} from "./premium-document-design.js";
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

/** Render only a new certificate. Archived original bytes, hash and R2 paths are immutable. */
export function renderPredialCertificate(
 s:PredialSnapshot,hash:string,qa:boolean,origin="https://sigapromunicipal.com.br",
){
 if(![s.municipalityId,s.caseId,s.signerId,s.certificateId].every(x=>UUID.test(x))||
    !HASH.test(hash)||s.documentType!=="certidao_numeracao_predial"||
    s.method!=="password_reauthenticated_sigapro"||
    !Number.isFinite(Date.parse(s.signedAt))||!s.municipalityName||!s.protocol||
    !s.signerName||!s.signerTitle)throw Error("CERTIFICATE_SNAPSHOT_INVALID");
 const base=new URL(origin);
 if(base.protocol!=="https:"||base.username||base.password)throw Error("CERTIFICATE_ORIGIN_INVALID");
 const code="NP"+s.certificateId.replace(/-/g,"").toUpperCase();
 const link=new URL("/v/"+code,base).href;
 // Keep searchable PDF text and existing byte-level legal-warning checks.\n const pdf=new jsPDF({format:"a4",unit:"mm"});
 pdf.setCreationDate(new Date(s.signedAt));pdf.setFileId(hash.slice(0,32).toUpperCase());
 pdf.setProperties({title:"Certidão de Numeração Predial — "+s.protocol,
   author:"SIGAPRO Municipal",subject:"Certidão institucional com confirmação eletrônica"});
 const header=()=>drawPremiumDocumentHeader(pdf,{
   section:"Urbanismo e Cadastro Imobiliário",title:"Certidão de Numeração Predial",
   municipality:s.municipalityName,protocol:s.protocol,
 });
 const ink=()=>pdf.setTextColor(...documentPalette.ink);
 function field(x:number,y:number,width:number,label:string,value:string,highlight=false){
  const v=String(value||"Não informado").replace(/\s+/g," ").trim();
  pdf.setFont("helvetica",highlight?"bold":"normal");pdf.setFontSize(highlight?15:9.9);
  const lines=pdf.splitTextToSize(v,width-11) as string[];
  if(!lines.length||lines.length>9)throw Error("CERTIFICATE_LAYOUT_OVERFLOW");
  const height=Math.max(highlight?22:21,12+lines.length*(highlight?6.6:5.1));
  if(y+height>267)throw Error("CERTIFICATE_LAYOUT_OVERFLOW");
  pdf.setFillColor(...(highlight?[230,243,239] as const:documentPalette.soft));
  pdf.setDrawColor(...documentPalette.line);pdf.setLineWidth(.12);
  pdf.roundedRect(x,y,width,height,2.2,2.2,"FD");
  pdf.setFont("helvetica","bold");pdf.setFontSize(7.8);
  pdf.setTextColor(...(highlight?documentPalette.teal:documentPalette.muted));
  pdf.text(label.toUpperCase(),x+5,y+6.5);
  ink();pdf.setFont("helvetica",highlight?"bold":"normal");
  pdf.setFontSize(highlight?15:9.9);
  pdf.text(lines,x+5,y+14,{lineHeightFactor:1.2});
  return height;
 }
 header();
 if(qa){pdf.setTextColor(...documentPalette.warning);pdf.setFont("helvetica","bold");pdf.setFontSize(8.7);
  pdf.text("HOMOLOGAÇÃO — DOCUMENTO FICTÍCIO, SEM VALIDADE ADMINISTRATIVA",18,82);}
 pdf.setFont("helvetica","normal");pdf.setFontSize(10);ink();
 const lead="Certifica-se, conforme conferência cadastral e conclusão do requerimento, "+
  "a numeração predial identificada a seguir.";
 const leadLines=pdf.splitTextToSize(lead,174) as string[];
 pdf.text(leadLines,18,qa?93:85,{lineHeightFactor:1.22});
 let y=(qa?93:85)+leadLines.length*5.3+8;
 const first=Math.max(
  field(18,y,84,"Requerente",s.applicant),
  field(108,y,84,"Inscrição imobiliária",s.inscription),
 );
 y+=first+5;
 y+=field(18,y,174,"Endereço do imóvel",s.address)+5;
 y+=field(18,y,174,"Numeração predial conferida",s.number,true);
 // Longer fields continue on a new A4 sheet instead of reducing fonts or
 // colliding with the verification/footnote section.
 if(y+94>269){pdf.addPage();header();y=84;}
 const baseY=y+1;
 pdf.setFont("helvetica","bold");pdf.setFontSize(11.2);
 pdf.setTextColor(...documentPalette.teal);
 pdf.text("ASSINATURA ELETRÔNICA INSTITUCIONAL",18,baseY);
 pdf.setTextColor(...documentPalette.navy);pdf.setFontSize(11);
 const signerLines=pdf.splitTextToSize(s.signerName,174) as string[];
 if(signerLines.length>1)throw Error("CERTIFICATE_SIGNER_OVERFLOW");
 pdf.text(signerLines,18,baseY+8);
 pdf.setFont("helvetica","normal");pdf.setFontSize(9.3);
 pdf.text(pdf.splitTextToSize(s.signerTitle,174),18,baseY+15);
 const when=new Date(s.signedAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
 pdf.setFontSize(8.9);ink();
 pdf.text("Identidade confirmada por senha pessoal em "+when+" (Brasília).",18,baseY+22);
 drawPremiumHash(pdf,"SHA-256 do registro eletrônico",hash,baseY+30);
 pdf.setFont("helvetica","normal");pdf.setFontSize(8.6);ink();
 const note="Documento eletrônico do SIGAPRO. Não constitui assinatura criptográfica "+
  "ICP-Brasil incorporada ao PDF.";
 const notes=pdf.splitTextToSize(note,174) as string[];
 if(notes.length>2)throw Error("CERTIFICATE_NOTE_OVERFLOW");
 pdf.text(notes,18,baseY+45,{lineHeightFactor:1.15});
 drawPremiumVerification(pdf,{
  url:link,code,y:baseY+54,height:39,qrSize:30,compact:true,
 });
 const count=pdf.getNumberOfPages();
 for(let page=1;page<=count;page++){
  pdf.setPage(page);
  drawPremiumDocumentFooter(pdf,{module:"Numeração Predial",page,total:count,qa});
 }
 return Buffer.from(pdf.output("arraybuffer"));
}
export async function archivePredialCertificate(req:ApiReq,s:PredialSnapshot,hash:string,qa:boolean,origin:string){
 const bytes=renderPredialCertificate(s,hash,qa,origin),pdfHash=digest(bytes),objectKey="municipalities/"+s.municipalityId+"/predial-certificates/"+s.caseId+"/"+pdfHash+".pdf";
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
