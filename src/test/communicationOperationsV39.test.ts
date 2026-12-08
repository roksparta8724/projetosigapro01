// @vitest-environment node
import {describe,it,expect,vi} from "vitest";
import {readFileSync} from "node:fs";
import {createHash,webcrypto} from "node:crypto";
import {PDFDocument,PDFPage} from "pdf-lib";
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
  expect(ui).toContain('run(()=>readDoc(primary.id))');
  expect(ui).toContain('run(()=>readDoc(piece.id))');
  expect(ui).toContain('const primary=root??d');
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

import {isValidCpf,isValidCnpj,formatCnpj} from "@/lib/cpf";
describe("Canal direto da Fiscalização V46",()=>{
 it("valida CPF e CNPJ",()=>{expect(isValidCpf("529.982.247-25")).toBe(true);expect(isValidCpf("00000000000")).toBe(false);expect(isValidCnpj("11.222.333/0001-81")).toBe(true);expect(isValidCnpj("11.222.333/0001-82")).toBe(false);expect(formatCnpj("11222333000181")).toBe("11.222.333/0001-81");});
 it("protege o destino fixo, a identidade e o isolamento municipal",()=>{const sql=readFileSync("neon/migrations/20261203_zz_citizen_fiscal_channel_v46.sql","utf8");expect(sql).toContain("upper(code)='FISC'");expect(sql).toContain("c.author_id=p.id");expect(sql).toContain("c.unit_id=p.department_id");expect(sql).toContain("p.municipality_id IS DISTINCT FROM m");expect(sql).toContain("UNIQUE(municipality_id,author_id,request_key)");expect(sql).toContain("ENABLE ROW LEVEL SECURITY");const guard=readFileSync("neon/migrations/20261203_zzz_municipal_identity_v46.sql","utf8");expect(guard).toContain("p.municipality_id=NEW.municipality_id");expect(guard).toContain("pg_advisory_xact_lock");});
});

import {paperPageBreaks,officialCommunicationLogoPath} from "@/lib/communicationPaperCapture";
it("preserva os cards de assinatura inteiros durante a paginação",()=>{expect(paperPageBreaks(1800,1000,[[850,1100]])).toEqual([0,850,1800]);expect(paperPageBreaks(2100,1000,[])).toEqual([0,1000,2000,2100]);});
it("exporta a folha institucional real em vez de reconstruir o documento como texto",()=>{const thread=readFileSync("src/pages/saas/MunicipalCommunicationThread.tsx","utf8");const capture=readFileSync("src/lib/communicationPaperCapture.ts","utf8");const pdf=readFileSync("src/lib/communicationHistoryPdf.ts","utf8");expect(thread).toContain("<MunicipalCommunicationPaper key={exportSheet.id}");expect(thread).toContain("captureCommunicationPaper(doc.id)");expect(capture).toContain("html2canvas(paper");expect(pdf).toContain("pdf.embedPng(bytes)");expect(pdf).toContain("pdf.attach(file.bytes");});

it("impede a saída do relatório antigo na exportação institucional",async()=>{const section:HistorySection={title:"Despacho 2 – 000002/2026",metadata:"Origem",body:"Texto",history:[],attachments:[]};await expect(createCommunicationHistoryPdf([section],{requireInstitutionalPaper:true})).rejects.toThrow("folha institucional");const thread=readFileSync("src/pages/saas/MunicipalCommunicationThread.tsx","utf8");expect(thread).toContain('mode==="piece"?[documentId]');expect(thread).toContain('exportHistory("piece")');expect(thread).toContain('exportHistory("expedient")');expect(thread).toContain("requireInstitutionalPaper:true");});

it("sincroniza a primeira exportação, bloqueia cliques repetidos e mantém o PDF pronto",()=>{const thread=readFileSync("src/pages/saas/MunicipalCommunicationThread.tsx","utf8");expect(thread).toContain("if(exportLock.current||!loadOfficialDetail)return");expect(thread).toContain("flushSync(()=>setExportSheet");expect(thread).toContain("Consultando documentos oficiais");expect(thread).toContain("link.click()");expect(thread).toContain("downloadReady.url");expect(thread).not.toContain("disabled={exporting||actionsDisabled||loading} onClick={()=>void exportHistory");});

