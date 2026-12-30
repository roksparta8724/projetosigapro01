import { zipStored } from "@/lib/storedZip";

export type WorkbookLogo = { bytes: Uint8Array; width: number; height: number };
export type MunicipalWorkbookContext = {
  municipality: string;
  department: string;
  generatedBy: string;
  generatedAt: Date;
  filterDescription: string;
  logo?: WorkbookLogo;
  logoUnavailable?: boolean;
};
type CellKind = "text" | "protocol" | "count" | "date" | "hours" | "critical" | "warning" | "criticalHours";
export type WorkbookCell = { value: string | number; kind?: CellKind };
export type WorkbookColumn = { header: string; width: number };
type WorkbookDefinition = {
  sheetName: string;
  title: string;
  columns: WorkbookColumn[];
  rows: WorkbookCell[][];
  metrics: Array<{ label: string; value: number }>;
  context: MunicipalWorkbookContext;
};
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const HEADER_ROW = 9;

export const workbookXml = (value: unknown) => Array.from(String(value ?? "")).filter(ch => {
  const cp = ch.codePointAt(0)!;
  return cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff);
}).join("").slice(0, 32767)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const col = (index: number) => {
  let n = index + 1, result = "";
  while (n > 0) { n--; result = String.fromCharCode(65 + n % 26) + result; n = Math.floor(n / 26); }
  return result;
};
const cell = (c: number, r: number, value: string | number, style: number) => {
  const base = '<c r="' + col(c) + r + '" s="' + style + '"';
  return typeof value === "number" && Number.isFinite(value)
    ? base + ' t="n"><v>' + value + '</v></c>'
    : base + ' t="inlineStr"><is><t xml:space="preserve">' + workbookXml(value) + '</t></is></c>';
};
const row = (r: number, height: number, cells: string[]) =>
  '<row r="' + r + '" ht="' + height + '" customHeight="1">' + cells.join("") + '</row>';
const wrappedLines = (value: string | number, width: number) =>
  String(value).split("\n").reduce((sum, text) => sum + Math.max(1, Math.ceil(text.length / Math.max(5, Math.floor((width - 3) * 0.90)))), 0);
const visualHeight = (text: string, width: number, size = 13, min = 24) =>
  Math.min(409, Math.max(min, 8 + wrappedLines(text, width) * size));

const style = (font: number, fill: number, border = 0, align = "left", num = 0, wrap = true) =>
  '<xf numFmtId="' + num + '" fontId="' + font + '" fillId="' + fill + '" borderId="' + border + '" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="' + align + '" vertical="center" wrapText="' + (wrap ? "1" : "0") + '"'+(align === "left" ? ' indent="1"' : '')+'/></xf>';
const fonts = [
  [10, "FF20374B", false], [17, "FFFFFFFF", true], [15, "FFFFFFFF", true],
  [11, "FFDCECF6", false], [10, "FF31556E", false], [10, "FFFFFFFF", true],
  [10, "FF164E67", true], [21, "FF073D65", true], [10, "FF073D65", true],
  [10, "FF9B1C2C", true], [10, "FF8A5010", true],
] as const;
const fills = ["FF073D65", "FF17627A", "FFFFFFFF", "FFEDF5FA", "FFDDEBF3", "FFFCE6E8", "FFFFF1D4"];
const xfs = [
  style(0,0), // 0
  style(1,2), style(2,2), style(3,2), // institutional title, name, unit
  style(4,5), style(4,4), style(6,6,0,"center"), style(7,6,0,"center"),
  style(5,3,0,"center"), style(0,4,1), style(0,5,1),
  style(8,4,1), style(8,5,1), // protocol text
  style(0,4,1,"center",1), style(0,5,1,"center",1), // integer
  style(0,4,1,"center",164), style(0,5,1,"center",164), // date
  style(0,4,1,"center",165), style(0,5,1,"center",165), // hours
  style(9,7,1,"center"), style(10,8,1,"center"), style(9,7,1,"center",165),
  style(8,4,0,"center"), // logo backing
];
const stylesXml = XML + '<styleSheet xmlns="'+NS+'"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="0&quot; h&quot;"/></numFmts>'+
  '<fonts count="'+fonts.length+'">'+fonts.map(([size,color,bold])=>'<font>'+(bold?'<b/>':'')+'<sz val="'+size+'"/><color rgb="'+color+'"/><name val="Aptos"/></font>').join("")+'</fonts>'+
  '<fills count="'+(fills.length+2)+'"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+fills.map(color=>'<fill><patternFill patternType="solid"><fgColor rgb="'+color+'"/><bgColor indexed="64"/></patternFill></fill>').join("")+'</fills>'+
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="hair"><color rgb="FFCFDFEA"/></bottom><diagonal/></border></borders>'+
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="'+xfs.length+'">'+xfs.join("")+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function dataStyle(c: WorkbookCell, stripe: number) {
  switch(c.kind) {
    case "protocol": return 11+stripe;
    case "count": return 13+stripe;
    case "date": return 15+stripe;
    case "hours": return 17+stripe;
    case "critical": return 19;
    case "warning": return 20;
    case "criticalHours": return 21;
    default: return 9+stripe;
  }
}

