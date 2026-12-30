import {describe,it,expect} from "vitest";
import {readWorkbookInstitution} from "@/lib/municipalWorkbookBranding";
import {readFileSync} from "node:fs";
import {buildAnalysisQueueWorkbook,type AnalysisQueueExportRow} from "@/lib/analysisQueueReport";
import {decodeWorkbookPng,type MunicipalWorkbookContext} from "@/lib/institutionalWorkbook";

function entries(bytes:Uint8Array) {
  const result:Record<string,Uint8Array>={};
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  for(let i=0; i+30<=bytes.length && view.getUint32(i,true)===0x04034b50;) {
    const size=view.getUint32(i+18,true),nameLength=view.getUint16(i+26,true),extra=view.getUint16(i+28,true);
    const name=new TextDecoder().decode(bytes.subarray(i+30,i+30+nameLength));
    const start=i+30+nameLength+extra; result[name]=bytes.subarray(start,start+size);i=start+size;
  }
  return result;
}
const text=(entry:Uint8Array)=>new TextDecoder().decode(entry);
const row: AnalysisQueueExportRow={
  protocol:"000002/2026",project:"=HYPERLINK(\"https://example.invalid\") & análise",status:"Em análise",
  stage:"Conferência documental",sla:"48 h",breached:false,requirements:3,responsible:"José Álvaro",
};
const logo=decodeWorkbookPng("data:image/png;base64,"+readFileSync("public/sigapro-logo-official.png").toString("base64"))!;
const ctx:MunicipalWorkbookContext={
  municipality:"Prefeitura de Campo Limpo Paulista",department:"Análise Urbanística",generatedBy:"Servidor QA",
  generatedAt:new Date("2026-12-30T14:00:00Z"),filterDescription:"Todos os processos disponíveis",logo,
};

describe("V281 — exportações Excel institucionais",()=>{
  it("incorpora a imagem como PNG real e mantém relações OOXML válidas e internas",()=>{
    expect(logo.width).toBeGreaterThan(0);
    const files=entries(buildAnalysisQueueWorkbook([row],ctx));
    expect(Array.from(files["xl/media/municipal-logo.png"])).toEqual(Array.from(logo.bytes));
    expect(text(files["xl/drawings/_rels/drawing1.xml.rels"])).toContain('Target="../media/municipal-logo.png"');
    expect(text(files["xl/worksheets/sheet1.xml"])).toContain('<drawing r:id="rId1"/>');
    expect(text(files["[Content_Types].xml"])).toContain('Extension="png" ContentType="image/png"');
    for(const [name,bytes] of Object.entries(files)){
      if(name.endsWith(".xml")||name.endsWith(".rels")){
        const xml=new DOMParser().parseFromString(text(bytes),"application/xml");
        expect(xml.getElementsByTagName("parsererror").length,name).toBe(0);
        expect(text(bytes)).not.toContain('TargetMode="External"');
      }
    }
  });
  it("identificação institucional, números reais, filtros, prazo destacado e texto não executável",()=>{
    const file=entries(buildAnalysisQueueWorkbook([row,{...row,protocol:"000003/2026",sla:"Vencido",breached:true,requirements:0}],ctx));
    const sheet=text(file["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain("Prefeitura de Campo Limpo Paulista");
    expect(sheet).toContain("Análise Urbanística");
    expect(sheet).toContain("30/12/2026");
    expect(sheet).toContain('r="A10" s="11" t="inlineStr"');
    expect(sheet).toContain("000002/2026");
    expect(sheet).toContain('r="E10" s="17" t="n"><v>48</v>');
    expect(sheet).toContain('r="F10" s="13" t="n"><v>3</v>');
    expect(sheet).toContain('r="E11" s="19" t="inlineStr"');
    expect(sheet).toContain('r="F11" s="14" t="n"><v>0</v>');
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain("=HYPERLINK(&quot;https://example.invalid&quot;) &amp; análise");
    expect(sheet).toContain('autoFilter ref="A9:G11"');
    expect(sheet).toContain('ySplit="9"');
    expect(sheet).toContain('orientation="landscape" fitToWidth="1" fitToHeight="0"');
    expect(sheet.indexOf("<autoFilter")).toBeLessThan(sheet.indexOf("<mergeCells"));
    expect(sheet.indexOf("<headerFooter")).toBeLessThan(sheet.indexOf("<drawing"));
    expect(text(file["xl/workbook.xml"])).toContain("'Fila de Análise'!$1:$9");
  });
  it("sem logo, identifica explicitamente a ausência e não inventa um brasão",()=>{
    const file=entries(buildAnalysisQueueWorkbook([],{...ctx,logo:undefined,logoUnavailable:true}));
    expect(file["xl/media/municipal-logo.png"]).toBeUndefined();
    const sheet=text(file["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain("Brasão indisponível nesta emissão");
    expect(sheet).toContain('autoFilter ref="A9:G9"');
    expect(sheet).not.toContain("<drawing ");
    expect(decodeWorkbookPng("data:image/png;base64,AA==")).toBeUndefined();
  });
  it("mantém a identidade municipal nas listas que ocultam o cabeçalho e recusa outro município",()=>{
    const frame=document.createElement("div");
    frame.className="sig-app-frame";
    frame.dataset.reportScope="municipio-a";
    frame.dataset.reportMunicipality="Prefeitura A";
    frame.dataset.reportLogoPrimary="/api/municipality-logo-open?objectKey=municipal-a";
    frame.dataset.reportDepartment="Protocolo";
    document.body.append(frame);
    try{
      expect(readWorkbookInstitution("municipio-a")).toMatchObject({municipality:"Prefeitura A",configuredLogo:frame.dataset.reportLogoPrimary,department:"Protocolo"});
      expect(readWorkbookInstitution("municipio-b")).toBeNull();
    }finally{frame.remove();}
  });
  it("a interface exporta Excel e mantém o recorte e a confirmação de dados",()=>{
    const page=readFileSync("src/pages/saas/AnalystDeskPage.tsx","utf8");
    expect(page).not.toContain("Planilha CSV");
    expect(page).toContain("downloadAnalysisQueueWorkbook(exportRows");
    expect(page).toContain("buildAnalysisQueueExportRows(processRegistry, resolveAssignedAnalystName)");
    expect(page).toContain("if (!remoteSyncedForCurrentUser || exportBusy) return;");
    expect(page).toContain('exportBusy === "xlsx" ? "Gerando Excel…" : "Exportar Excel"');
  });
});