it("agrupa expedientes antes de paginar e preserva leitura individual",()=>{const sql=readFileSync("neon/migrations/20261203_zzzzzzzzzz_expedient_inbox_v51.sql","utf8");expect(sql).toContain("FROM filtered GROUP BY expediente_number,expediente_year");expect(sql).toContain("FROM families ORDER BY activity_at DESC");expect(sql).toContain("PRIMARY KEY(municipality_id,profile_id,document_id)");expect(sql).toContain("expedient_unread_count");expect(ui).toContain("<MunicipalRecordRegistry");expect(ui).toContain("const primary=root??d");expect(ui).toContain("expanded:expanded?");expect(ui).toContain("d.expedient_pieces");expect(ui).toContain("selectableDocs.find");expect(ui).toContain('rpc("doc_mark_viewed"');expect(ui).toContain("Ver documentos vinculados");expect(ui).toContain("aria-expanded={expanded}");});

it("reutiliza a imagem carregada e identifica a etapa da falha de exportação",()=>{const capture=readFileSync("src/lib/communicationPaperCapture.ts","utf8");const thread=readFileSync("src/pages/saas/MunicipalCommunicationThread.tsx","utf8");expect(capture).toContain('ctx.drawImage(img,0,0)');const fallback=capture.slice(capture.indexOf('async function imageData'));expect(fallback.indexOf('ctx.drawImage(img,0,0)')).toBeLessThan(fallback.indexOf('response=await fetch'));expect(thread).toContain('stage="renderização da folha institucional"');expect(thread).toContain('Não foi possível concluir o download');});

it("resolve somente o brasão persistido da própria prefeitura pela origem local",()=>{
 const municipality="49dac0b6-6352-4744-9aab-9ff91c59d970";
 const key="municipalities/"+municipality+"/branding/header-logo.jpg";
 expect(officialCommunicationLogoPath(municipality,key)).toBe("/api/municipality-logo-open?objectKey="+encodeURIComponent(key));
 expect(officialCommunicationLogoPath(municipality,"municipalities/22e96aae-597e-4b29-b5bf-cf2f06c0e967/branding/header-logo.jpg")).toBe("");
 expect(officialCommunicationLogoPath(municipality,"https://example.org/brasao.png")).toBe("");
 expect(officialCommunicationLogoPath(municipality,"municipalities/"+municipality+"/branding/../private.png")).toBe("");
 const thread=readFileSync("src/pages/saas/MunicipalCommunicationThread.tsx","utf8");
 const paper=readFileSync("src/pages/saas/MunicipalCommunicationPaper.tsx","utf8");
 expect(thread).toContain("await loadCommunicationPaperLogo(municipalityId)");
 expect(thread).toContain("exportLogoData,kind:doc.kind");
 expect(paper).toContain("exportLogoData||headerBranding.logoUrl");
});

