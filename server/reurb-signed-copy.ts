import {createHash} from "node:crypto";
import {PDFDocument} from "pdf-lib";
import {jsPDF} from "jspdf";
import {drawVerificationQr} from "./municipal-license-signature.js";

export type CrfEvidence={
 valid:boolean; artifact_type:string; authentication:string; verification_code:string;
 protocol:string; municipality_name:string; pdf_sha256:string; artifact_hash:string;
 signers:{name:string;title:string;signed_at:string}[];
};

export async function renderCrfCopy(source:Buffer,e:CrfEvidence,origin:string,qa:boolean){
 const signer=e.signers?.[0];
 const signedAt=new Date(signer?.signed_at);
 const url=new URL("/v/"+e.verification_code,origin);
 if(!e.valid||e.artifact_type!=="reurb_crf"||e.authentication!=="password_reauthenticated_sigapro"||
    !/^CR[A-F0-9]{32}$/.test(e.verification_code)||!e.protocol||!e.municipality_name||
    !signer?.name||!signer.title||!Number.isFinite(signedAt.getTime())||
    url.protocol!=="https:"||url.username||url.password||!/^[a-f0-9]{64}$/.test(e.artifact_hash)||
    source.length>3000000||createHash("sha256").update(source).digest("hex")!==e.pdf_sha256)
   throw Error("CRF_EVIDENCE_INVALID");
 const document=await PDFDocument.load(source,{updateMetadata:false,throwOnInvalidObject:true});
 const pages=document.getPageCount();
 if(!pages||pages>1000)throw Error("CRF_PAGES_INVALID");
 const pdf=new jsPDF({format:"a4",unit:"mm",compress:true});
 pdf.setCreationDate(signedAt);pdf.setFileId(e.artifact_hash.slice(0,32).toUpperCase());
 function write(t:string,x:number,y:number,size:number,bold=false,width=172,maxLines=1){
  pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);
  const lines=pdf.splitTextToSize(t.replace(/\s+/g," ").trim(),width);
  if(lines.length>maxLines)throw Error("CRF_LAYOUT_OVERFLOW");
  pdf.text(lines,x,y);
 }
 pdf.setFillColor(19,48,71);pdf.rect(0,0,210,41,"F");pdf.setTextColor(255,255,255);
 write("SIGAPRO   /   HABITAÇÃO E REGULARIZAÇÃO FUNDIÁRIA",18,14,9,true);
 write("Certidão de Regularização Fundiária",18,29,19,true);
 pdf.setTextColor(19,48,71);
 write(e.municipality_name,18,53,12,true,174,2);
 write("Protocolo "+e.protocol+"   |   "+pages+" pág. de conteúdo   |   Folha de assinatura",18,68,10);
 pdf.setDrawColor(184,204,215);pdf.line(18,76,192,76);
 pdf.setTextColor(7,100,91);
 write("Assinatura eletrônica institucional",18,89,15,true);
 pdf.setTextColor(19,48,71);
 write(signer.name,18,102,12,true,174,3);
 write(signer.title,18,120,10,false,174,2);
 write("Identidade confirmada por senha pessoal em "+signedAt.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+" (Brasília).",18,135,9);
 pdf.setFillColor(241,246,249);pdf.roundedRect(18,145,174,51,3,3,"F");
 drawVerificationQr(pdf,url.href,22,150,41);
 pdf.setTextColor(19,48,71);
 write("Verificação do documento",68,157,11,true);
 write(e.verification_code,68,166,9,true);
 write(url.href,68,175,8,false,119,4);
 pdf.link(18,145,174,51,{url:url.href});
 write("SHA-256 do PDF original",18,208,9,true);
 write(e.pdf_sha256,18,215,8);
 write("SHA-256 do registro de assinatura",18,226,9,true);
 write(e.artifact_hash,18,233,8);
 write("Esta via reúne o conteúdo da CRF e a assinatura registrada no SIGAPRO. Para conferir a integridade, acesse o QR Code e selecione esta via ou o PDF original. Assinatura institucional sem certificado ICP-Brasil incorporado.",18,246,9,false,174,4);
 if(qa){pdf.setTextColor(150,45,34);write("HOMOLOGAÇÃO — SEM VALIDADE ADMINISTRATIVA OU REGISTRAL",18,271,10,true);}
 pdf.setDrawColor(184,204,215);pdf.line(18,278,192,278);
 pdf.setTextColor(58,85,105);write("SIGAPRO Municipal    /    REURB",18,286,8,true);
 write("Página "+(pages+1)+" de "+(pages+1),151,286,8);
 const seal=await PDFDocument.load(pdf.output("arraybuffer"),{updateMetadata:false});
 const [last]=await document.copyPages(seal,[0]);
 document.addPage(last);
 const bytes=Buffer.from(await document.save({updateFieldAppearances:false,addDefaultPage:false}));
 if(bytes.length>4000000)throw Error("CRF_COPY_SIZE");
 return bytes;
}
