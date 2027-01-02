// @vitest-environment node
import {describe,expect,it} from "vitest";
import {jsPDF} from "jspdf";
import {PDFDocument} from "pdf-lib";
import {
 drawPremiumDocumentHeader,drawPremiumHash,drawPremiumVerification,
 wrapPremiumVerificationUrl,drawPremiumDocumentFooter,
} from "./premium-document-design";

const longQaOrigin="https://projetosigapro01-git-fix-homolog-53807b-roksparta8724s-projects.vercel.app";
const code="CR"+"A".repeat(32);
const url=longQaOrigin+"/v/"+code;
describe("SIGAPRO — padrão premium de documentos A4",()=>{
 it("não corta o endereço de verificação, preserva cada caractere e mantém link clicável",async()=>{
  const pdf=new jsPDF({unit:"mm",format:"a4"});
  drawPremiumDocumentHeader(pdf,{
   section:"Habitação e Regularização Fundiária",
   title:"Certidão de Regularização Fundiária",
   municipality:"Prefeitura de Campo Limpo Paulista",
   protocol:"PM-2026-00006",
  });
  const lines=wrapPremiumVerificationUrl(pdf,url,114,8.6,4);
  expect(lines.length).toBeGreaterThan(1);
  expect(lines.join("")).toBe(url);
  drawPremiumVerification(pdf,{url,code,y:132,height:67,qrSize:44});
  drawPremiumHash(pdf,"SHA-256 do PDF original","a".repeat(64),210);
  drawPremiumHash(pdf,"SHA-256 da assinatura","b".repeat(64),231);
  drawPremiumDocumentFooter(pdf,{module:"REURB",page:2,total:2,qa:true});
  const bytes=Buffer.from(pdf.output("arraybuffer"));
  const parsed=await PDFDocument.load(bytes);
  expect(parsed.getPageCount()).toBe(1);
  const annotation=parsed.getPage(0).node.Annots();
  expect(annotation?.size()).toBe(1);
  expect(bytes.subarray(0,5).toString("ascii")).toBe("%PDF-");
 });
 it("rejeita QR excessivamente longo e hash inválido em vez de cortar campos",()=>{
  const pdf=new jsPDF({unit:"mm",format:"a4"});
  expect(()=>drawPremiumHash(pdf,"SHA-256","INVALIDO",210)).toThrow("PREMIUM_DOCUMENT_HASH_INVALID");
  expect(()=>wrapPremiumVerificationUrl(pdf,"https://example.org/"+ "x".repeat(2500),110,8.6,4)).toThrow("PREMIUM_DOCUMENT_URL_OVERFLOW");
 });
});
