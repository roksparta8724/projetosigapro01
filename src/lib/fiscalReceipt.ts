import {fiscalClassificationLabel,validFiscalClassification} from "./fiscalClassification";
export function fiscalProtocol(row:{number:number|string;created_at:string}){
 return "FISC-"+String(row.number).padStart(6,"0")+"/"+new Intl.DateTimeFormat("pt-BR",{year:"numeric",timeZone:"America/Sao_Paulo"}).format(new Date(row.created_at));
}
export type FiscalReceiptRecord={id:string;number:number|string;created_at:string;subject:string;address:string;author_name:string;unit:string;body:string;nature_code?:string|null;category_code?:string|null;occurrence_period?:string|null};
export type FiscalReceiptInstitution={municipalityId:string;name:string;city?:string|null;state?:string|null;address?:string|null;phone?:string|null;email?:string|null;cnpj?:string|null;parentUnit?:string|null;logoConfigured:boolean};
export type FiscalReceiptData={case:FiscalReceiptRecord;institution:FiscalReceiptInstitution};
export function validInstitutionCnpj(value?:string|null){
 const s=(value||"").replace(/\D/g,"");if(s.length!==14||/^(\d)\1+$/.test(s))return "";
 const check=(base:string)=>{let weight=base.length-7;let sum=0;for(const d of base){sum+=Number(d)*weight;if(--weight<2)weight=9;}const r=sum%11;return r<2?"0":String(11-r);};
 if(check(s.slice(0,12))!==s[12]||check(s.slice(0,13))!==s[13])return "";
 return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,"$1.$2.$3/$4-$5");
}
const clean=(value?:string|null)=>Array.from(String(value||"").trim()).filter(character=>{const code=character.charCodeAt(0);return code===9||code===10||(code>=32&&code!==127);}).join("");
const date=(value:string)=>new Date(value).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"});
export async function createFiscalReceipt(data:FiscalReceiptData,logoData="",issuedAt=new Date()){
 const {jsPDF}=await import("jspdf");
 const record=data.case, institution=data.institution,protocol=fiscalProtocol(record);
 if(!institution.municipalityId||!clean(institution.name)||!clean(record.unit)||!Number.isFinite(Date.parse(record.created_at)))throw Error("Identificação institucional do protocolo indisponível.");
 if(institution.logoConfigured&&!logoData)throw Error("Não foi possível incorporar o brasão oficial. Tente novamente.");
 const pdf=new jsPDF({unit:"mm",format:"a4",compress:true});
 const left=18,right=192,width=174,center=105;
 const ink="#182e40",muted="#455a6b",line="#d2dde4",accent="#173e55",pale="#f0f5f8",white="#ffffff";
 const name=/prefeitura/i.test(institution.name)?clean(institution.name):"Prefeitura Municipal de "+clean(institution.name);
 pdf.setProperties({title:"Comprovante de registro — "+protocol,author:name,subject:"Atendimento ao cidadão — "+record.unit,creator:"SIGAPRO Municipal"});
 const cnpj=validInstitutionCnpj(institution.cnpj);
 const city=[clean(institution.city),clean(institution.state)].filter(Boolean).join(" - ");
 const address=clean(institution.address);
 const contact=[institution.phone&&"Tel. "+clean(institution.phone),clean(institution.email),cnpj&&"CNPJ "+cnpj].filter(Boolean).join("  |  ");
 const set=(size:number,bold=false,color=ink)=>{pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(color);pdf.setCharSpace(0);};
 const wrap=(s:string,w=width)=>pdf.splitTextToSize(s,w) as string[];
 // Each text block uses explicit baselines and measured line spacing.
 const drawLines=(lines:string[],x:number,top:number,step:number,align:"left"|"center"|"right"="left")=>{
  lines.forEach((text,index)=>pdf.text(text,x,top+step*(index+.5),{align,baseline:"middle"}));
  return top+lines.length*step;
 };
 const rule=(x1:number,yy:number,x2:number,color=line,weight=.24)=>{
  pdf.setDrawColor(color);pdf.setLineWidth(weight);pdf.line(x1,yy,x2,yy);
 };
 set(8.3,false,muted);
 const footerLines=[...wrap(address,width-8),...wrap(contact,width-8)].filter(s=>s.trim());
 const footerTop=279-footerLines.length*3.9;
 if(footerTop<240)throw Error("Dados de contato institucionais excedem o espaço disponível.");
 const end=footerTop-8;
 const noticeText="Este comprovante confirma o recebimento da manifestação pelo Município. Não constitui parecer, decisão administrativa, certidão ou documento assinado. O andamento poderá ser consultado no portal autenticado do SIGAPRO, mediante o número de protocolo.";
 set(9.4,false,muted);
 const notice=wrap(noticeText,width-12);
 const noticeHeight=13+notice.length*4.5;
 let y=0;
 const centered=(text:string,size:number,bold:boolean,color:string,top:number,step:number,w=width-4)=>{
  set(size,bold,color);return drawLines(wrap(text,w),center,top,step,"center");
 };
 const header=(continued=false)=>{
  let top=continued?11:13;
  if(logoData){
   const info=pdf.getImageProperties(logoData);
   if(!info.width||!info.height)throw Error("Brasão inválido.");
   const slot=continued?17:25;
   const scale=Math.min((continued?38:48)/info.width,slot/info.height),w=info.width*scale,h=info.height*scale;
   pdf.addImage(logoData,info.fileType,center-w/2,top+(slot-h)/2,w,h);
   top+=slot+3;
  }
  top=centered(name,continued?12.5:15,true,ink,top,continued?5.4:6.3);
  if(institution.parentUnit)top=centered(clean(institution.parentUnit),9.5,false,muted,top+1,4.4);
  top=centered(clean(record.unit),10.2,true,accent,top+.7,4.8);
  rule(left,top+3,right,accent,.6); top+=7;
  top=centered(continued?"ATENDIMENTO AO CIDADÃO · CONTINUAÇÃO":"ATENDIMENTO AO CIDADÃO",8.6,true,accent,top,4.3);
  top=centered(continued?"Comprovante de registro de manifestação — continuação":"Comprovante de registro de manifestação",continued?13:16,true,ink,top+1.1,continued?5.8:7);
  top+=4;
  set(14,true,accent);const protocolLines=wrap(protocol,width-14),bandHeight=12+protocolLines.length*6;
  pdf.setFillColor(pale);pdf.roundedRect(left,top,width,bandHeight,1.8,1.8,"F");
  rule(left+2,top+bandHeight,right-2,line,.22);
  centered("NÚMERO DO PROTOCOLO",8.3,true,muted,top+2.3,4);
  set(14,true,accent);drawLines(protocolLines,center,top+7.5,6,"center");
  y=top+bandHeight+8;
  if(y>end-28)throw Error("Cabeçalho institucional excede o espaço disponível.");
 };
 const next=()=>{pdf.addPage();header(true);};
 const ensure=(h:number)=>{
  if(y+h>end)next();
  if(y+h>end)throw Error("Conteúdo institucional excede o espaço disponível.");
 };
 const heading=(label:string,minFollowing=14)=>{
  ensure(11+minFollowing);
  set(10.5,true,accent);pdf.text(label,left+3,y+3.5,{baseline:"middle"});
  pdf.setFillColor(accent);pdf.rect(left,y+1,1.15,5,"F");
  y+=8;rule(left,y,right);y+=3;
 };
 const field=(label:string,value:string)=>{
  const valueText=clean(value)||"Não informado";
  const labelWidth=49,valueX=left+labelWidth+5,pad=3.3,labelStep=4.5,valueStep=5;
  set(10.7);const values=wrap(valueText,right-valueX-5);
  let index=0;
  while(index<values.length){
   set(9.3,true,muted);
   const labels=wrap(index?label+" (continuação)":label,labelWidth-8);
   const minHeight=Math.max(13,labels.length*labelStep+2*pad,valueStep+2*pad);
   if(y+minHeight>end){next();heading("Identificação do atendimento — continuação",minHeight);}
   ensure(minHeight);
   const available=Math.max(1,Math.floor((end-y-2*pad)/valueStep));
   const chunk=values.slice(index,index+available),rowHeight=Math.max(13,labels.length*labelStep+2*pad,chunk.length*valueStep+2*pad);
   pdf.setFillColor(white);pdf.rect(left,y,width,rowHeight,"F");
   pdf.setFillColor(pale);pdf.rect(left,y,labelWidth,rowHeight,"F");
   pdf.setDrawColor(line);pdf.setLineWidth(.2);pdf.rect(left,y,width,rowHeight,"S");pdf.line(left+labelWidth,y,left+labelWidth,y+rowHeight);
   set(9.3,true,muted);drawLines(labels,left+4,y+(rowHeight-labels.length*labelStep)/2,labelStep);
   set(10.7);drawLines(chunk,valueX,y+(rowHeight-chunk.length*valueStep)/2,valueStep);
   y+=rowHeight;index+=chunk.length;
   if(index<values.length){next();heading("Identificação do atendimento — continuação",minHeight);}
  }
 };
 header();
 heading("Identificação do atendimento",13);
 field("Data e hora do registro",date(record.created_at));
 field("Solicitante",record.author_name);
 field("Assunto",record.subject);
 field("Local da ocorrência",record.address);
 if(validFiscalClassification(record.nature_code,record.category_code))field("Tipo e assunto informados",fiscalClassificationLabel(record.nature_code,record.category_code));
 if(clean(record.occurrence_period))field("Período da ocorrência",clean(record.occurrence_period));
 y+=7;
 // Manifestation fragments retain paragraphs, with repeated section labels
 // and a final-page notice immediately after the narrative (not detached).
 const bodyStep=5.15,bodyPad=4.5,afterBody=8;
 set(10.8);
 const body=(clean(record.body)||"Não informado").split(/\r?\n/).flatMap(paragraph=>wrap(paragraph||" ",width-12));
 let cursor=0;
 while(cursor<body.length){
  const remaining=body.length-cursor;
  // A short final fragment and its notice should start together on a fresh page
  // rather than leaving a section title or an isolated notice behind.
  const finalFragmentHeight=11+2*bodyPad+remaining*bodyStep+afterBody+noticeHeight;
  if(remaining<=3&&y+finalFragmentHeight>end&&y+11+2*bodyPad+bodyStep<=end)next();
  heading(cursor?"Manifestação registrada — continuação":"Manifestação registrada",2*bodyPad+bodyStep);
  let capacity=Math.floor((end-y-2*bodyPad)/bodyStep);
  const withNotice=Math.floor((end-y-2*bodyPad-afterBody-noticeHeight)/bodyStep);
  // Keep the last narrative lines with the formal notice whenever possible.
  if(remaining<=capacity&&remaining>withNotice&&remaining>3)capacity=Math.min(capacity,remaining-3);
  const chunk=body.slice(cursor,cursor+Math.max(1,capacity));
  const blockHeight=2*bodyPad+chunk.length*bodyStep;
  ensure(blockHeight);
  pdf.setDrawColor(line);pdf.setLineWidth(.24);pdf.roundedRect(left,y,width,blockHeight,1.6,1.6,"S");
  set(10.8);drawLines(chunk,left+6,y+bodyPad,bodyStep);
  y+=blockHeight;cursor+=chunk.length;
  if(cursor<body.length)next();
 }
 y+=afterBody;
 ensure(noticeHeight);
 pdf.setFillColor(pale);pdf.roundedRect(left,y,width,noticeHeight,1.6,1.6,"F");
 pdf.setFillColor(accent);pdf.rect(left,y+1.7,1.2,noticeHeight-3.4,"F");
 set(9.2,true,accent);pdf.text("ORIENTAÇÃO AO SOLICITANTE",left+6,y+5.3,{baseline:"middle"});
 set(9.4,false,muted);drawLines(notice,left+6,y+9,4.5);
 const pages=pdf.getNumberOfPages();
 for(let i=1;i<=pages;i++){
  pdf.setPage(i);
  rule(left,footerTop,right,accent,.3);
  set(8.3,false,muted);drawLines(footerLines,center,footerTop+2.2,3.9,"center");
  rule(left,282,right,line,.18);
  set(8,true,accent);pdf.text("SIGAPRO Municipal",left,285.7,{baseline:"middle"});
  set(8,false,muted);pdf.text(protocol+"  |  "+i+" / "+pages,right,285.7,{align:"right",baseline:"middle"});
  set(7.8,false,muted);
  drawLines(wrap("Emitido em "+date(issuedAt.toISOString())+(city?"  |  "+city:""),width),center,288.2,3.6,"center");
 }
 return pdf;
}
export async function downloadFiscalReceipt(data:FiscalReceiptData,expectedMunicipalityId:string){
 if(data.institution.municipalityId!==expectedMunicipalityId)throw Error("Identidade municipal divergente.");
 const {loadCommunicationPaperLogo}=await import("@/lib/communicationPaperCapture");
 const logo=data.institution.logoConfigured?await loadCommunicationPaperLogo(expectedMunicipalityId):"";
 const pdf=await createFiscalReceipt(data,logo);
 pdf.save("SIGAPRO-"+fiscalProtocol(data.case).replace("/","-")+".pdf");
}
