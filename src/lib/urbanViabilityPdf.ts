import {jsPDF} from "jspdf";
import {isViabilityParameters,validateUrbanViability,viabilityParameterLabel,type UrbanViabilityResult} from "@/lib/urbanViability";

export async function buildUrbanViabilityPdf(input:UrbanViabilityResult,iptu:string,municipalityName:string,logo?:string|null){
 const result=validateUrbanViability(input,input.municipalityId,input.selectedUse);
 if(!isViabilityParameters(result))throw Error("Ficha sem evidência suficiente.");
 const pdf=new jsPDF({unit:"mm",format:"a4",orientation:"portrait",compress:true});
 const left=17,width=176,footer=280;
 let y=0;
 const write=(value:string,size=10,color:[number,number,number]=[40,55,70],bold=false)=>{
  pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(...color);
  const lines=pdf.splitTextToSize(value,width) as string[],height=size*0.42+1.3;
  for(const line of lines){if(y+height>footer-8){nextPage();pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(...color)}pdf.text(line,left,y);y+=height;}
 };
 function header(){
  pdf.setFillColor(11,48,70);pdf.rect(0,0,210,31,"F");
  pdf.setTextColor(255);pdf.setFont("helvetica","bold");pdf.setFontSize(14);pdf.text("SIGAPRO | Consulta prévia urbanística",left,13);
  pdf.setFont("helvetica","normal");pdf.setFontSize(9);pdf.text("Ficha informativa · Sem efeito autorizativo",left,21);
  y=43;
 }
 function nextPage(){pdf.addPage();header()}
 const date=(value:string)=>value.split("-").reverse().join("/");
 header();
 if(logo){try{const props=pdf.getImageProperties(logo);const scale=Math.min(16/props.width,16/props.height);pdf.addImage(logo,props.fileType,left,y-4,props.width*scale,props.height*scale);y+=19}catch{/* a ficha não depende de uma imagem */}}
 write(municipalityName,14,[11,48,70],true);
 write("Inscrição imobiliária: "+iptu+" | Consulta: "+date(result.asOf));
 y+=3;write("Zona: "+result.zoneCode+" | Uso: "+result.selectedUse,12,[11,48,70],true);
 write("Mapa: "+result.mapVersion+" · "+result.mapLegalReference);
 write("SHA-256 do mapa: "+result.mapSha256,8);
 write("SHA-256 da geometria cadastral: "+result.parcelSha256,8);
 write("Versão dos parâmetros: "+result.version+" · Vigente desde "+date(result.effectiveFrom));
 y+=3;
 for(const item of result.parameters){
  if(y>footer-48)nextPage();
  pdf.setDrawColor(207,219,230);pdf.line(left,y-5.5,left+width,y-5.5);
  const info=viabilityParameterLabel(item);write(info.label+" — "+info.direction+": "+info.value,12,[11,48,70],true);
  write(item.reference);write(item.documentTitle+" · Página "+item.page,9);write("SHA-256: "+item.documentSha256,8);y+=4;
 }
 write("Importante: esta ficha é exclusivamente informativa. Não substitui certidão de uso e ocupação do solo, não autoriza obras e não comprova permissibilidade ou aprovação. Condicionantes dependem da análise municipal.",10,[11,48,70],true);
 const pages=pdf.getNumberOfPages();
 for(let i=1;i<=pages;i++){pdf.setPage(i);pdf.setDrawColor(207,219,230);pdf.line(left,footer,left+width,footer);pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.setTextColor(70,85,100);pdf.text("SIGAPRO · Ficha informativa",left,footer+5);pdf.text(i+" / "+pages,left+width,footer+5,{align:"right"})}
 return pdf;
}
