import {PDFDocument,StandardFonts,rgb,type PDFFont,type PDFPage} from "pdf-lib";
export type HistoryAttachment={filename:string;sha256:string;bytes:Uint8Array};
export type HistorySection={title:string;metadata:string;body:string;history:string[];attachments:HistoryAttachment[];paperPages?:Uint8Array[]};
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
 const created:PDFPage[]=[];let page:PDFPage;let y=0;
 const ink=rgb(.09,.17,.25),muted=rgb(.27,.35,.43);
 const start=()=>{if(pdf.getPageCount()>=MAX_PAGES)throw Error("Limite de páginas atingido. Nenhum PDF parcial foi gerado.");page=pdf.addPage([595.28,841.89]);created.push(page);page.drawText("SIGAPRO MUNICIPAL  |  COMUNICAÇÕES OFICIAIS",{x:46,y:800,size:10,font:bold,color:ink});page.drawLine({start:{x:46,y:787},end:{x:549,y:787},thickness:.8,color:muted});y=762;};
 const write=(text:string,size=11,font=normal,color=ink)=>{let lines:string[];try{lines=wrap(text,font,size,503);}catch{throw Error("O histórico contém caracteres não representáveis na fonte do PDF. Consulte o original; nenhum PDF parcial foi gerado.");}for(const line of lines){if(y<56+size)start();if(line)page.drawText(line,{x:46,y,size,font,color});y-=size*1.48;}y-=8;};
 for(const [index,section] of sections.entries()){
  if(section.paperPages){
   if(!section.paperPages.length)throw Error("Folha institucional sem páginas.");
   for(const bytes of section.paperPages){if(pdf.getPageCount()>=MAX_PAGES)throw Error("Limite de páginas atingido.");const img=await pdf.embedPng(bytes);const p=pdf.addPage([595.28,841.89]);const w=595.28,h=img.height*w/img.width;if(h>841.89-24)throw Error("Folha fora dos limites A4.");p.drawImage(img,{x:0,y:841.89-12-h,width:w,height:h});}
   if(section.history.length||section.attachments.length){start();write("Registro complementar do expediente",14,bold);write(section.title,12,bold);write("Cópia de consulta · movimentações e anexos. A evidência original permanece no SIGAPRO.",10,normal,muted);}
  }else{
  start();
  if(index===0)write("Histórico consolidado — cópia de consulta. A validade das assinaturas e os arquivos originais permanecem vinculados ao expediente no SIGAPRO.",10,normal,muted);
  write(section.title,16,bold);write(section.metadata,10,normal,muted);write(section.body);
  }
  if(section.history.length){write("Movimentações e manifestações",12,bold);for(const entry of section.history)write(entry,10);}
  if(section.attachments.length){write("Documentos anexos reproduzidos a seguir",12,bold);for(const file of section.attachments){write(file.filename+"\nSHA-256: "+file.sha256,9,normal,muted);}}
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
 for(const p of created){const index=pdf.getPages().indexOf(p)+1;p.drawText("Cópia consolidada • Página "+index+" de "+pdf.getPageCount(),{x:46,y:32,font:normal,size:9,color:muted});}
 return pdf.save();
}
