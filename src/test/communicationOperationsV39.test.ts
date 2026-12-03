// @vitest-environment node
import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {createHash,webcrypto} from "node:crypto";
import {PDFDocument} from "pdf-lib";
import {createCommunicationHistoryPdf,type HistorySection} from "@/lib/communicationHistoryPdf";
import {communicationRoute,readCommunicationRoute} from "@/lib/communicationRouteContinuity";
const sql=readFileSync("neon/migrations/20261202_zzzzzz_communication_operations_v39.sql","utf8");
const ui=readFileSync("src/pages/saas/MunicipalTiAdministration.tsx","utf8");
describe("V39 tramitação e arquivo",()=>{it("encaminha lote em uma única operação, com cópias e prazo",()=>{expect(ui).toContain('("doc_forward_batch",{id,recipientId,folder:"comunicacoes",ccIds:');expect(sql).toContain("FOR cc_id IN SELECT");expect(sql).toContain("private.communication_forward_operational_v39");expect(sql).toContain("delivery_mode='cc'");});it("arquiva por unidade sem alterar original e preserva caixa na rota",()=>{expect(sql).toContain("PRIMARY KEY(municipality_id,document_id,department_id)");expect(sql).toContain("department_id=unit_id");expect(ui).toContain("Arquivar na unidade");expect(readCommunicationRoute(communicationRoute(new URLSearchParams(),{box:"archive"})).box).toBe("archive");});it("preserva assunto e processo da abertura no servidor",()=>{expect(sql).toContain("t.subject=btrim(payload->>'subject') AND t.process_id IS NOT DISTINCT FROM linked_process");});});
describe("V39 PDF integral",()=>{async function fixture(){if(!globalThis.crypto)Object.defineProperty(globalThis,"crypto",{value:webcrypto,configurable:true});const p=await PDFDocument.create();p.addPage([320,480]);p.addPage([420,580]);const bytes=await p.save();return {filename:"anexo.pdf",sha256:createHash("sha256").update(bytes).digest("hex"),bytes};}it("incorpora todas as páginas do arquivo e histórico",async()=>{const file=await fixture();const section:HistorySection={title:"Memorando 000001",metadata:"Origem: Unidade A",body:"Documento de teste.",history:["Encaminhamento → Unidade B"],attachments:[file]};const output=await PDFDocument.load(await createCommunicationHistoryPdf([section]));expect(output.getPageCount()).toBe(3);expect(output.getPage(1).getSize()).toEqual({width:320,height:480});expect(output.getPage(2).getSize()).toEqual({width:420,height:580});});it("rejeita anexo adulterado sem gerar arquivo parcial",async()=>{const file=await fixture();await expect(createCommunicationHistoryPdf([{title:"Memorando",metadata:"Origem",body:"Teste",history:[],attachments:[{...file,sha256:"0".repeat(64)}]}])).rejects.toThrow("Integridade do anexo divergente");});});

describe("Confirmações de operações institucionais",()=>{
 it("não emite confirmação genérica em consultas, navegação ou cancelamento",()=>{
  expect(ui).not.toContain('setNotice("Operação confirmada.")');
  expect(ui).toContain('async function run(action:()=>Promise<void>,success?:string)');
  expect(ui).toContain('await action();if(success)setNotice(success)');
  expect(ui).toContain('run(()=>readDoc(d.id))');
  expect(ui).toContain('setError(e instanceof Error?e.message:"Operação não confirmada.")');
 });
 it("exibe recibo acessível, dispensável, temporário e sem deslocar o conteúdo",()=>{
  const css=readFileSync("src/pages/saas/municipal-ti.css","utf8");
  expect(ui).toContain('window.setTimeout(()=>setNotice(""),5000)');
  expect(ui).toContain('window.clearTimeout(timeout)');
  expect(ui).toContain('aria-live="polite"');
  expect(ui).toContain('aria-label="Dispensar confirmação"');
  expect(css).toContain('.ti-operation-feedback{position:fixed');
  expect(css).toContain('@media print{.ti-operation-feedback{display:none!important}}');
 });
});