export function decodeWorkbookPng(dataUrl: string | undefined): WorkbookLogo | undefined {
  if (!dataUrl?.startsWith("data:image/png;base64,")) return undefined;
  try {
    const bytes = Uint8Array.from(atob(dataUrl.slice(22)), ch=>ch.charCodeAt(0));
    if (bytes.length < 33 || bytes.length > 5*1024*1024 ||
      [137,80,78,71,13,10,26,10].some((v,i)=>bytes[i]!==v) ||
      String.fromCharCode(...bytes.subarray(12,16)) !== "IHDR") return undefined;
    const view = new DataView(bytes.buffer);
    const width = view.getUint32(16), height = view.getUint32(20);
    return width > 0 && height > 0 && width <= 5000 && height <= 5000 ? {bytes,width,height} : undefined;
  } catch { return undefined; }
}

function pictureXml(logo: WorkbookLogo, maxW: number, maxH: number) {
  const scale = Math.min((maxW-16)/logo.width, (maxH-16)/logo.height);
  const w = Math.max(1, logo.width*scale), h = Math.max(1, logo.height*scale);
  const emu = (px:number)=>Math.round(px*9525);
  const size = 'cx="'+emu(w)+'" cy="'+emu(h)+'"';
  return XML+'<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="'+REL+'">'+
    '<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>'+emu((maxW-w)/2)+'</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>'+emu((maxH-h)/2)+'</xdr:rowOff></xdr:from><xdr:ext '+size+'/>'+
    '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Brasão oficial da prefeitura" descr="Identidade visual institucional"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'+
    '<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext '+size+'/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>';
}

/** Static, fully typed snapshot of the already-authorized visible records.
 * No macros, formulas, external links, provider calls or extra data queries. */
