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
 const width=210,margin=15,content=width-margin*2,footerY=284;
 const generated=input.generatedAt??new Date();const supplement=input.supplement;let y=0;
 const setText=(color:Color)=>pdf.setTextColor(color[0],color[1],color[2]);
 const setFill=(color:Color)=>pdf.setFillColor(color[0],color[1],color[2]);
 const setDraw=(color:Color)=>pdf.setDrawColor(color[0],color[1],color[2]);
 const header=(continuation=false)=>{
  const logo=input.logoDataUrl;
  if(!logo?.startsWith("data:image/"))throw Error("Brasão municipal indisponível.");
  try {
   const image=pdf.getImageProperties(logo);
   const scale=Math.min(26/image.width,22/image.height);
   const w=image.width*scale,h=image.height*scale;
   pdf.addImage(logo,imageFormat(logo),28-w/2,21-h/2,w,h,"municipal","FAST");
  } catch {throw Error("Não foi possível inserir o brasão no boletim. Confira a imagem institucional.");}
  const right=width-margin;
  const label=(value:string,size:number,bold:boolean,color:Color)=>{
   pdf.setFont("helvetica",bold?"bold":"normal").setFontSize(size);
   setText(color);
   const lines=pdf.splitTextToSize(value,148) as string[];
   pdf.text(lines,47,y);
   y+=lines.length*size*.42+1;
  };
  y=13;
  label(clean(input.municipalityName).toUpperCase(),12,true,navy);
  label(clean(input.departmentName,"Cadastro Imobiliário"),9,true,teal);
  label(clean(input.municipalityAddress,"Endereço institucional não informado"),8.5,false,ink);
  if(input.municipalityPhone){
   const phone=clean(input.municipalityPhone).replace(/^(\d{2})(\d{4,5})(\d{4})$/,"($1) $2-$3");
   label("Tel. "+phone,8.5,false,ink);
  }
  y=Math.max(36,y+1);
  setDraw(teal);pdf.setLineWidth(.65);pdf.line(margin,y,right,y);
  pdf.setLineWidth(.2);
  setText(navy);pdf.setFont("helvetica","bold").setFontSize(16);
  pdf.text("Boletim de Informação Cadastral",margin,y+9);
  setText(teal);pdf.setFontSize(8);
  pdf.text(continuation?"CONTINUAÇÃO":"CONSULTA ADMINISTRATIVA",right,y+8.5,{align:"right"});
  y+=14;
  setFill(soft);
  pdf.setFontSize(11);
  const registration=pdf.splitTextToSize(clean(input.property.iptu_code),110) as string[];
  const band=11+registration.length*4.6;
  pdf.rect(margin,y,content,band,"F");
  pdf.setFontSize(7.5);setText(muted);
  pdf.text("INSCRIÇÃO IMOBILIÁRIA",margin+4,y+5);
  pdf.text("EMISSÃO",right-4,y+5,{align:"right"});
  pdf.setFontSize(11);setText(navy);
  pdf.text(registration,margin+4,y+11);
  pdf.setFontSize(9);
  pdf.text(generated.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}),right-4,y+11,{align:"right"});
  y+=band+4;
 };
 const ensure=(needed:number)=>{if(y+needed<=footerY-7)return;pdf.addPage();header(true);};
 let pendingTitle="";
 const section=(title:string)=>{pendingTitle=title;};
 const drawSection=()=>{
  setFill(navy);pdf.rect(margin,y,content,8,"F");
  setFill(teal);pdf.rect(margin,y,1.6,8,"F");
  setText(white);pdf.setFont("helvetica","bold").setFontSize(9);
  pdf.text(pendingTitle.toUpperCase(),margin+4,y+5.5);
  pendingTitle="";y+=9;
 };
 const grid=(items:Array<[string,unknown]>,columns=2)=>{
  const gap=3,cellW=(content-gap*(columns-1))/columns;
  for(let i=0;i<items.length;i+=columns){
   pdf.setFont("helvetica","normal").setFontSize(9.5);
   const row=items.slice(i,i+columns).map(([label,value])=>({
    label,lines:pdf.splitTextToSize(clean(value),cellW-7) as string[]
   }));
   const rowH=9+Math.max(...row.map(item=>item.lines.length))*4;
   ensure(rowH+(pendingTitle?9:0));
   if(pendingTitle)drawSection();
   row.forEach(({label,lines},index)=>{
    const x=margin+index*(cellW+gap);
    setText(muted);pdf.setFont("helvetica","bold").setFontSize(7.5);
    pdf.text(label.toUpperCase(),x+3,y+4);
    setText(ink);pdf.setFont("helvetica","normal").setFontSize(9.5);
    pdf.text(lines,x+3,y+9);
    setDraw(line);pdf.line(x,y+rowH-.5,x+cellW,y+rowH-.5);
   });
   y+=rowH;
  }
  y+=2;
 };
 header();
 section("Identificação do imóvel");
 grid([["Endereço do imóvel",input.property.address]],1);
 grid([["Matrícula",input.property.registry_code],["Quadra",input.property.block],["Lote",input.property.lot],["CIB",supplement?.cib||input.property.cib],["Zoneamento",input.property.zone_code],["Uso",input.property.usage_type],["Padrão construtivo",input.property.construction_standard],["Tipo de obra",input.property.work_type],["Edificação",input.property.building_type]],3);
 section("Áreas e dados fiscais");
 grid([["Área cadastral",number(input.property.area_m2," m²")],["Área do terreno",number(supplement?.land_area," m²")],["Área construída",number(supplement?.built_area," m²")],["Exercício fiscal",supplement?.exercise||input.property.exercise],["Valor venal do terreno",money(supplement?.venal_land)],["Valor venal da construção",money(supplement?.venal_building)],["Valor venal total",money(supplement?.venal_total||input.property.venal_total)],["IPTU lançado na origem",money(supplement?.iptu_amount)]],2);
 section("Titularidades cadastradas");
 const holders=supplement?.holders??[];
 if(!holders.length)grid([["Situação","Nenhuma titularidade registrada na ficha consultada."]],1);else grid(holders.flatMap((holder,index)=>[["Titular "+(index+1),clean(holder.name)],["Vínculo / participação",clean(holder.role)+(holder.share?" · "+clean(holder.share)+"%":"")],["Documento",maskDocument(holder.document)]] as Array<[string,unknown]>),3);
 section("Origem e controle da informação");
 grid([["Fonte oficial / conferência",supplement?.source],["Identificador na origem",supplement?.external_id],["Versão da ficha",String(input.version)]],3);
 ensure(18);setDraw(teal);pdf.setLineWidth(.5);pdf.line(margin,y,margin+content,y);y+=5;setText(muted);pdf.setFont("helvetica","normal");pdf.setFontSize(8.4);const note=pdf.splitTextToSize("Documento gerado pelo SIGAPRO para consulta administrativa. Reproduz os dados confirmados na ficha cadastral na data da emissão. Não constitui certidão de propriedade, certidão tributária, guia de arrecadação ou lançamento de IPTU.",content) as string[];pdf.text(note,margin,y);y+=note.length*3.3;
 pdf.setProperties({title:"Boletim de Informação Cadastral - "+clean(input.property.iptu_code),subject:"Consulta cadastral municipal",author:clean(input.municipalityName,"SIGAPRO"),creator:"SIGAPRO Municipal",keywords:"cadastro imobiliário, IPTU, boletim cadastral"});
 const pages=pdf.getNumberOfPages();for(let page=1;page<=pages;page++){pdf.setPage(page);setDraw(line);pdf.setLineWidth(.2);pdf.line(margin,footerY,margin+content,footerY);setText(muted);pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.text("SIGAPRO Municipal · Cadastro Imobiliário",margin,footerY+4);pdf.text("Página "+page+" de "+pages,width-margin,footerY+4,{align:"right"});}
 return pdf.output("blob");
}

export function downloadPropertyInformationPdf(blob:Blob,registration:string){const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="Boletim_Cadastral_"+clean(registration,"imovel").replace(/[^a-zA-Z0-9_-]/g,"-")+".pdf";document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30000);}
