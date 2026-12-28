import {describe,expect,it} from "vitest";
import {readFileSync,writeFileSync} from "node:fs";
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
 guia:{numeroGuia:"DAM-PRE-20261227-QA252ABC",processReference:"QA252ABC/2026",preProtocolReference:true,dataDocumento:"2026-12-27",vencimento:"2026-12-29",proprietario:"Titular fictício do processo administrativo",profissionalResponsavel:"Profissional fictício responsável",observacao:"Documento de arrecadação municipal vinculado à abertura do protocolo administrativo.",valorDocumento:1,valorCobrado:1,bankEnvironment:"production",nonPayablePreview:true,codigoBarras:barcode,linhaDigitavel:line,pixPayload:pix},
 itens:[{ano:2026,divida:"Guia de Recolhimento de Protocolo",tabela:"DAM",principal:1,multa:0,juros:0,correcao:0,total:1}],
};
function save(pdf:Awaited<ReturnType<typeof createGuidePdf>>,name:string){
 if(process.env.SIGAPRO_PDF_RENDER_QA==="true")writeFileSync("/tmp/"+name+".pdf",Buffer.from(pdf.output("arraybuffer")));
}
describe("DAM institucional vetorial A4 com duas vias e códigos do provedor",()=>{
 it("imprime o logotipo cadastrado e duas vias destacáveis na mesma página",async()=>{
  // Use a small valid image in CI; the render QA may supply the actual
  // municipality's already configured header asset for visual inspection.
  const fixture="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAWElEQVR4nGP8//8/Ay0BE01NHxYWsGAKSfgVkW3ci019aCJDP4gGIg4wwcWcx1jF9afIEtQ79INo1IJRC0YtGLVgRFhAVH1ATLmPCwz9IBr6FjCONn4JAQC1FQ0fxFrN9QAAAABJRU5ErkJggg==";
  const path=process.env.SIGAPRO_PDF_QA_LOGO;
  const logoUrl=path?"data:image/jpeg;base64,"+readFileSync(path).toString("base64"):fixture;
  const props={...sample,prefeitura:{...sample.prefeitura,logoUrl}};
  const preview=await createGuidePdf(props);
  expect(preview.getNumberOfPages()).toBe(1);
  const page=(preview.internal as unknown as {pages:string[][]}).pages[1].join("\n");
  expect(page).toContain("VIA DO CONTRIBUINTE");
  expect(page).toContain("CORTE AQUI");
  expect(page).toContain("FICHA DE COMPENSA");
  expect(page.match(/\/I\d+ Do/g)?.length).toBe(2);
  expect(page).not.toContain(line);
  save(preview,"v253-crest-preview");
  const issued=await createGuidePdf({...props,guia:{...props.guia,nonPayablePreview:false,bankName:"Banco QA",bankReference:"QA-FICTICIO",bankPaymentId:"PAG-QA",bankInstructions:"Amostra de teste — não pagar."}});
  expect(issued.getNumberOfPages()).toBe(1);
  const issuedPage=(issued.internal as unknown as {pages:string[][]}).pages[1].join("\n");
  expect(issuedPage).toContain("BOLETO");
  expect(issuedPage).toContain("QR CODE");
  expect(issuedPage.match(/\/I\d+ Do/g)?.length).toBe(2);
  save(issued,"v253-crest-boleto-pix");
 });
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
 it("mantém uma via Pix legível separada do boleto e preserva a referência original",async()=>{
  const props={...sample,guia:{...sample.guia,nonPayablePreview:false,codigoBarras:undefined,linhaDigitavel:undefined,bankName:"Mercado Pago QA",bankReference:"ORD-QA",bankPaymentId:"PAY-QA"}};
  const pdf=await createGuidePdf(props);
  expect(pdf.getNumberOfPages()).toBe(1);
  const page=(pdf.internal as unknown as {pages:string[][]}).pages[1].join("\n");
  expect(page).toContain("VIA DE PAGAMENTO PIX");
  expect(page).toContain("DAM-PRE-20261227-QA252ABC");
  expect(page).toContain("QA252ABC/2026");
  expect(page).not.toContain("BOLETO BANC");
  save(pdf,"v257-pix-only");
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
