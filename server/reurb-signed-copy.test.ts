// @vitest-environment node
import {describe,expect,it} from "vitest";
import {createHash} from "node:crypto";
import {jsPDF} from "jspdf";
import {PDFDocument} from "pdf-lib";
import {renderCrfCopy,type CrfEvidence} from "./reurb-signed-copy";
const original=new jsPDF();
original.text("Primeira pagina",20,20);original.addPage();original.text("Segunda pagina",20,20);
const source=Buffer.from(original.output("arraybuffer"));
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const e:CrfEvidence={valid:true,artifact_type:"reurb_crf",verification_code:"CR"+"A".repeat(32),authentication:"password_reauthenticated_sigapro",protocol:"QA-00006",municipality_name:"Prefeitura de Teste",pdf_sha256:sha(source),artifact_hash:"b".repeat(64),signers:[{name:"Responsável QA",title:"Autoridade de Habitação",signed_at:"2026-12-15T23:02:05Z"}]};
const origin="https://qa.example.org";
describe("CRF V226",()=>{
 it("acrescenta somente a folha de assinatura e mantém o original imutável",async()=>{
  const bytes=await renderCrfCopy(source,e,origin,true);
  expect(sha(source)).toBe(e.pdf_sha256);expect(sha(bytes)).not.toBe(e.pdf_sha256);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(3);
  expect(sha(await renderCrfCopy(source,e,origin,true))).toBe(sha(bytes));
 });
 it("renderiza endereço longo de QA sem cortar QR, hash nem folha assinada",async()=>{
  const qaOrigin="https://projetosigapro01-git-fix-homolog-53807b-roksparta8724s-projects.vercel.app";
  const bytes=await renderCrfCopy(source,{
   ...e,protocol:"PM-2026-00006",
   municipality_name:"Prefeitura de Campo Limpo Paulista",
   signers:[{name:"Autoridade de Habitação",title:"Diretoria de Habitação e Regularização Fundiária",signed_at:"2026-12-15T23:02:05Z"}],
  },qaOrigin,true);
  const pdf=await PDFDocument.load(bytes);
  expect(pdf.getPageCount()).toBe(3);
  expect(pdf.getPage(2).node.Annots()?.size()).toBe(1);
  expect(sha(source)).toBe(e.pdf_sha256);
 });
 it("recusa divergência, assinatura externa e evidência inválida",async()=>{
  for(const change of [{valid:false},{pdf_sha256:"0".repeat(64)},{authentication:"external_pdf_publication"},{verification_code:"CR123"}]){
   await expect(renderCrfCopy(source,{...e,...change},origin,true)).rejects.toThrow("CRF_EVIDENCE_INVALID");
  }
 });
});