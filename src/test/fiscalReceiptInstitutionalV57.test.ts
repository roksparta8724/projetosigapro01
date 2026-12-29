import {describe,it,expect} from "vitest";
import {createFiscalReceipt,validInstitutionCnpj,type FiscalReceiptData} from "@/lib/fiscalReceipt";
import {readFileSync} from "node:fs";
const data:FiscalReceiptData={case:{id:"case-1",number:1,created_at:"2026-12-03T19:39:18Z",subject:"Atendimento de teste",address:"Via pública",author_name:"Solicitante de teste",unit:"Fiscalização",body:"Descrição de uma manifestação de teste."},institution:{municipalityId:"municipality-1",name:"Prefeitura de Município de Teste",parentUnit:"Secretaria de Desenvolvimento Urbano, Meio Ambiente e Habitação",city:"Município de Teste",state:"SP",address:"Avenida de Teste, 255 - Jardim América",phone:"(11) 4000-0000",cnpj:"1255355",logoConfigured:false}};
describe("Comprovante fiscal institucional V57",()=>{
 it("emite uma folha A4 para um registro breve",async()=>{
  const pdf=await createFiscalReceipt(data,"",new Date("2026-12-04T11:00:00Z"));
  expect(pdf.getNumberOfPages()).toBe(1);
  expect(pdf.internal.pageSize.getWidth()).toBeCloseTo(210,0);
  expect(pdf.internal.pageSize.getHeight()).toBeCloseTo(297,0);
  expect(pdf.output("arraybuffer").byteLength).toBeGreaterThan(1500);
 });
 it("pagina manifestações extensas sem cortar linhas",async()=>{
  const pdf=await createFiscalReceipt({...data,case:{...data.case,body:("Descrição extensa da ocorrência, com detalhes para análise da fiscalização. ").repeat(120)}});
  expect(pdf.getNumberOfPages()).toBeGreaterThan(1);
 });
 it("não inventa brasão ou CNPJ",async()=>{
  expect(validInstitutionCnpj("1255355")).toBe("");
  expect(validInstitutionCnpj("00.000.000/0000-00")).toBe("");
  expect(validInstitutionCnpj("11.222.333/0001-81")).toBe("11.222.333/0001-81");
  await expect(createFiscalReceipt({...data,institution:{...data.institution,logoConfigured:true}})).rejects.toThrow("brasão oficial");
 });
 it("mantém vínculo do protocolo, unidade e município no banco",()=>{
  const s=readFileSync("neon/migrations/20261204_citizen_fiscal_receipt_v57.sql","utf8");
  expect(s).toContain("u.id=d.unit_id AND u.municipality_id=mu.id");
  expect(s).toContain("parent.municipality_id=mu.id");
  expect(s).toContain("WHERE mu.id=m");
 });
});

it("V78 mantém orientação na última folha e preserva o texto da manifestação",async()=>{
 const receipt=await createFiscalReceipt(data,"",new Date("2026-12-04T11:00:00Z"));
 const pages=(receipt.internal as unknown as {pages:string[][]}).pages;
 const page=pages[1].join("\n");expect(page).toContain("AO SOLICITANTE");expect(page).toContain("de teste.");expect(page).toContain("FISC-000001/2026");
 const long=await createFiscalReceipt({...data,case:{...data.case,body:("Manifestação extensa de teste. ").repeat(400)}});
 const longPages=(long.internal as unknown as {pages:string[][]}).pages.slice(1).map(p=>p.join("\n"));
 expect(longPages.length).toBeGreaterThan(1);expect(longPages.slice(0,-1).every(p=>!p.includes("AO SOLICITANTE"))).toBe(true);expect(longPages.at(-1)).toContain("AO SOLICITANTE");
});

it("V273 centraliza título e protocolo e alinha valores e rótulos",async()=>{
 const pdf=await createFiscalReceipt(data,"",new Date("2026-12-04T11:00:00Z"));
 const pages=(pdf.internal as unknown as {pages:string[][]}).pages;
 const textPosition=(value:string)=>{
  const command=pages[1].find(part=>part.includes("("+value+") Tj"));
  expect(command).toBeDefined();
  const result=command!.match(/([\d.]+) ([\d.]+) Td/);
  expect(result).not.toBeNull();
  return {x:Number(result![1])/pdf.internal.scaleFactor,y:Number(result![2])/pdf.internal.scaleFactor};
 };
 for(const [value,fontSize] of [["Comprovante de registro de manifestação",16],["FISC-000001/2026",14]] as const){
  pdf.setFont("helvetica","bold");pdf.setFontSize(fontSize);
  expect(textPosition(value).x+pdf.getTextWidth(value)/2).toBeCloseTo(105,1);
 }
 expect(Math.abs(textPosition("Solicitante").y-textPosition("Solicitante de teste").y)).toBeLessThan(.3);
 expect(Math.abs(textPosition("Assunto").y-textPosition("Atendimento de teste").y)).toBeLessThan(.3);
});

it("V273 preserva todos os fragmentos de campos extensos e manifestação, com orientação na última página",async()=>{
 const markers=Array.from({length:180},(_,i)=>"IDENTIFICADOR-"+String(i).padStart(3,"0"));
 const bodyMarkers=Array.from({length:240},(_,i)=>"MANIFESTACAO-"+String(i).padStart(3,"0"));
 const pdf=await createFiscalReceipt({...data,case:{...data.case,subject:markers.join(" "),body:bodyMarkers.join(" ")},
 institution:{...data.institution,email:"atendimento@municipio.exemplo.gov.br",parentUnit:"Secretaria de Desenvolvimento Urbano e Gestão Territorial"}});
 const pages=(pdf.internal as unknown as {pages:string[][]}).pages.slice(1).map(page=>page.join("\n"));
 expect(pages.length).toBeGreaterThan(2);
 const full=pages.join("\n");
 for(const marker of [...markers,...bodyMarkers])expect(full.split(marker)).toHaveLength(2);
 expect(full).toContain("Assunto \\(continuação\\)");
 expect(pages.slice(0,-1).every(p=>!p.includes("AO SOLICITANTE"))).toBe(true);
 expect(pages.at(-1)).toContain("AO SOLICITANTE");
 for(const page of pages)expect(page).toContain("FISC-000001/2026");
});

it("V275 inclui tipo, assunto classificado e período informado no comprovante original",async()=>{
 const pdf=await createFiscalReceipt({...data,case:{...data.case,nature_code:"denuncia",category_code:"ruido",occurrence_period:"Sexta à noite"}});
 const text=(pdf.internal as unknown as {pages:string[][]}).pages.slice(1).map(p=>p.join("\n")).join("\n");
 expect(text).toContain("Denúncia");expect(text).toContain("Som alto e perturbação do sossego");expect(text).toContain("Sexta à noite");
 expect(pdf.getNumberOfPages()).toBe(1);
});
