type PropertyPdfRecord={id:string;iptu_code:string;address:string;registry_code?:string;lot?:string;block?:string;zone_code?:string;usage_type?:string;area_m2?:number|string;construction_standard?:string;work_type?:string;building_type?:string;cib?:string;venal_total?:string;exercise?:string};
type PropertyPdfHolder={name:string;document:string;role:string;share:string};
type PropertyPdfSupplement={cib:string;exercise:string;land_area:string;built_area:string;venal_land:string;venal_building:string;venal_total:string;iptu_amount:string;source:string;external_id:string;holders:PropertyPdfHolder[]};
export type PropertyInformationPdfInput={municipalityName:string;departmentName?:string;municipalityAddress?:string;municipalityPhone?:string;logoDataUrl?:string;property:PropertyPdfRecord;supplement:PropertyPdfSupplement|null;version:number;generatedAt?:Date};
type Color=[number,number,number];
const navy:Color=[17,47,73],teal:Color=[8,119,145],ink:Color=[26,43,58],muted:Color=[85,105,120],line:Color=[204,216,224],soft:Color=[241,247,250],white:Color=[255,255,255];
const clean=(value:unknown,fallback="Não informado")=>{const safe=Array.from(String(value??"")).map(character=>{const code=character.charCodeAt(0);return code<32||code===127?" ":character;}).join("");const text=safe.replace(/[–—]/g,"-").replace(/\s+/g," ").trim();return text||fallback;};
const numeric=(value:unknown)=>{const raw=String(value??"").trim();if(!raw)return null;const normalized=raw.includes(",")?raw.replace(/\./g,"").replace(",","."):raw;const parsed=Number(normalized);return Number.isFinite(parsed)?parsed:null;};
const number=(value:unknown,suffix="")=>{const parsed=numeric(value);return parsed==null?"Não informado":parsed.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+suffix;};
const money=(value:unknown)=>{const parsed=numeric(value);return parsed==null?"Não informado":parsed.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});};
const maskDocument=(value:string)=>{const raw=clean(value,"");if(!raw)return"Documento não informado";const digits=raw.replace(/\D/g,"");return digits.length>4?"•••."+digits.slice(-4):"••••";};
const imageFormat=(value:string)=>value.startsWith("data:image/jpeg")?"JPEG":"PNG";

