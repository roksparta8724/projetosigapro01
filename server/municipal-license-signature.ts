import {createHash} from "node:crypto";
import {PutObjectCommand} from "@aws-sdk/client-s3";
import {jsPDF} from "jspdf";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {QRCodeSVG} from "qrcode.react";
import {resolveServicePdfTarget} from "./municipal-license-storage.js";
import {servicePdfObjectId,isConditionalObjectExists} from "./municipal-service-upload-id.js";
import {assertStoredDocumentBytes} from "./document-storage-integrity.js";
import type {ApiReq} from "./municipal-storage.js";

export type LicenseSignatureSnapshot={version:number;method:string;documentType:string;municipalityId:string;municipalityName:string;caseId:string;protocol:string;verification:string;kind:string;title:string;applicant:string;activityTitle:string;address:string;activity?:string|null;startDate?:string|null;endDate?:string|null;publicEstimate?:number|null;conditions:string;legalBasis:string;decision:string;validUntil:string;feeBasis:string;signerId:string;signerName:string;signerTitle:string;signedAt:string;note:string};
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const HASH=/^[a-f0-9]{64}$/;
const MAX=3000000;
const digest=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const date=(v?:string|null)=>v&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v.split("-").reverse().join("/"):"—";
const clean=(value:unknown)=>Array.from(String(value??"")).map(char=>{const n=char.codePointAt(0)??0;if(n===9||n===10||n===13)return char;if(n<32)return "";return n<=255||[8211,8212,8216,8217,8220,8221,8226].includes(n)?char:"?";}).join("");
export function drawVerificationQr(pdf:jsPDF,url:string,x:number,y:number,size:number){
 // Use the same QR encoder as the browser, rendering its integer module runs as PDF vectors.
 const markup=renderToStaticMarkup(createElement(QRCodeSVG,{value:url,level:"M",size:128,marginSize:4,bgColor:"#ffffff",fgColor:"#111827"}));
 const vb=markup.match(/viewBox="0 0 (\d+) (\d+)"/);
 const paths=[...markup.matchAll(/<path\b[^>]*\bd="([^"]+)"[^>]*>/g)];
 const n=Number(vb?.[1]);const d=paths.at(-1)?.[1]??"";
 if(!Number.isInteger(n)||n<21||n!==Number(vb?.[2])||!d)throw Error("LICENSE_QR_INVALID");
 const runs=[...d.matchAll(/M(\d+)(?:\s+|,\s*)(\d+)\s*h(\d+)v1H(\d+)z/g)];
 if(!runs.length||runs.map(r=>r[0]).join("")!==d)throw Error("LICENSE_QR_PATH_INVALID");
 const unit=size/n;pdf.setFillColor(255,255,255);pdf.rect(x,y,size,size,"F");pdf.setFillColor(17,24,39);
 for(const r of runs){const [left,top,w,back]=r.slice(1).map(Number);if(left!==back||w<1||left+w>n||top>=n)throw Error("LICENSE_QR_RUN_INVALID");pdf.rect(x+left*unit,y+top*unit,w*unit,unit,"F");}
}
export function renderSignedMunicipalLicense(s:LicenseSignatureSnapshot,hash:string,origin:string,qa:boolean){
 if(!s||s.version!==1||s.method!=="password_reauthenticated_sigapro"||s.documentType!=="alvara_licenca"||![s.municipalityId,s.caseId,s.signerId,s.verification].every(v=>UUID.test(v))||!HASH.test(hash)||!Number.isFinite(Date.parse(s.signedAt))||!s.protocol||!s.signerName||!s.signerTitle||!s.decision||!s.validUntil)throw Error("LICENSE_SNAPSHOT_INVALID");
 const base=new URL(origin);if(base.protocol!=="https:"||base.username||base.password)throw Error("LICENSE_VERIFICATION_ORIGIN_INVALID");
 const verify=new URL("/verificar-alvara",base);verify.searchParams.set("codigo",s.verification);
 const pdf=new jsPDF({unit:"mm",format:"a4",compress:true});pdf.setProperties({title:clean(s.title+" — "+s.protocol),author:clean(s.municipalityName),subject:"Alvará municipal — assinatura eletrônica institucional"});
 pdf.setCreationDate(new Date(s.signedAt));pdf.setFileId(hash.slice(0,32).toUpperCase());
 let y=0;let page=0;
 const header=()=>{page++;pdf.setFillColor(20,43,65);pdf.rect(0,0,210,30,"F");pdf.setFillColor(23,122,132);pdf.rect(0,30,210,1.4,"F");pdf.setTextColor(255,255,255);pdf.setFont("helvetica","bold");pdf.setFontSize(12);const name=pdf.splitTextToSize(clean(s.municipalityName),174) as string[];pdf.text(name.slice(0,2),18,12);pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.text("SIGAPRO MUNICIPAL  |  LICENCIAMENTO E URBANISMO",18,25);pdf.setTextColor(30,41,59);y=41;if(qa){pdf.setFillColor(255,244,219);pdf.rect(18,y-5,174,9,"F");pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.setTextColor(133,77,14);pdf.text("HOMOLOGAÇÃO — DOCUMENTO FICTÍCIO SEM VALIDADE ADMINISTRATIVA",21,y+1);y+=11;pdf.setTextColor(30,41,59);}};
 const ensure=(height:number)=>{if(y+height>270){pdf.addPage();header();}};
 const body=(v:unknown,size=10)=>{pdf.setFont("helvetica","normal");pdf.setFontSize(size);pdf.setTextColor(30,41,59);const lines=pdf.splitTextToSize(clean(v)||"—",174) as string[];for(const line of lines){ensure(5.2);pdf.setFont("helvetica","normal");pdf.setFontSize(size);pdf.setTextColor(30,41,59);pdf.text(line,18,y);y+=5.2;}y+=3;};
 const label=(v:string)=>{ensure(12);pdf.setTextColor(21,92,111);pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.text(clean(v.toUpperCase()),18,y);y+=5;};
 const field=(name:string,value:unknown)=>{label(name);body(value);};
 header();pdf.setFont("helvetica","bold");pdf.setFontSize(18);pdf.setTextColor(20,43,65);for(const line of pdf.splitTextToSize(clean(s.title),174) as string[]){ensure(9);pdf.text(line,18,y);y+=8;}
 pdf.setFont("helvetica","bold");pdf.setFontSize(11);pdf.setTextColor(21,92,111);pdf.text(clean("Protocolo "+s.protocol+"  |  Validade "+date(s.validUntil)),18,y);y+=10;
 field("Requerente",s.applicant);field("Atividade / evento",s.activityTitle);field("Local autorizado",s.address);if(s.activity)field("Descrição",s.activity);if(s.startDate||s.endDate)field("Período",date(s.startDate)+" a "+date(s.endDate));if(s.publicEstimate!=null)field("Público estimado",String(s.publicEstimate));field("Fundamento legal",s.legalBasis);field("Condições da licença",s.conditions);field("Decisão administrativa",s.decision);field("Tratamento financeiro",s.feeBasis);field("Fundamento da publicação",s.note);
 ensure(69);pdf.setDrawColor(185,205,216);pdf.line(18,y,192,y);y+=8;label("Assinatura eletrônica institucional");body(s.signerName+" — "+s.signerTitle,11);body("Identidade confirmada por senha pessoal em "+new Date(s.signedAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+".",9);
 ensure(46);const qrY=y;drawVerificationQr(pdf,verify.href,18,qrY,32);pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.setTextColor(20,43,65);pdf.text("Verificação do documento",56,qrY+5);pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.text(pdf.splitTextToSize(clean(verify.href),136),56,qrY+11);pdf.text(pdf.splitTextToSize("SHA-256 do registro: "+hash,136),56,qrY+23);y=qrY+39;body("Assinatura eletrônica institucional registrada no SIGAPRO. Não constitui assinatura criptográfica ICP-Brasil incorporada ao PDF.",8);
 for(let i=1;i<=page;i++){pdf.setPage(i);pdf.setDrawColor(185,205,216);pdf.line(18,279,192,279);pdf.setTextColor(70,85,100);pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.text(clean(s.protocol+" • "+(qa?"HOMOLOGAÇÃO • ":"")+"Documento eletrônico SIGAPRO"),18,285);pdf.text(i+" / "+page,192,285,{align:"right"});}
 return Buffer.from(pdf.output("arraybuffer"));
}
export async function archiveSignedMunicipalLicense(req:ApiReq,s:LicenseSignatureSnapshot,hash:string,origin:string,qa:boolean){
 const bytes=renderSignedMunicipalLicense(s,hash,origin,qa),pdfHash=digest(bytes);
 if(bytes.length<6||bytes.length>MAX)throw Error("LICENSE_PDF_SIZE_INVALID");
 const attachmentId=servicePdfObjectId(s.municipalityId,s.caseId,"licenca_assinada",pdfHash),objectKey="municipalities/"+s.municipalityId+"/service-pdfs/"+s.caseId+"/"+attachmentId+".pdf";
 const target=await resolveServicePdfTarget(req,s.municipalityId,objectKey);
 try{try{await target.client.send(new PutObjectCommand({Bucket:target.bucket,Key:target.objectKey,Body:bytes,ContentType:"application/pdf",Metadata:{sha256:pdfHash},IfNoneMatch:"*"}),{abortSignal:AbortSignal.timeout(15000)});}catch(error){if(!isConditionalObjectExists(error))throw error;}
 await assertStoredDocumentBytes(target.client,{bucket:target.bucket,objectKey:target.objectKey,expectedSha256:pdfHash,expectedBytes:bytes.length,contentType:"application/pdf",maxBytes:MAX,requirePdf:true});
 return {attachmentId,objectKey,pdfHash,pdfBytes:bytes.length};
 }finally{target.client.destroy();}
}
