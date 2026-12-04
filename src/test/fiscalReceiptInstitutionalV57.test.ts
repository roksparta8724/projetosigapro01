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

it("V78 mantém orientação no rodapé da última folha e preserva o texto da manifestação",async()=>{
 const receipt=await createFiscalReceipt(data,"",new Date("2026-12-04T11:00:00Z"));
 const pages=(receipt.internal as unknown as {pages:string[][]}).pages;
 const page=pages[1].join("\n");expect(page).toContain("AO SOLICITANTE");expect(page).toContain("de teste.");expect(page).toContain("FISC-000001/2026");
 const long=await createFiscalReceipt({...data,case:{...data.case,body:("Manifestação extensa de teste. ").repeat(400)}});
 const longPages=(long.internal as unknown as {pages:string[][]}).pages.slice(1).map(p=>p.join("\n"));
 expect(longPages.length).toBeGreaterThan(1);expect(longPages.slice(0,-1).every(p=>!p.includes("AO SOLICITANTE"))).toBe(true);expect(longPages.at(-1)).toContain("AO SOLICITANTE");
});