export async function buildPropertyInformationPdf(input:PropertyInformationPdfInput):Promise<Blob>{
 const {jsPDF}=await import("jspdf");
 const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4",compress:true});
 const width=210,height=297,margin=15,content=width-margin*2,footerY=284;
 const generated=input.generatedAt??new Date();const supplement=input.supplement;let y=0;
 const setText=(color:Color)=>pdf.setTextColor(color[0],color[1],color[2]);
 const setFill=(color:Color)=>pdf.setFillColor(color[0],color[1],color[2]);
 const setDraw=(color:Color)=>pdf.setDrawColor(color[0],color[1],color[2]);
 const header=(continuation=false)=>{
  setFill(navy);pdf.rect(0,0,width,38,"F");setFill(teal);pdf.rect(0,0,5,38,"F");
  let textX=margin;
  if(input.logoDataUrl?.startsWith("data:image/")){try{pdf.addImage(input.logoDataUrl,imageFormat(input.logoDataUrl),margin,8,20,20,undefined,"FAST");textX=40;}catch{/* The official text remains if a browser image cannot be embedded. */}}
  setText(white);pdf.setFont("helvetica","bold");pdf.setFontSize(11);pdf.text(clean(input.municipalityName,"Prefeitura Municipal").toUpperCase(),textX,12,{maxWidth:112});
  pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.text(clean(input.departmentName,"Cadastro Imobiliário"),textX,17,{maxWidth:112});
  const contact=[clean(input.municipalityAddress,""),clean(input.municipalityPhone,"")].filter(Boolean).join(" · ");if(contact){pdf.setFontSize(6.8);pdf.text(contact,textX,21.5,{maxWidth:112});}
  pdf.setFont("helvetica","bold");pdf.setFontSize(15);pdf.text(continuation?"Boletim de Informação Cadastral - continuação":"Boletim de Informação Cadastral",margin,33);
  pdf.setFont("helvetica","normal");pdf.setFontSize(7);pdf.text("Emitido em "+generated.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}),width-margin,12,{align:"right"});
  y=45;
 };
 const ensure=(needed:number)=>{if(y+needed<=footerY-7)return;pdf.addPage();header(true);};
 const section=(title:string)=>{ensure(9);setFill(soft);setDraw(line);pdf.roundedRect(margin,y,content,7,1.5,1.5,"FD");setText(navy);pdf.setFont("helvetica","bold");pdf.setFontSize(8.5);pdf.text(title.toUpperCase(),margin+3,y+4.7);y+=9;};
 const grid=(items:Array<[string,unknown]>,columns=2)=>{
  const gap=3,cellW=(content-gap*(columns-1))/columns;
  for(let i=0;i<items.length;i+=columns){const row=items.slice(i,i+columns);const prepared=row.map(([label,value])=>({label:clean(label),lines:pdf.splitTextToSize(clean(value),cellW-6) as string[]}));const rowH=Math.max(11,...prepared.map(item=>7.4+item.lines.length*3.3));ensure(rowH+1);
   row.forEach((_,index)=>{const x=margin+index*(cellW+gap);setDraw(line);pdf.roundedRect(x,y,cellW,rowH,1.3,1.3,"S");setText(muted);pdf.setFont("helvetica","bold");pdf.setFontSize(6.4);pdf.text(prepared[index].label.toUpperCase(),x+3,y+3.9);setText(ink);pdf.setFont("helvetica","normal");pdf.setFontSize(8.6);pdf.text(prepared[index].lines,x+3,y+7.9);});y+=rowH+2.5;
  }
 };
 header();
 setFill(soft);setDraw(line);pdf.roundedRect(margin,y,content,12,1.5,1.5,"FD");setText(navy);pdf.setFont("helvetica","bold");pdf.setFontSize(10);pdf.text("INSCRIÇÃO "+clean(input.property.iptu_code),margin+4,y+5);setText(muted);pdf.setFont("helvetica","normal");pdf.setFontSize(7.5);pdf.text("Consulta cadastral - sem valor de certidão ou lançamento tributário",margin+4,y+9.5);y+=16;
 section("Identificação do imóvel");
 grid([["Inscrição imobiliária",input.property.iptu_code],["CIB",supplement?.cib||input.property.cib],["Matrícula",input.property.registry_code],["Endereço do imóvel",input.property.address],["Quadra",input.property.block],["Lote",input.property.lot],["Zoneamento",input.property.zone_code],["Uso",input.property.usage_type],["Padrão construtivo",input.property.construction_standard],["Tipo de obra",input.property.work_type],["Edificação",input.property.building_type],["Identificador interno",input.property.id]],3);
 section("Áreas e dados fiscais");
 grid([["Área cadastral",number(input.property.area_m2," m²")],["Área do terreno",number(supplement?.land_area," m²")],["Área construída",number(supplement?.built_area," m²")],["Exercício fiscal",supplement?.exercise||input.property.exercise],["Valor venal do terreno",money(supplement?.venal_land)],["Valor venal da construção",money(supplement?.venal_building)],["Valor venal total",money(supplement?.venal_total||input.property.venal_total)],["IPTU lançado na origem",money(supplement?.iptu_amount)]],2);
 section("Titularidades cadastradas");
 const holders=supplement?.holders??[];
 if(!holders.length)grid([["Situação","Nenhuma titularidade registrada na ficha consultada."]],1);else grid(holders.flatMap((holder,index)=>[["Titular "+(index+1),clean(holder.name)],["Vínculo / participação",clean(holder.role)+(holder.share?" · "+clean(holder.share)+"%":"")],["Documento",maskDocument(holder.document)]] as Array<[string,unknown]>),3);
 section("Origem e controle da informação");
 grid([["Fonte oficial / conferência",supplement?.source],["Identificador na origem",supplement?.external_id],["Versão da ficha",String(input.version)],["Data desta emissão",generated.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})]],2);
 ensure(18);setDraw(teal);pdf.setLineWidth(.5);pdf.line(margin,y,margin+content,y);y+=5;setText(muted);pdf.setFont("helvetica","normal");pdf.setFontSize(7.2);const note=pdf.splitTextToSize("Documento gerado pelo SIGAPRO para consulta administrativa. Reproduz os dados confirmados na ficha cadastral na data da emissão. Não constitui certidão de propriedade, certidão tributária, guia de arrecadação ou lançamento de IPTU.",content) as string[];pdf.text(note,margin,y);y+=note.length*3.3;
 pdf.setProperties({title:"Boletim de Informação Cadastral - "+clean(input.property.iptu_code),subject:"Consulta cadastral municipal",author:clean(input.municipalityName,"SIGAPRO"),creator:"SIGAPRO Municipal",keywords:"cadastro imobiliário, IPTU, boletim cadastral"});
 const pages=pdf.getNumberOfPages();for(let page=1;page<=pages;page++){pdf.setPage(page);setDraw(line);pdf.setLineWidth(.2);pdf.line(margin,footerY,margin+content,footerY);setText(muted);pdf.setFont("helvetica","normal");pdf.setFontSize(6.5);pdf.text("SIGAPRO Municipal · Ficha "+clean(input.property.iptu_code),margin,footerY+4);pdf.text("Página "+page+" de "+pages,width-margin,footerY+4,{align:"right"});}
 return pdf.output("blob");
}

export function downloadPropertyInformationPdf(blob:Blob,registration:string){const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="Boletim_Cadastral_"+clean(registration,"imovel").replace(/[^a-zA-Z0-9_-]/g,"-")+".pdf";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);}