it("identifica lateralmente somente folhas sem assinatura principal e aproveita espaco para historico",async()=>{
 const png=new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK9sAAAAASUVORK5CYII=","base64"));
 const signature={name:"Ana da Silva",signedAt:"2026-12-03T17:00:00Z",hash:"a".repeat(64)};
 const section:HistorySection={title:"Memorando",metadata:"Origem",body:"Texto",history:["Recebimento"],attachments:[],paperPages:[png,png],signaturePageIndexes:[1],signature};
 const draw=vi.spyOn(PDFPage.prototype,"drawText");
 try{
  const output=await PDFDocument.load(await createCommunicationHistoryPdf([section],{requireInstitutionalPaper:true}));
  expect(output.getPageCount()).toBe(2);
  const marked=draw.mock.calls.filter(([value])=>value.startsWith("Assinado eletronicamente no SIGAPRO"));
  expect(marked).toHaveLength(1);
  expect(marked[0][0]).toContain("Ana da Silva");
  expect(marked[0][1]?.rotate).toMatchObject({angle:90});
  expect(draw.mock.calls.filter(([value])=>value.startsWith("Referência à assinatura da peça"))).toHaveLength(0);
  expect(draw.mock.calls.filter(([value])=>value==="SHA-256: "+signature.hash)).toHaveLength(1);
  expect(draw.mock.calls.some(([value])=>value==="Recebimento")).toBe(true);
 }finally{draw.mockRestore();}
});
it("não atribui assinatura lateral a documento sem evidência válida",async()=>{
 const png=new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK9sAAAAASUVORK5CYII=","base64"));
 const draw=vi.spyOn(PDFPage.prototype,"drawText");
 try{
  await createCommunicationHistoryPdf([{title:"Documento",metadata:"Origem",body:"Texto",history:[],attachments:[],paperPages:[png],signature:{name:"Ana",signedAt:"2026-12-03T17:00:00Z",hash:"invalido"}}],{requireInstitutionalPaper:true});
  expect(draw.mock.calls.some(([value])=>value.includes("Assinado eletronicamente"))).toBe(false);
 }finally{draw.mockRestore();}
});

it("mantém uma folha por peça curta, com movimentação e numeração, sem gerar páginas vazias",async()=>{
 const png=new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK9sAAAAASUVORK5CYII=","base64"));
 const piece:HistorySection={title:"Memorando",metadata:"Origem",body:"Texto",history:["Assinatura e emissão"],attachments:[],paperPages:[png],signaturePageIndexes:[0]};
 const draw=vi.spyOn(PDFPage.prototype,"drawText");
 try{
  const pdf=await PDFDocument.load(await createCommunicationHistoryPdf([piece,{...piece,title:"Despacho"}],{requireInstitutionalPaper:true}));
  expect(pdf.getPageCount()).toBe(2);
  expect(draw.mock.calls.filter(([s])=>s==="Assinatura e emissão")).toHaveLength(2);
  expect(draw.mock.calls.some(([s])=>s==="Cópia consolidada • Página 1 de 2")).toBe(true);
 }finally{draw.mockRestore();}
});
it("pagina histórico longo sem omitir a última manifestação",async()=>{
 const png=new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK9sAAAAASUVORK5CYII=","base64"));
 const history=Array.from({length:100},(_,i)=>"Manifestação "+i);
 const draw=vi.spyOn(PDFPage.prototype,"drawText");
 try{
  const pdf=await PDFDocument.load(await createCommunicationHistoryPdf([{title:"Memorando",metadata:"Origem",body:"Texto",history,attachments:[],paperPages:[png],signaturePageIndexes:[0]}],{requireInstitutionalPaper:true}));
  expect(pdf.getPageCount()).toBeGreaterThan(1);
  expect(draw.mock.calls.filter(([s])=>s.startsWith("Manifestação "))).toHaveLength(100);
  expect(draw.mock.calls.some(([s])=>s==="Manifestação 99")).toBe(true);
 }finally{draw.mockRestore();}
});
it("V68 usa a mesma geometria da folha e mantém a assinatura na parte inferior",()=>{
 const css=readFileSync("src/pages/saas/municipal-communications-premium.css","utf8");
 expect(css).toContain("min-block-size:min(850px,107cqw)");
 expect(css).toContain(">.mc-paper-content{flex:1 0 auto;min-block-size:110px}");expect(css).toContain('[data-paper-mode="editor"]>.mc-paper-content{min-block-size:240px}');
 expect(css).not.toContain(".mc-pdf-stage .mc-paper-prose{min-height:0");
 expect(css).not.toContain(".mc-pdf-stage .mc-paper-closing{margin-top:15px");
 expect(css).not.toContain(".mc-pdf-stage .mc-paper-crest{width:156px");
 expect(paperPageBreaks(1500,1000,[[800,1100],[900,1100]])).toEqual([0,800,1500]);
});

