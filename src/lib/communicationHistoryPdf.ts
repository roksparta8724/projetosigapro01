import {PDFDocument,StandardFonts,rgb,degrees,type PDFFont,type PDFPage} from "pdf-lib";
export type HistoryAttachment={filename:string;sha256:string;bytes:Uint8Array};
export type HistorySignature={name?:string;signedAt:string;hash:string};
export type HistorySection={title:string;metadata:string;body:string;history:string[];attachments:HistoryAttachment[];paperPages?:Uint8Array[];signaturePageIndexes?:number[];signature?:HistorySignature;reference?:{documentNumber:string;expedientNumber:string;pieceLabel:string}};
const MAX_BYTES=60*1024*1024,MAX_PAGES=1000;
function safeText(text:string){return text.replace(/\r\n?/g,"\n").replace(/\t/g,"    ").replace(/→/g," > ").replace(/\u00a0/g," ");}
function wrap(text:string,font:PDFFont,size:number,width:number){
 const lines:string[]=[];
 for(const paragraph of safeText(text).split("\n")){
  if(!paragraph){lines.push("");continue;}
  let line="";
  for(const word of paragraph.split(/ +/)){
   const next=line?line+" "+word:word;
   if(font.widthOfTextAtSize(next,size)<=width){line=next;continue;}
   if(line)lines.push(line);line="";
   for(const ch of Array.from(word)){if(line&&font.widthOfTextAtSize(line+ch,size)>width){lines.push(line);line="";}line+=ch;}
  }
  lines.push(line);
 }
 return lines;
}
export async function createCommunicationHistoryPdf(sections:HistorySection[],options:{requireInstitutionalPaper?:boolean;title?:string}={}){
 if(!sections.length)throw Error("Não há expedientes autorizados para exportar.");
 if(options.requireInstitutionalPaper&&sections.some(section=>!section.paperPages?.length))throw Error("A folha institucional não foi renderizada. Nenhum relatório simplificado será gerado.");
 let bytesTotal=0;
 for(const section of sections)for(const file of section.attachments){bytesTotal+=file.bytes.byteLength;if(bytesTotal>MAX_BYTES)throw Error("Anexos acima do limite de 60 MB. Nenhum PDF parcial foi gerado.");}
 const pdf=await PDFDocument.create();
 const normal=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 pdf.setTitle(options.title||"SIGAPRO Municipal — Histórico consolidado");
 const created:PDFPage[]=[];const pageReferences=new Map<PDFPage,HistorySection["reference"]>();let page:PDFPage;let y=0;
 const ink=rgb(.09,.17,.25),muted=rgb(.27,.35,.43);
 // The margin is a visual reference to the existing signature, not a new
 // cryptographic signature. Never apply it to reproduced third-party pages.
 function markSignature(p:PDFPage,signature:HistorySignature|undefined,referenceOnly=false){
  if(!signature||!Number.isFinite(Date.parse(signature.signedAt))||!/^[a-f0-9]{64}$/i.test(signature.hash))return;
  const date=new Date(signature.signedAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
  const label=referenceOnly?"Referência à assinatura da peça (não assina o histórico)":"Assinado eletronicamente no SIGAPRO";
  const name=(signature.name||"Signatário: consulte a evidência original").replace(/\s+/g," ").trim();
  let identity=label+" · "+name+" · "+date;
  try{normal.encodeText(identity);}catch{identity=label+" · Identificação na evidência original · "+date;}
  const draw=(line:string,x:number,size:number)=>{const max=p.getHeight()-72;const fontSize=Math.min(size,max/normal.widthOfTextAtSize(line,1));const y=(p.getHeight()-normal.widthOfTextAtSize(line,fontSize))/2;p.drawText(line,{x,y,size:fontSize,font:normal,color:muted,rotate:degrees(90)});};
  p.drawLine({start:{x:p.getWidth()-31,y:36},end:{x:p.getWidth()-31,y:p.getHeight()-36},thickness:.5,color:rgb(.82,.86,.90)});
  draw(identity,p.getWidth()-20,8);
  draw("SHA-256: "+signature.hash.toLowerCase(),p.getWidth()-9,7);
 }
 let currentSignature:HistorySignature|undefined;let currentReference:HistorySection["reference"];let inComplement=false;
 const start=()=>{if(pdf.getPageCount()>=MAX_PAGES)throw Error("Limite de páginas atingido. Nenhum PDF parcial foi gerado.");page=pdf.addPage([595.28,841.89]);created.push(page);pageReferences.set(page,currentReference);markSignature(page,currentSignature,true);page.drawText("SIGAPRO MUNICIPAL  |  COMUNICAÇÕES OFICIAIS",{x:46,y:800,size:10,font:bold,color:ink});page.drawLine({start:{x:46,y:787},end:{x:549,y:787},thickness:.8,color:muted});y=762;if(inComplement){page.drawText("Registro complementar — continuação",{x:46,y,size:12,font:bold,color:ink});y-=19;if(currentReference){page.drawText("Documento nº "+currentReference.documentNumber+" | Expediente nº "+currentReference.expedientNumber,{x:46,y,size:9,font:normal,color:muted});y-=21;}}};
 const write=(text:string,size=11,font=normal,color=ink,spacing=8)=>{let lines:string[];try{lines=wrap(text,font,size,503);}catch{throw Error("O histórico contém caracteres não representáveis na fonte do PDF. Consulte o original; nenhum PDF parcial foi gerado.");}for(const line of lines){if(y<48+size)start();if(line)page.drawText(line,{x:46,y,size,font,color});y-=size*1.35;}y-=spacing;};
 for(const [index,section] of sections.entries()){
  currentSignature=section.signature;currentReference=section.reference;inComplement=false;
  if(section.paperPages){
   if(!section.paperPages.length)throw Error("Folha institucional sem páginas.");
   for(const [paperIndex,bytes] of section.paperPages.entries()){if(pdf.getPageCount()>=MAX_PAGES)throw Error("Limite de páginas atingido.");const img=await pdf.embedPng(bytes);const p=pdf.addPage([595.28,841.89]);const w=595.28,h=img.height*w/img.width;if(h>841.89-48)throw Error("Folha fora dos limites A4.");p.drawImage(img,{x:0,y:841.89-12-h,width:w,height:h});created.push(p);pageReferences.set(p,currentReference);page=p;y=841.89-12-h-12;if(!section.signaturePageIndexes?.includes(paperIndex))markSignature(p,section.signature);}
   if(section.history.length||section.attachments.length){
    // Keep the heading, identifiers and first history line together. A rule
    // belongs above the heading, never across its glyphs or the captured paper.
    const first=section.history[0]||section.attachments[0]?.filename||"";
    const firstLines=wrap(first,normal,10,503).length;
    const required=48+52+(currentReference?15:0)+Math.min(firstLines,3)*12.5;
    if(y<required){start();}
    inComplement=true;
    page.drawLine({start:{x:46,y:y-2},end:{x:549,y:y-2},thickness:.8,color:rgb(.18,.35,.46)});
    y-=13;
    write("Registro complementar do expediente",10,bold,ink,2);
    if(currentReference)write("Documento nº "+currentReference.documentNumber+" | Expediente nº "+currentReference.expedientNumber,8.5,normal,muted,2);
    write("Cópia de consulta · evidências originais preservadas no SIGAPRO.",8.5,normal,muted,3);
   }
  }else{
  start();
  if(index===0)write("Histórico consolidado — cópia de consulta. A validade das assinaturas e os arquivos originais permanecem vinculados ao expediente no SIGAPRO.",10,normal,muted);
  write(section.title,16,bold);write(section.metadata,10,normal,muted);write(section.body);
  }
  if(section.history.length){if(y<64)start();write("Movimentações e manifestações",9.5,bold,ink,2);for(const entry of section.history){if(y<62)start();write(entry,9,normal,ink,4);}}
  if(section.attachments.length){if(y<80)start();write("Documentos anexos reproduzidos a seguir",10,bold,ink,3);for(const file of section.attachments){write(file.filename+"\nSHA-256: "+file.sha256,9,normal,muted,4);}}
  for(const file of section.attachments){
   if(!/^[a-f0-9]{64}$/i.test(file.sha256))throw Error("Hash de anexo não confirmado: "+file.filename);
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(file.bytes).buffer))).map(n=>n.toString(16).padStart(2,"0")).join("");
   if(digest!==file.sha256.toLowerCase())throw Error("Integridade do anexo divergente: "+file.filename);
   let original:PDFDocument;try{original=await PDFDocument.load(file.bytes,{ignoreEncryption:false,throwOnInvalidObject:true});}catch{throw Error("Não foi possível incorporar o PDF autorizado: "+file.filename+". Nenhum PDF parcial foi gerado.");}
   if(!original.getPageCount()||pdf.getPageCount()+original.getPageCount()>MAX_PAGES)throw Error("Quantidade de páginas inválida ou acima do limite: "+file.filename);
   const copied=await pdf.copyPages(original,original.getPageIndices());
   for(const p of copied)pdf.addPage(p);
   if(section.paperPages)await pdf.attach(file.bytes,String(index+1)+"-"+file.filename,{mimeType:"application/pdf",description:"Anexo original · SHA-256 "+file.sha256});
  }
 }
 for(const p of created){const index=pdf.getPages().indexOf(p)+1,reference=pageReferences.get(p);p.drawLine({start:{x:46,y:39},end:{x:549,y:39},thickness:.5,color:rgb(.82,.86,.90)});p.drawText("Cópia consolidada • Página "+index+" de "+pdf.getPageCount(),{x:46,y:23,font:normal,size:9,color:muted});if(reference){const label="Documento nº "+reference.documentNumber;const width=bold.widthOfTextAtSize(label,9);p.drawText(label,{x:549-width,y:23,font:bold,size:9,color:ink});}}
 return pdf.save();
}