export function buildInstitutionalWorkbook(def: WorkbookDefinition): Uint8Array {
  const { columns, rows, metrics, context } = def;
  if (columns.length < 2 || metrics.length < 1 || metrics.length > columns.length || rows.some(r=>r.length!==columns.length)) throw Error("Estrutura inválida da planilha.");
  const last = col(columns.length-1), width = columns.reduce((s,c)=>s+c.width,0);
  const municipal = context.municipality || "Prefeitura não identificada";
  const dept = context.department || "Unidade não informada";
  const stamp = context.generatedAt.toLocaleString("pt-BR", { dateStyle:"short", timeStyle:"short", timeZone:"America/Sao_Paulo" });
  const identity = municipal;
  const subtitle = dept+"  |  SIGAPRO";
  const meta = "Emissão: "+stamp+"   •   Responsável: "+(context.generatedBy||"Usuário autenticado")+(context.logoUnavailable ? "   •   Brasão indisponível nesta emissão" : "");
  const filter = "Recorte exportado: "+(context.filterDescription||"Todos os registros disponíveis");
  const h1=visualHeight(identity,width-columns[0].width,22,30);
  const h2=visualHeight(def.title,width-columns[0].width,19,26);
  const h3=visualHeight(subtitle,width-columns[0].width,15,24);
  const cover = (r:number, value:string, st:number) => [
    cell(0,r,r===1&&!context.logo?"SIGAPRO":"",22),
    ...columns.slice(1).map((_,i)=>cell(i+1,r,i===0?value:"",st)),
  ];
  const merged: string[] = ["A1:A3","B1:"+last+"1","B2:"+last+"2","B3:"+last+"3","A4:"+last+"4","A5:"+last+"5"];
  const allRows = [
    row(1,h1,cover(1,identity,1)),row(2,h2,cover(2,def.title,2)),row(3,h3,cover(3,subtitle,3)),
    row(4,visualHeight(meta,width,14),columns.map((_,i)=>cell(i,4,i===0?meta:"",4))),
    row(5,visualHeight(filter,width,14),columns.map((_,i)=>cell(i,5,i===0?filter:"",5))),
  ];
  const labels:string[]=[],values:string[]=[];
  let metricHeight=25;
  metrics.forEach((m,i)=>{
    const start=Math.floor(i*columns.length/metrics.length),end=Math.floor((i+1)*columns.length/metrics.length)-1;
    if(end>start) merged.push(col(start)+"6:"+col(end)+"6",col(start)+"7:"+col(end)+"7");
    const spanWidth=columns.slice(start,end+1).reduce((s,c)=>s+c.width,0);
    metricHeight=Math.max(metricHeight,visualHeight(m.label,spanWidth,13,25));
    for(let k=start;k<=end;k++){labels.push(cell(k,6,k===start?m.label:"",6));values.push(cell(k,7,k===start?m.value:"",7));}
  });
  allRows.push(row(6,metricHeight,labels),row(7,31,values),row(8,10,[]));
  allRows.push(row(HEADER_ROW,Math.max(29,...columns.map(c=>visualHeight(c.header,c.width,13,29))),columns.map((c,i)=>cell(i,HEADER_ROW,c.header,8))));
  rows.forEach((cells,i)=>{
    const r=HEADER_ROW+i+1;
    const maxLines=Math.max(...cells.map((c,j)=>wrappedLines(c.value,columns[j].width)));
    allRows.push(row(r,Math.min(409,Math.max(27,14*maxLines+10)),cells.map((c,j)=>cell(j,r,c.value,dataStyle(c,i%2)))));
  });
  const end=Math.max(HEADER_ROW,HEADER_ROW+rows.length);
  const sheet = XML+'<worksheet xmlns="'+NS+'" xmlns:r="'+REL+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:'+last+end+'"/>'+
    '<sheetViews><sheetView showGridLines="0" workbookViewId="0" zoomScale="90"><pane ySplit="'+HEADER_ROW+'" topLeftCell="A'+(HEADER_ROW+1)+'" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A'+(HEADER_ROW+1)+'" sqref="A'+(HEADER_ROW+1)+'"/></sheetView></sheetViews>'+
    '<sheetFormatPr defaultRowHeight="19"/><cols>'+columns.map((c,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+c.width+'" customWidth="1"/>').join("")+'</cols><sheetData>'+allRows.join("")+'</sheetData>'+
    '<autoFilter ref="A'+HEADER_ROW+':'+last+end+'"/><mergeCells count="'+merged.length+'">'+merged.map(ref=>'<mergeCell ref="'+ref+'"/>').join("")+'</mergeCells>'+
    '<printOptions horizontalCentered="1" gridLines="0"/><pageMargins left="0.25" right="0.25" top="0.50" bottom="0.50" header="0.18" footer="0.18"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'+
    '<headerFooter><oddFooter>&amp;LSIGAPRO | Registro gerencial&amp;RPágina &amp;P de &amp;N</oddFooter></headerFooter>'+(context.logo?'<drawing r:id="rId1"/>':'')+'</worksheet>';
  const files:Array<{name:string;contents:string|Uint8Array}>=[
    {name:"[Content_Types].xml",contents:XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
     (context.logo?'<Default Extension="png" ContentType="image/png"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>':'')+
     '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'},
    {name:"_rels/.rels",contents:XML+'<Relationships xmlns="'+PKG+'"><Relationship Id="rId1" Type="'+REL+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
    {name:"xl/workbook.xml",contents:XML+'<workbook xmlns="'+NS+'" xmlns:r="'+REL+'"><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="'+workbookXml(def.sheetName)+'" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">\''+workbookXml(def.sheetName)+'\'!$1:$'+HEADER_ROW+'</definedName></definedNames><calcPr calcId="191029" calcMode="auto"/></workbook>'},
    {name:"xl/_rels/workbook.xml.rels",contents:XML+'<Relationships xmlns="'+PKG+'"><Relationship Id="rId1" Type="'+REL+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+REL+'/styles" Target="styles.xml"/></Relationships>'},
    {name:"xl/worksheets/sheet1.xml",contents:sheet},{name:"xl/styles.xml",contents:stylesXml},
  ];
  if(context.logo) files.push(
    {name:"xl/worksheets/_rels/sheet1.xml.rels",contents:XML+'<Relationships xmlns="'+PKG+'"><Relationship Id="rId1" Type="'+REL+'/drawing" Target="../drawings/drawing1.xml"/></Relationships>'},
    {name:"xl/drawings/drawing1.xml",contents:pictureXml(context.logo,columns[0].width*7+5,(h1+h2+h3)*4/3)},
    {name:"xl/drawings/_rels/drawing1.xml.rels",contents:XML+'<Relationships xmlns="'+PKG+'"><Relationship Id="rId1" Type="'+REL+'/image" Target="../media/municipal-logo.png"/></Relationships>'},
    {name:"xl/media/municipal-logo.png",contents:context.logo.bytes},
  );
  return zipStored(files);
}

export function downloadInstitutionalWorkbook(bytes: Uint8Array, basename: string, date: Date) {
  const file=new Blob([new Uint8Array(bytes)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  const url=URL.createObjectURL(file),link=document.createElement("a");
  link.href=url;
  link.download=basename+"-"+date.toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"})+".xlsx";
  document.body.appendChild(link); link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),10000);
}
