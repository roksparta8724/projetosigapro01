export function fiscalProtocol(row:{number:number|string;created_at:string}){
 return "FISC-"+String(row.number).padStart(6,"0")+"/"+new Intl.DateTimeFormat("pt-BR",{year:"numeric",timeZone:"America/Sao_Paulo"}).format(new Date(row.created_at));
}
export type FiscalReceiptRecord={id:string;number:number|string;created_at:string;subject:string;address:string;author_name:string;unit:string;body:string};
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
 const left=19,right=191,width=172,ink="#172e40",muted="#475b6a",line="#c7d2da",accent="#183f55";
 const name=/prefeitura/i.test(institution.name)?clean(institution.name):"Prefeitura Municipal de "+clean(institution.name);
 pdf.setProperties({title:"Comprovante de registro — "+protocol,author:name,subject:"Atendimento ao cidadão — "+record.unit,creator:"SIGAPRO Municipal"});
 const cnpj=validInstitutionCnpj(institution.cnpj);
 const city=[clean(institution.city),clean(institution.state)].filter(Boolean).join(" - ");
 const address=clean(institution.address);
 const contact=[institution.phone&&"Tel. "+clean(institution.phone),clean(institution.email),cnpj&&"CNPJ "+cnpj].filter(Boolean).join("  |  ");
 const set=(size:number,bold=false,color=ink)=>{pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(color);};
 const wrap=(s:string,w=width)=>pdf.splitTextToSize(s,w) as string[];
 set(8,false,muted);
 const footerLines=[...wrap(address),...wrap(contact)].filter(s=>s.trim());
 const footerTop=279-footerLines.length*3.6;
 if(footerTop<240)throw Error("Dados de contato institucionais excedem o espaço disponível.");
 // Reserve the lower document area for the formal notice. Only the final page
 // prints it. The body and identity fields may never cross that reserved area.
 const noticeText="Este comprovante confirma o recebimento da manifestação pelo Município. Não constitui parecer, decisão administrativa, certidão ou documento assinado. O andamento poderá ser consultado no portal autenticado do SIGAPRO, mediante o número de protocolo.";
 set(9,false,muted);
 const notice=wrap(noticeText,width-8);
 const noticeHeight=11+notice.length*4.2;
 const noticeTop=footerTop-8-noticeHeight;
 const end=noticeTop-7;
 let y=0;
 const header=(continued=false)=>{
  let top=15;
  if(logoData){const info=pdf.getImageProperties(logoData);if(!info.width||!info.height)throw Error("Brasão inválido.");const scale=Math.min(40/info.width,26/info.height);const w=info.width*scale,h=info.height*scale;pdf.addImage(logoData,info.fileType,(210-w)/2,top+(26-h)/2,w,h);top+=30;}
  set(14,true);for(const s of wrap(name,166)){pdf.text(s,105,top,{align:"center"});top+=5.8;}
  set(10,false,muted);
  if(institution.parentUnit){for(const s of wrap(clean(institution.parentUnit),166)){pdf.text(s,105,top,{align:"center"});top+=4.5;}}
  set(10,true);for(const s of wrap(clean(record.unit),166)){pdf.text(s,105,top,{align:"center"});top+=4.5;}
  pdf.setDrawColor(accent);pdf.setLineWidth(.55);pdf.line(left,top+2,right,top+2);top+=12;
  set(8.5,true,accent);pdf.text(continued?"ATENDIMENTO AO CIDADÃO / CONTINUAÇÃO":"ATENDIMENTO AO CIDADÃO",left,top);top+=7;
  set(continued?13:17,true);pdf.text(continued?"Comprovante de registro - continuação":"Comprovante de registro de manifestação",left,top);top+=5;
  pdf.setDrawColor(line);pdf.setLineWidth(.25);pdf.line(left,top,right,top);
  top+=7;set(9,true,muted);pdf.text("PROTOCOLO",left,top);set(13,true,accent);pdf.text(protocol,right,top,{align:"right"});top+=4;
  pdf.line(left,top,right,top);y=top+10;if(y>end-20)throw Error("Cabeçalho institucional excede o espaço disponível.");
 };
 const next=()=>{pdf.addPage();header(true);};
 const ensure=(h:number)=>{if(y+h>end)next();};
 const heading=(label:string)=>{ensure(19);set(10.5,true,accent);pdf.text(label,left,y);y+=3;pdf.setDrawColor(line);pdf.setLineWidth(.25);pdf.line(left,y,right,y);y+=7;};
 const field=(label:string,value:string)=>{
  const v=clean(value)||"Não informado",labelWidth=44,valueX=left+labelWidth+5;
  set(9,true,muted);const labels=wrap(label,labelWidth);
  set(11);const lines=wrap(v,right-valueX-2);
  // At least one value line stays with its label; subsequent pages repeat it.
  let index=0;
  while(index<lines.length){
   const labelHeight=Math.max(1,labels.length)*4.2;
   ensure(Math.max(labelHeight,5.2)+5);
   const available=Math.max(1,Math.floor((end-y-4)/5.2));
   const chunk=lines.slice(index,index+available);
   const rowHeight=Math.max(labelHeight,chunk.length*5.2)+4;
   set(9,true,muted);pdf.text(labels,left,y,{lineHeightFactor:1.3});
   set(11);pdf.text(chunk,valueX,y,{lineHeightFactor:1.34});
   y+=rowHeight;pdf.setDrawColor(line);pdf.setLineWidth(.15);pdf.line(left,y-2,right,y-2);
   index+=chunk.length;
   if(index<lines.length)next();
  }
  y+=1.5;
 };
 header();
 heading("01  Identificação do atendimento");
 field("Data e hora do registro",date(record.created_at));
 field("Solicitante",record.author_name);
 field("Assunto",record.subject);
 field("Local da ocorrência",record.address);
 y+=5;
 heading("02  Manifestação registrada");
 set(11);for(const paragraph of clean(record.body).split(/\r?\n/)){const lines=wrap(paragraph||" ");for(const s of lines){ensure(5.5);set(11);pdf.text(s,left,y);y+=5.5;}}
 // Formal lower-page notice, not a floating dashboard card. Keep the original
 // receipt's legal meaning and never imply a signature or administrative ruling.
 pdf.setDrawColor(accent);pdf.setLineWidth(.4);pdf.line(left,noticeTop,right,noticeTop);
 set(9,true,accent);pdf.text("ORIENTAÇÃO AO SOLICITANTE",left,noticeTop+5);
 set(9,false,muted);pdf.text(notice,left,noticeTop+10,{lineHeightFactor:1.32});
 const pages=pdf.getNumberOfPages();
 for(let i=1;i<=pages;i++){pdf.setPage(i);pdf.setDrawColor(line);pdf.line(left,footerTop,right,footerTop);let fy=footerTop+4.5;set(8,false,muted);for(const s of footerLines){pdf.text(s,105,fy,{align:"center"});fy+=3.6;}set(8,true,accent);pdf.text("SIGAPRO Municipal",left,285);set(8,false,muted);pdf.text(protocol+"  |  "+i+" / "+pages,right,285,{align:"right"});set(7.5,false,muted);pdf.text("Emitido em "+date(issuedAt.toISOString())+(city?"  |  "+city:""),left,290);}
 return pdf;
}
export async function downloadFiscalReceipt(data:FiscalReceiptData,expectedMunicipalityId:string){
 if(data.institution.municipalityId!==expectedMunicipalityId)throw Error("Identidade municipal divergente.");
 const {loadCommunicationPaperLogo}=await import("@/lib/communicationPaperCapture");
 const logo=data.institution.logoConfigured?await loadCommunicationPaperLogo(expectedMunicipalityId):"";
 const pdf=await createFiscalReceipt(data,logo);
 pdf.save("SIGAPRO-"+fiscalProtocol(data.case).replace("/","-")+".pdf");
}
