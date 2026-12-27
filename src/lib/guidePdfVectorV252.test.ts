import {describe,expect,it} from "vitest";
import {writeFileSync} from "node:fs";
import {createGuidePdf,guidePaymentMarks,guideQrGeometry} from "./guidePdf";
import {buildPixPayload} from "./pix";
import {barcodeFromDigitableLine} from "./bankCodes";
import type {GuiaRecolhimentoOficialProps} from "@/components/GuiaRecolhimentoOficial";

const pix=buildPixPayload({key:"qa@example.org",merchantName:"Prefeitura ficticia",merchantCity:"Cidade QA",amount:1,txid:"QA252"})!;
const line="23793388096060157364540663333335168400000300000";
const barcode=barcodeFromDigitableLine(line);
const sample:GuiaRecolhimentoOficialProps={
 prefeitura:{nome:"PREFEITURA MUNICIPAL — EXEMPLO",secretaria:"SECRETARIA DE DESENVOLVIMENTO URBANO, HABITAÇÃO E MEIO AMBIENTE",endereco:"Avenida Exemplo, 255 - Centro",telefone:"(11) 4000-0000",cadastroTitulo:"Cadastro eventual"},
 contribuinte:{nome:"Titular fictício do processo administrativo",cpfCnpj:"000.000.000-00",endereco:"Rua Exemplo de Conferência, 211 - Bairro Exemplo",numeroCadastro:"QA-001"},
 guia:{numeroGuia:"DAM-PRE-20261227-QA252ABC",dataDocumento:"2026-12-27",vencimento:"2026-12-29",proprietario:"Titular fictício do processo administrativo",profissionalResponsavel:"Profissional fictício responsável",observacao:"Documento de arrecadação municipal vinculado à abertura do protocolo administrativo.",valorDocumento:1,valorCobrado:1,bankEnvironment:"production",nonPayablePreview:true,codigoBarras:barcode,linhaDigitavel:line,pixPayload:pix},
 itens:[{ano:2026,divida:"Guia de Recolhimento de Protocolo",tabela:"DAM",principal:1,multa:0,juros:0,correcao:0,total:1}],
};
function save(pdf:Awaited<ReturnType<typeof createGuidePdf>>,name:string){
 if(process.env.SIGAPRO_PDF_RENDER_QA==="true")writeFileSync("/tmp/"+name+".pdf",Buffer.from(pdf.output("arraybuffer")));
}
describe("V252 DAM vetorial com A4 medido e códigos do provedor",()=>{
 it("renderiza a prévia em uma página A4 sem códigos de cobrança",async()=>{
  expect(guidePaymentMarks(sample)).toEqual({barcode:"",digitableLine:"",pix:""});
  const pdf=await createGuidePdf(sample);
  expect(pdf.getNumberOfPages()).toBe(1);
  expect(pdf.internal.pageSize.getWidth()).toBeCloseTo(210,1);
  expect(pdf.internal.pageSize.getHeight()).toBeCloseTo(297,1);
  expect(pdf.output("arraybuffer").byteLength).toBeLessThan(100000);
  save(pdf,"v252-preview");
 });
 it("desenha boleto e QR Pix juntos somente com o mesmo conjunto de dados fornecido",async()=>{
  const props={...sample,guia:{...sample.guia,nonPayablePreview:false,bankName:"Banco QA",bankReference:"ORDEM-QA252",bankPaymentId:"PAG-QA252",bankInstructions:"Documento fictício de teste, não utilizar para pagamento."}};
  expect(guidePaymentMarks(props)).toEqual({barcode,digitableLine:line,pix});
  const q=guideQrGeometry(pix);expect(q.size).toBeGreaterThan(25);expect(q.runs.length).toBeGreaterThan(100);
  expect(q.runs.every(r=>r.x>=4&&r.y>=4&&r.x+r.w<=q.size-4&&r.y<q.size-4)).toBe(true);
  const pdf=await createGuidePdf(props);expect(pdf.getNumberOfPages()).toBe(1);
  save(pdf,"v252-boleto-pix");
 });
 it("não cria QR Pix quando o provedor só enviou boleto e não inventa dígitos",async()=>{
  const props={...sample,guia:{...sample.guia,nonPayablePreview:false,pixPayload:"",bankName:"Banco QA",bankReference:"QA"}};
  expect(guidePaymentMarks(props).pix).toBe("");
  expect(guidePaymentMarks({...props,guia:{...props.guia,codigoBarras:"0".repeat(44)}}).barcode).toBe("");
  save(await createGuidePdf(props),"v252-boleto");
 });
 it("não mostra informação de produção em PDF isolado e rejeita QR inválido",async()=>{
  const props={...sample,guia:{...sample.guia,bankEnvironment:"test" as const,nonPayablePreview:false,qaSandboxPixPayload:""}};
  expect(guidePaymentMarks(props).pix).toBe("");
  expect(()=>guideQrGeometry("INVALIDO")).toThrow();
  expect(()=>guidePaymentMarks({...sample,guia:{...sample.guia,nonPayablePreview:false,valorCobrado:2}})).toThrow(/diverge/);
 });
 it("pagina textos extensos e muitos itens sem reduzir a legibilidade",async()=>{
  const props={...sample,contribuinte:{...sample.contribuinte,nome:"Titular com nome extenso ".repeat(9)},itens:Array.from({length:34},(_,i)=>({...sample.itens[0],divida:"Descrição extensa da cobrança "+(i+1)+" "+ "com detalhamento técnico ".repeat(3)})),guia:{...sample.guia,valorCobrado:34,valorDocumento:34}};
  const pdf=await createGuidePdf(props);expect(pdf.getNumberOfPages()).toBeGreaterThan(1);save(pdf,"v252-long");
 });
});
