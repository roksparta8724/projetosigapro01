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
 const end=footerTop-7;
 let y=0;
 const header=(continued=false)=>{
  pdf.setFillColor(accent);pdf.rect(left,13,width,0.8,"F");
  let top=19;
  if(logoData){const info=pdf.getImageProperties(logoData);if(!info.width||!info.height)throw Error("Brasão inválido.");const scale=Math.min(40/info.width,23/info.height);const w=info.width*scale,h=info.height*scale;pdf.addImage(logoData,info.fileType,(210-w)/2,top+(23-h)/2,w,h);top+=27;}
  set(14,true);const title=wrap(name,166);for(const s of title){pdf.text(s,105,top,{align:"center"});top+=5.7;}
  set(10,false,muted);
  if(institution.parentUnit){for(const s of wrap(clean(institution.parentUnit),166)){pdf.text(s,105,top,{align:"center"});top+=4.5;}}
  set(10,true);for(const s of wrap(clean(record.unit),166)){pdf.text(s,105,top,{align:"center"});top+=4.5;}
  pdf.setDrawColor(line);pdf.setLineWidth(.25);pdf.line(left,top+2,right,top+2);top+=10;
  set(9,true,accent);pdf.text(continued?"ATENDIMENTO AO CIDADÃO  /  CONTINUAÇÃO":"ATENDIMENTO AO CIDADÃO",left,top);top+=7;
  set(continued?14:18,true);pdf.text(continued?protocol:"Comprovante de registro",left,top);top+=continued?7:10;
  if(!continued){pdf.setFillColor("#edf3f6");pdf.setDrawColor(line);pdf.roundedRect(left,top,width,19,2,2,"FD");set(8,true,muted);pdf.text("PROTOCOLO",left+5,top+5.4);set(16,true,accent);pdf.text(protocol,left+5,top+13.3);top+=26;}
  y=top;if(y>end-18)throw Error("Cabeçalho institucional excede o espaço disponível.");
 };
 const next=()=>{pdf.addPage();header(true);};
 const ensure=(h:number)=>{if(y+h>end)next();};
 const heading=(label:string)=>{ensure(14);set(10,true,accent);pdf.text(label,left,y);y+=3;pdf.setDrawColor(line);pdf.line(left,y,right,y);y+=6;};
 const field=(label:string,value:string)=>{
  const v=clean(value)||"Não informado";
  set(11);const lines=wrap(v);
  ensure(13);set(8.5,true,muted);pdf.text(label,left,y);y+=5;
  for(const s of lines){ensure(5.1);set(11);pdf.text(s,left,y);y+=5.1;}y+=4;
 };
 header();
 heading("01  Identificação do atendimento");
 field("Data e hora do registro",date(record.created_at));
 field("Solicitante",record.author_name);
 field("Assunto",record.subject);
 field("Local da ocorrência",record.address);
 heading("02  Manifestação registrada");
 set(10.5);for(const paragraph of clean(record.body).split(/\r?\n/)){const lines=wrap(paragraph||" ");for(const s of lines){ensure(5);set(10.5);pdf.text(s,left,y);y+=5;}}y+=5;
 ensure(29);pdf.setFillColor("#f3f6f8");pdf.setDrawColor(line);
 set(9,false,muted);const notice=wrap("Este comprovante confirma o recebimento da manifestação pelo município. Não constitui parecer, decisão administrativa, certidão ou documento assinado. Consulte o andamento no portal autenticado do SIGAPRO.",width-10);
 const boxHeight=13+notice.length*4;ensure(boxHeight);pdf.roundedRect(left,y-3,width,boxHeight,2,2,"FD");set(9,true,accent);pdf.text("ORIENTAÇÃO AO SOLICITANTE",left+5,y+2);set(9,false,muted);pdf.text(notice,left+5,y+8,{lineHeightFactor:1.26});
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