import {officialCommunicationNumber} from "@/lib/expedientNumbering";
it("V67 preserva o número individual distinto do expediente e mantém o rodapé em cada folha",async()=>{
 expect(officialCommunicationNumber(10,"2026-12-03T17:47:45Z")).toBe("000010/2026");expect(officialCommunicationNumber(2,"2027-01-01T01:00:00Z")).toBe("000002/2026");expect(officialCommunicationNumber(10,"inválida")).toBe("000010");
 const png=new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jK9sAAAAASUVORK5CYII=","base64"));const draw=vi.spyOn(PDFPage.prototype,"drawText");const lines=vi.spyOn(PDFPage.prototype,"drawLine");
 try{const section:HistorySection={title:"Despacho 2",metadata:"Origem",body:"Texto",history:["Assinatura e emissão"],attachments:[],paperPages:[png],signaturePageIndexes:[0],reference:{documentNumber:"000010/2026",expedientNumber:"000002/2026",pieceLabel:"Despacho 2"}};const pdf=await PDFDocument.load(await createCommunicationHistoryPdf([section],{requireInstitutionalPaper:true}));expect(pdf.getPageCount()).toBe(1);expect(draw.mock.calls.some(([v])=>v==="Documento nº 000010/2026 | Expediente nº 000002/2026")).toBe(true);expect(draw.mock.calls.some(([v])=>v==="Documento nº 000010/2026")).toBe(true);const heading=draw.mock.calls.find(([v])=>v==="Registro complementar do expediente")?.[1];expect(heading?.y).toBeDefined();expect(lines.mock.calls.some(([opts])=>opts.start.y>(heading?.y??0)+8)).toBe(true);}
 finally{draw.mockRestore();lines.mockRestore();}
});

it("V77 mantém dois documentos curtos em duas páginas A4 com proporção real e histórico abaixo da assinatura",async()=>{
 const png=new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAGQAAABrCAIAAAAO1rDWAAAAqElEQVR42u3QQQ0AAAgEILV/57OCXzeIQCcpbkaBLFmyZMmSpUCWLFmyZMlSIEuWLFmyZCmQJUuWLFmyFMiSJUuWLFkKZMmSJUuWLAWyZMmSJUuWAlmyZMmSJUuBLFmyZMmSpUCWLFmyZMlSIEuWLFmyZCmQJUuWLFmyFMiSJUuWLFkKZMmSJUuWLAWyZMmSJUuWAlmyZMmSJUuBLFmyZMmSpUCWLFmPLBoQA9OCRJ1xAAAAAElFTkSuQmCC","base64"));
 const signature={name:"Servidor de teste",signedAt:"2026-12-03T17:47:45Z",hash:"a".repeat(64)};
 const section:HistorySection={title:"Memorando",metadata:"Origem",body:"Texto",history:["Assinatura e emissão · Servidor de teste · 03/12/2026, 14:47:45"],attachments:[],paperPages:[png],signaturePageIndexes:[0],signature,reference:{documentNumber:"000002/2026",expedientNumber:"000002/2026",pieceLabel:"Memorando"}};
 const draw=vi.spyOn(PDFPage.prototype,"drawText");
 try{const pdf=await PDFDocument.load(await createCommunicationHistoryPdf([section,{...section,title:"Despacho",reference:{...section.reference!,documentNumber:"000010/2026",pieceLabel:"Despacho"}}],{requireInstitutionalPaper:true}));expect(pdf.getPageCount()).toBe(2);expect(draw.mock.calls.filter(([v])=>v.startsWith("Assinatura e emissão"))).toHaveLength(2);expect(draw.mock.calls.filter(([v])=>v==="Registro complementar do expediente")).toHaveLength(2);expect(draw.mock.calls.filter(([v])=>v.startsWith("Assinatura e emissão")).every(([,opts])=>(opts?.y??0)>48)).toBe(true);expect(draw.mock.calls.some(([v])=>v.includes("Referência à assinatura da peça"))).toBe(false);}
 finally{draw.mockRestore();}
});
