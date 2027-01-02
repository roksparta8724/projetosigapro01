import {jsPDF} from "jspdf";
import {drawVerificationQr} from "./municipal-license-signature.js";

/**
 * SIGAPRO official-document signature sheet — A4 millimetres.
 * One navy/teal identity for newly issued CRF and predial certificates.
 * This module only draws the document; it never changes a signed source,
 * verification code, legal authority, PDF digest or archived record.
 */
export const documentPalette={
 navy:[19,48,71] as const,
 teal:[7,100,91] as const,
 ink:[24,45,64] as const,
 muted:[75,100,119] as const,
 line:[191,207,218] as const,
 soft:[240,246,250] as const,
 warning:[155,43,32] as const,
 white:[255,255,255] as const,
};
type Color=readonly [number,number,number];
function textColor(pdf:jsPDF,c:Color){pdf.setTextColor(...c);}
function fill(pdf:jsPDF,c:Color){pdf.setFillColor(...c);}
export function drawPremiumDocumentHeader(
 pdf:jsPDF,options:{section:string;title:string;municipality:string;protocol:string},
){
 fill(pdf,documentPalette.navy);pdf.rect(0,0,210,41,"F");
 fill(pdf,documentPalette.teal);pdf.rect(0,40,210,1.4,"F");
 textColor(pdf,documentPalette.white);pdf.setFont("helvetica","bold");pdf.setFontSize(9.2);
 pdf.text("SIGAPRO  /  "+options.section.toUpperCase(),18,14);
 pdf.setFontSize(18);
 const headings=pdf.splitTextToSize(options.title,174) as string[];
 if(headings.length!==1)throw Error("PREMIUM_DOCUMENT_HEADER_OVERFLOW");
 pdf.text(headings[0],18,29);
 textColor(pdf,documentPalette.navy);pdf.setFontSize(11.5);
 const municipality=pdf.splitTextToSize(options.municipality,174) as string[];
 if(municipality.length>2)throw Error("PREMIUM_DOCUMENT_MUNICIPALITY_OVERFLOW");
 pdf.text(municipality,18,52);
 pdf.setFont("helvetica","normal");pdf.setFontSize(9.4);
 pdf.text("Protocolo  "+options.protocol,18,66);
 pdf.setDrawColor(...documentPalette.line);pdf.setLineWidth(.18);pdf.line(18,72,192,72);
}
export function drawPremiumHash(pdf:jsPDF,label:string,value:string,y:number){
 if(!/^[a-f0-9]{64}$/i.test(value))throw Error("PREMIUM_DOCUMENT_HASH_INVALID");
 textColor(pdf,documentPalette.navy);pdf.setFont("helvetica","bold");pdf.setFontSize(9.3);
 pdf.text(label,18,y);
 pdf.setFont("courier","normal");pdf.setFontSize(10.1);
 if(pdf.getTextWidth(value)>174)throw Error("PREMIUM_DOCUMENT_HASH_OVERFLOW");
 pdf.text(value.toLowerCase(),18,y+7.4);
}
/** Wrap even a very long URL *character by character*: no clipping, ellipsis or hash loss. */
export function wrapPremiumVerificationUrl(pdf:jsPDF,value:string,width:number,size:number,maxLines:number){
 pdf.setFont("helvetica","normal");pdf.setFontSize(size);
 const result:string[]=[];let line="";
 for(const character of value){
  if(pdf.getTextWidth(line+character)>width){
   if(!line)throw Error("PREMIUM_DOCUMENT_URL_OVERFLOW");
   result.push(line);line=character;
  }else line+=character;
 }
 if(line)result.push(line);
 if(!result.length||result.length>maxLines)throw Error("PREMIUM_DOCUMENT_URL_OVERFLOW");
 return result;
}
export function drawPremiumVerification(
 pdf:jsPDF,options:{url:string;code:string;y:number;height:number;qrSize:number;compact?:boolean},
){
 const {url,code,y,height,qrSize}=options,compact=Boolean(options.compact);
 const x=18,textX=compact?59:73,available=192-textX-5;
 if(!/^https:\/\//.test(url)||!code||y<75||y+height>273||qrSize>height-8)
  throw Error("PREMIUM_DOCUMENT_VERIFICATION_INVALID");
 fill(pdf,documentPalette.soft);pdf.roundedRect(x,y,174,height,3,3,"F");
 drawVerificationQr(pdf,url,22,y+4,qrSize);
 textColor(pdf,documentPalette.navy);
 pdf.setFont("helvetica","bold");pdf.setFontSize(compact?9.2:10.8);
 pdf.text("Verificação do documento",textX,y+8.5);
 pdf.setFontSize(compact?8.1:10.2);
 if(pdf.getTextWidth(code)>available)throw Error("PREMIUM_DOCUMENT_CODE_OVERFLOW");
 pdf.text(code,textX,y+(compact?16:19));
 pdf.setFont("helvetica","normal");
 pdf.setFontSize(compact?7.8:8.9);
 textColor(pdf,documentPalette.muted);
 pdf.text("Endereço oficial de conferência",textX,y+(compact?22.5:28));
 const urlSize=compact?7.6:8.6;
 const lines=wrapPremiumVerificationUrl(pdf,url,available,urlSize,compact?3:4);
 textColor(pdf,documentPalette.ink);pdf.setFont("helvetica","normal");pdf.setFontSize(urlSize);
 const lineHeight=compact?4.1:4.7;
 const base=y+(compact?28:36);
 if(base+(lines.length-1)*lineHeight>y+height-3)throw Error("PREMIUM_DOCUMENT_URL_CLIPPED");
 pdf.text(lines,textX,base,{lineHeightFactor:1.15});
 pdf.link(x,y,174,height,{url});
}
export function drawPremiumDocumentFooter(
 pdf:jsPDF,options:{module:string;page:number;total:number;qa:boolean},
){
 if(options.qa){
  pdf.setFont("helvetica","bold");pdf.setFontSize(9.1);
  textColor(pdf,documentPalette.warning);
  pdf.text("HOMOLOGAÇÃO — SEM VALIDADE ADMINISTRATIVA OU REGISTRAL",18,272);
 }
 pdf.setDrawColor(...documentPalette.line);pdf.setLineWidth(.15);pdf.line(18,279,192,279);
 pdf.setFont("helvetica","bold");pdf.setFontSize(8);
 textColor(pdf,documentPalette.muted);
 pdf.text("SIGAPRO Municipal  /  "+options.module,18,286);
 pdf.setFont("helvetica","normal");
 pdf.text("Página "+options.page+" de "+options.total,192,286,{align:"right"});
}
