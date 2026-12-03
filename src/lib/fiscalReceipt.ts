export function fiscalProtocol(row:{number:number|string;created_at:string}){
 return "FISC-"+String(row.number).padStart(6,"0")+"/"+new Intl.DateTimeFormat("pt-BR",{year:"numeric",timeZone:"America/Sao_Paulo"}).format(new Date(row.created_at));
}
type Receipt={number:number|string;created_at:string;subject:string;address:string;author_name:string;unit:string};
export async function downloadFiscalReceipt(record:Receipt,protocol:string){
 const {jsPDF}=await import("jspdf");
 const pdf=new jsPDF({unit:"mm",format:"a4"});
 pdf.setProperties({title:"Comprovante de protocolo "+protocol,author:"SIGAPRO Municipal"});
 const width=174;
 pdf.setFillColor(17,52,76);pdf.rect(0,0,210,37,"F");
 pdf.setTextColor(255);pdf.setFont("helvetica","bold");pdf.setFontSize(18);pdf.text("SIGAPRO Municipal",18,15);
 pdf.setFont("helvetica","normal");pdf.setFontSize(10);pdf.text("Sistema Integrado de Gestão e Aprovação de Projetos",18,23);pdf.text("ATENDIMENTO AO CIDADÃO | FISCALIZAÇÃO",18,30);
 let y=49;pdf.setTextColor(19,45,67);pdf.setFont("helvetica","bold");pdf.setFontSize(16);pdf.text("Comprovante de registro",18,y);y+=11;
 pdf.setFontSize(20);pdf.text(protocol,18,y);y+=12;
 pdf.setDrawColor(194,211,224);pdf.line(18,y,192,y);y+=9;
 const field=(label:string,value:string)=>{
  pdf.setFont("helvetica","bold");pdf.setFontSize(10);pdf.setTextColor(68,91,109);pdf.text(label,18,y);y+=6;
  pdf.setFont("helvetica","normal");pdf.setFontSize(11);pdf.setTextColor(19,45,67);
  for(const line of pdf.splitTextToSize(value||"Não informado",width)){if(y>268){pdf.addPage();y=20;}pdf.text(line,18,y);y+=5.5;}y+=5;
 };
 field("Data e hora do registro",new Date(record.created_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}));
 field("Unidade destinatária",record.unit||"Fiscalização");field("Solicitante",record.author_name);field("Assunto",record.subject);field("Local informado",record.address);
 if(y>248){pdf.addPage();y=20;}
 pdf.setFontSize(10);pdf.setTextColor(68,91,109);pdf.text(pdf.splitTextToSize("Este comprovante confirma o registro da manifestação. Não constitui parecer, decisão administrativa ou documento assinado. Consulte as movimentações no ambiente autenticado do SIGAPRO.",width),18,y+4);
 for(let i=1;i<=pdf.getNumberOfPages();i++){pdf.setPage(i);pdf.setFontSize(9);pdf.setTextColor(90,110,126);pdf.text(protocol+"  |  "+i+" / "+pdf.getNumberOfPages(),18,286);}
 pdf.save("SIGAPRO-"+protocol.replace("/","-")+".pdf");
}
