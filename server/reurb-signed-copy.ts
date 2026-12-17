import {createHash} from "node:crypto";
import {PDFDocument} from "pdf-lib";
import {jsPDF} from "jspdf";
import {
 documentPalette,drawPremiumDocumentHeader,drawPremiumDocumentFooter,
 drawPremiumVerification,drawPremiumHash,
} from "./premium-document-design.js";

export type CrfEvidence={
 valid:boolean; artifact_type:string; authentication:string; verification_code:string;
 protocol:string; municipality_name:string; pdf_sha256:string; artifact_hash:string;
 signers:{name:string;title:string;signed_at:string}[];
};

/**
 * The original CRF is immutable. Append a new institutional signature sheet
 * without flattening, re-rasterising or altering the certified source pages.
 */
export async function renderCrfCopy(source:Buffer,e:CrfEvidence,origin:string,qa:boolean){
 const signer=e.signers?.[0],signedAt=new Date(signer?.signed_at);
 const url=new URL("/v/"+e.verification_code,origin);
 if(!e.valid||e.artifact_type!=="reurb_crf"||e.authentication!=="password_reauthenticated_sigapro"||
    !/^CR[A-F0-9]{32}$/.test(e.verification_code)||!e.protocol||!e.municipality_name||
    !signer?.name||!signer.title||!Number.isFinite(signedAt.getTime())||
    url.protocol!=="https:"||url.username||url.password||
    !/^[a-f0-9]{64}$/.test(e.artifact_hash)||!/^[a-f0-9]{64}$/.test(e.pdf_sha256)||
    source.length>3000000||createHash("sha256").update(source).digest("hex")!==e.pdf_sha256)
   throw Error("CRF_EVIDENCE_INVALID");
 const document=await PDFDocument.load(source,{updateMetadata:false,throwOnInvalidObject:true});
 const pages=document.getPageCount();
 if(!pages||pages>1000)throw Error("CRF_PAGES_INVALID");
 const pdf=new jsPDF({format:"a4",unit:"mm",compress:true});
 pdf.setCreationDate(signedAt);pdf.setFileId(e.artifact_hash.slice(0,32).toUpperCase());
 pdf.setProperties({title:"CRF — Folha de assinatura — "+e.protocol,
   subject:"Cópia com assinatura eletrônica institucional",author:"SIGAPRO Municipal"});
 const write=(t:string,x:number,y:number,size:number,bold=false,width=174,maxLines=2)=>{
  pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);
  const lines=pdf.splitTextToSize(t.replace(/\s+/g," ").trim(),width) as string[];
  if(!lines.length||lines.length>maxLines)throw Error("CRF_LAYOUT_OVERFLOW");
  pdf.text(lines,x,y,{lineHeightFactor:1.2});
  return lines.length;
 };
 drawPremiumDocumentHeader(pdf,{
  section:"Habitação e Regularização Fundiária",
  title:"Certidão de Regularização Fundiária",
  municipality:e.municipality_name,
  protocol:e.protocol+"   |   "+pages+" pág. de conteúdo   |   Folha de assinatura",
 });
 pdf.setTextColor(...documentPalette.teal);
 write("ASSINATURA ELETRÔNICA INSTITUCIONAL",18,84,13,true,174,1);
 pdf.setTextColor(...documentPalette.navy);
 write(signer.name,18,98,12.8,true,174,2);
 write(signer.title,18,110,10.1,false,174,2);
 const when=signedAt.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
 write("Identidade confirmada por senha pessoal em "+when+" (Brasília).",18,122,9.5,false,174,2);
 drawPremiumVerification(pdf,{url:url.href,code:e.verification_code,y:132,height:67,qrSize:44});
 drawPremiumHash(pdf,"SHA-256 do PDF original",e.pdf_sha256,210);
 drawPremiumHash(pdf,"SHA-256 do registro de assinatura",e.artifact_hash,231);
 pdf.setFont("helvetica","normal");pdf.setFontSize(9.2);pdf.setTextColor(...documentPalette.ink);
 const explanation="Esta via reúne a CRF original e sua assinatura registrada no SIGAPRO. "+
  "Confira a integridade pelo QR Code. Assinatura institucional sem certificado ICP-Brasil incorporado ao PDF.";
 const lines=pdf.splitTextToSize(explanation,174) as string[];
 if(lines.length>3)throw Error("CRF_LAYOUT_OVERFLOW");
 pdf.text(lines,18,249,{lineHeightFactor:1.2});
 drawPremiumDocumentFooter(pdf,{module:"REURB",page:pages+1,total:pages+1,qa});
 const seal=await PDFDocument.load(pdf.output("arraybuffer"),{updateMetadata:false});
 const [last]=await document.copyPages(seal,[0]);
 document.addPage(last);
 const bytes=Buffer.from(await document.save({updateFieldAppearances:false,addDefaultPage:false}));
 if(bytes.length>4000000)throw Error("CRF_COPY_SIZE");
 return bytes;
}
