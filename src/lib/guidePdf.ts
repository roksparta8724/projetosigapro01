import type { GuiaRecolhimentoOficialProps } from "@/components/GuiaRecolhimentoOficial";
import type { jsPDF as Pdf } from "jspdf";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QRCodeSVG } from "qrcode.react";
import { encodeBankBarcodeI25, normalizeOfficialBanking } from "@/lib/bankCodes";
import { isValidPixPayload, pixPayloadAmountCents } from "@/lib/pix";
import { prepareGuideImageSource } from "@/lib/guideAssets";

const M=10, W=190, BOTTOM=281;
const INK="#17314a", MUTED="#52677b", NAVY="#103a58", LINE="#c6d4df", PALE="#edf3f7";
const money=(n:unknown)=>"R$ "+Number(n||0).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const clean=(v:unknown)=>Array.from(String(v??""),ch=>{const code=ch.charCodeAt(0);return code<32||code===127?" ":ch;}).join("").replace(/\s+/g," ").trim();
function date(value:unknown) {
  const s=clean(value); const match=/^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return match?match[3]+"/"+match[2]+"/"+match[1]:s||"Não informado";
}
function lineFormat(d:string) {
  return d.length===47?[d.slice(0,5)+"."+d.slice(5,10),d.slice(10,15)+"."+d.slice(15,21),d.slice(21,26)+"."+d.slice(26,32),d[32],d.slice(33)].join(" "):
    d.length===48?d.match(/.{12}/g)!.join(" "):"";
}
type Cell={label:string;value:unknown;w:number;size?:number;bold?:boolean};
type QrRun={x:number;y:number;w:number};

/** Uses the existing QR encoder, but prints its black modules as PDF vectors,
 * with the standard four-module quiet zone. No canvas or remote QR service. */
export function guideQrGeometry(payload:string):{size:number;runs:QrRun[]} {
  if(!isValidPixPayload(payload))throw Error("Código Pix inválido.");
  const svg=renderToStaticMarkup(createElement(QRCodeSVG,{value:payload,level:"M",marginSize:4,size:256,fgColor:"#000000",bgColor:"#ffffff"}));
  const size=Number(svg.match(/viewBox="0 0 (\d+) \d+"/)?.[1]);
  const path=svg.match(/<path fill="#000000" d="([^"]+)"/)?.[1]||"";
  const runs=Array.from(path.matchAll(/M(\d+)[ ,](\d+)\s*h(\d+)v1H\d+z/g),m=>({x:Number(m[1]),y:Number(m[2]),w:Number(m[3])}));
  if(!size||!runs.length||runs.some(r=>r.x<4||r.y<4||r.x+r.w>size-4||r.y>=size-4))throw Error("Não foi possível representar o QR Pix com segurança.");
  return {size,runs};
}

export function guidePaymentMarks(props:GuiaRecolhimentoOficialProps){
  const g=props.guia;
  if(g.nonPayablePreview)return {barcode:"",digitableLine:"",pix:""};
  const banking=normalizeOfficialBanking(g.codigoBarras,g.linhaDigitavel);
  const raw=String((g.bankEnvironment==="test"?g.qaSandboxPixPayload:g.pixPayload)||"").trim();
  let pix="";
  if(raw){
    if(!isValidPixPayload(raw))throw Error("Pix informado na guia é inválido.");
    const cents=pixPayloadAmountCents(raw);
    if(cents!==null&&cents!==Math.round(Number(g.valorCobrado??g.valorDocumento??0)*100))
      throw Error("Valor do Pix diverge do valor da guia.");
    if(g.bankEnvironment!=="test"||raw===g.pixPayload)pix=raw;
  }
  return {...banking,pix};
}

/** Generates a genuine, selectable-text A4 PDF. Every box derives its height
 * from measured wrapped text; rows and payment areas never straddle pages. */
export async function createGuidePdf(props:GuiaRecolhimentoOficialProps):Promise<Pdf>{
  const {jsPDF}=await import("jspdf");
  const {prefeitura:p,contribuinte:c,guia:g,itens}=props;
  const pdf=new jsPDF({unit:"mm",format:"a4",compress:true,precision:5});
  const preview=g.nonPayablePreview===true, qa=g.bankEnvironment==="test";
  const marks=guidePaymentMarks(props);
  const paid=!preview&&!qa&&Boolean(g.bankAuthenticatedAt||(g.bankStatus==="processed"&&g.bankStatusDetail==="accredited"));
  const sum=(k:keyof typeof itens[number])=>itens.reduce((s,a)=>s+Number(a[k]||0),0);
  const total=Number(g.valorCobrado??g.valorDocumento??sum("total"));
  const title=preview?"PRÉVIA DE GUIA — NÃO PAGÁVEL":"GUIA DE RECOLHIMENTO MUNICIPAL";
  pdf.setProperties({title:"DAM "+clean(g.numeroGuia),subject:preview?"Prévia administrativa não pagável":"Original da guia municipal"});
  const issued=new Date(g.dataDocumento||"2000-01-01T00:00:00.000Z");
  pdf.setCreationDate(Number.isNaN(issued.getTime())?new Date("2000-01-01T00:00:00.000Z"):issued);
  let y=M;
  let logo="";
  if(p.logoUrl){
    logo=await prepareGuideImageSource(p.logoUrl).catch(()=>"");
    if(!logo.startsWith("data:image/"))logo="";
    // SVG and other browser-only formats are rasterized only as an image,
    // never as the document itself. Already embedded PNG/JPEG remain intact.
    if(logo&&!/^data:image\/(png|jpeg|jpg|webp);/i.test(logo)&&typeof Image!=="undefined"&&typeof document!=="undefined"){
      try {
        const img=new Image();img.src=logo;await img.decode();
        const cv=document.createElement("canvas");cv.width=img.naturalWidth;cv.height=img.naturalHeight;
        cv.getContext("2d")?.drawImage(img,0,0);logo=cv.toDataURL("image/png");
      }catch{logo="";}
    }
  }
  const font=(size=9,bold=false,color=INK)=>{pdf.setFont("helvetica",bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(color);};
  const lines=(value:unknown,width:number,size=9,bold=false):string[]=>{
    font(size,bold); return pdf.splitTextToSize(clean(value)||"—",Math.max(width,1)) as string[];
  };
  const lh=(size:number)=>size*0.352778*1.24;
  const print=(values:string[],x:number,top:number,size=9,bold=false,color=INK,align:"left"|"right"|"center"="left")=>{
    font(size,bold,color);values.forEach((v,i)=>pdf.text(v,x,top+size*0.352778+i*lh(size),{align}));
  };
  const rect=(x:number,top:number,w:number,h:number,fill="#ffffff",stroke=LINE)=>{
    pdf.setDrawColor(stroke);pdf.setFillColor(fill);pdf.setLineWidth(0.22);pdf.roundedRect(x,top,w,h,1.2,1.2,"FD");
  };
  function header(continued=false){
    y=M;
    // Avoid an empty logo card: reserve width only when the real crest decodes.
    let logoWidth=0;
    if(logo){
      try{
        const info=pdf.getImageProperties(logo);const ratio=Math.min(22/info.width,21/info.height);
        if(Number.isFinite(ratio)&&ratio>0){pdf.addImage(logo,info.fileType,M,y,info.width*ratio,info.height*ratio);logoWidth=27;}
      }catch{logoWidth=0;}
    }
    const name=lines(p.nome,W-logoWidth,13,true);
    const sec=p.secretaria?lines(p.secretaria,W-logoWidth,8,false):[];
    const addr=[p.endereco,p.cidade,p.uf,p.cep,p.telefone?"Tel. "+p.telefone:""].filter(Boolean).join(" · ");
    const contact=addr?lines(addr,W-logoWidth,7.5):[];
    print(name,M+logoWidth,y,13,true,NAVY);let hy=y+name.length*lh(13)+1;
    if(sec.length){print(sec,M+logoWidth,hy,8,false,MUTED);hy+=sec.length*lh(8)+1;}
    if(contact.length){print(contact,M+logoWidth,hy,7.5,false,MUTED);hy+=contact.length*lh(7.5)+1;}
    y=Math.max(hy+2,M+(logoWidth?24:0));
    pdf.setFillColor(NAVY);pdf.roundedRect(M,y,W,11,1.6,1.6,"F");
    print([continued?"GUIA MUNICIPAL · CONTINUAÇÃO":title],M+4,y+2,13,true,"#ffffff");y+=13;
    if(preview||qa||paid){
      const warning=preview?(qa?"HOMOLOGAÇÃO · SEM REGISTRO BANCÁRIO · NÃO PAGAR":"SEM REGISTRO BANCÁRIO · NÃO EFETUAR PAGAMENTO"):qa?"HOMOLOGAÇÃO · NÃO EFETUAR PAGAMENTO":"PAGAMENTO COMPENSADO · NÃO PAGAR NOVAMENTE";
      const col=paid?"#14633d":"#92400e";
      rect(M,y,W,8,paid?"#eaf7ee":"#fff4dd",paid?"#b2d8be":"#e3bd75");print([warning],M+3,y+1.7,8.5,true,col);y+=10;
    }
    if(continued){print(lines(g.numeroGuia,W,9,true),M,y,9,true);y+=6;}
  }
  function ensure(h:number){
    if(y+h>BOTTOM){pdf.addPage();header(true);}
    if(y+h>BOTTOM)throw Error("Conteúdo da guia excede o espaço de uma página. Confira os dados cadastrados.");
  }
  function section(name:string){
    ensure(13);print([name],M,y,9.5,true,NAVY);y+=6;
  }
  function row(cells:Cell[]){
    const data=cells.map(a=>({...a,ls:lines(a.value,a.w-6,a.size??9,a.bold??false)}));
    const h=Math.max(...data.map(a=>8+a.ls.length*lh(a.size??9)),13);
    ensure(h+2);
    let x=M;
    data.forEach(a=>{
      rect(x,y,a.w-1,h);
      print([a.label],x+2.5,y+1.1,7,true,MUTED);
      print(a.ls,x+2.5,y+5,a.size??9,a.bold??false);
      x+=a.w;
    });y+=h+1.5;
  }
  header();
  row([{label:"NÚMERO DA GUIA",value:g.numeroGuia,w:82,size:11,bold:true},
    {label:"EMISSÃO",value:date(g.dataDocumento),w:32},{label:"VENCIMENTO",value:date(g.vencimento),w:36,bold:true},
    {label:preview?"VALOR REFERENCIAL":"VALOR DA GUIA",value:money(total),w:40,size:11,bold:true}]);
  section("CONTRIBUINTE");
  row([{label:"NOME / RAZÃO SOCIAL",value:c.nome,w:120},{label:"CPF / CNPJ",value:c.cpfCnpj,w:70}]);
  row([{label:"ENDEREÇO VINCULADO AO PROCESSO",value:c.endereco,w:142},{label:p.cadastroTitulo?.toUpperCase()||"INSCRIÇÃO / CADASTRO",value:c.numeroCadastro,w:48}]);
  if(g.proprietario||g.profissionalResponsavel||g.analistaSolicitante||g.funcionarioEmissor||g.funcionarioResponsavel){
    row([{label:"PROPRIETÁRIO",value:g.proprietario||c.nome,w:95},{label:"PROFISSIONAL RESPONSÁVEL",value:g.profissionalResponsavel,w:95}]);
    if(g.analistaSolicitante||g.funcionarioEmissor||g.funcionarioResponsavel)
      row([{label:"ANALISTA RESPONSÁVEL",value:g.analistaSolicitante,w:95},{label:"RESPONSÁVEL PELA EMISSÃO",value:g.funcionarioEmissor||g.funcionarioResponsavel,w:95}]);
  }
  if(g.areaObra||g.usoObra||g.padraoConstrutivo)
    row([{label:"ÁREA DA OBRA",value:g.areaObra?Number(g.areaObra).toLocaleString("pt-BR")+" m²":"",w:42},{label:"USO",value:g.usoObra,w:73},{label:"PADRÃO CONSTRUTIVO",value:g.padraoConstrutivo,w:75}]);
  section("COMPOSIÇÃO DA GUIA");
  const widths=[13,59,19,23,18,17,19,22];
  const tableHeader=()=>{
    ensure(14);let x=M;
    pdf.setFillColor(PALE);pdf.rect(M,y,W,7,"F");
    ["ANO","DESCRIÇÃO","TABELA","PRINCIPAL","MULTA","JUROS","CORREÇÃO","TOTAL"].forEach((v,i)=>{
      print([v],x+2,y+1.15,6.6,true,NAVY);x+=widths[i];
    });y+=7;
  };
  tableHeader();
  for(const i of itens){
    const extra=[i.sb!==undefined&&i.sb!==""?"SB: "+i.sb:"",i.pc!==undefined&&i.pc!==""?"PC: "+i.pc:""].filter(Boolean).join(" · ");
    const values=[i.ano,[i.divida,extra].filter(Boolean).join(" · "),i.tabela,money(i.principal),money(i.multa),money(i.juros),money(i.correcao),money(i.total)];
    const wrapped=values.map((v,j)=>lines(v,widths[j]-4,7.7,j===7));
    const h=Math.max(9,4+Math.max(...wrapped.map(ls=>ls.length))*lh(7.7));
    if(y+h>BOTTOM){pdf.addPage();header(true);tableHeader();}
    ensure(h);
    let x=M;
    pdf.setDrawColor(LINE);pdf.setLineWidth(.18);pdf.line(M,y+h,M+W,y+h);
    wrapped.forEach((ls,j)=>{print(ls,j>=3?x+widths[j]-2:x+2,y+1.7,7.7,j===7,INK,j>=3?"right":"left");x+=widths[j];});y+=h;
  }
  y+=3;
  ensure(14);pdf.setFillColor(NAVY);pdf.roundedRect(M,y,W,11,1.6,1.6,"F");
  print([preview?"VALOR REFERENCIAL · NÃO PAGAR":paid?"VALOR COMPENSADO":"VALOR TOTAL"],M+3,y+2.2,10,true,"#ffffff");
  print([money(total)],M+W-3,y+1.5,14,true,"#ffffff","right");y+=13;
  if(Number(g.descontos)||Number(g.outrosAcrescimos)){
    row([{label:"VALOR DOCUMENTO",value:money(g.valorDocumento),w:64},{label:"DESCONTOS",value:money(g.descontos),w:63},{label:"ACRÉSCIMOS",value:money(g.outrosAcrescimos),w:63}]);
  }
  if(g.observacao){
    const ls=lines(g.observacao,W-6,8);
    const h=7+ls.length*lh(8);ensure(h+2);rect(M,y,W,h,PALE);print(["OBSERVAÇÕES"],M+3,y+1,7,true,MUTED);print(ls,M+3,y+4.6,8);y+=h+2;
  }
  const hasBar=!!marks.barcode&&!paid,hasPix=!!marks.pix&&!paid;
  if(!hasBar&&!hasPix){
    const message=preview?"Esta é uma prévia administrativa. O código de barras e o QR Pix serão exibidos somente quando fornecidos pela instituição arrecadadora.":paid?"Guia compensada. Não efetue outro pagamento.":"Dados bancários não disponíveis. Consulte a Prefeitura antes de efetuar qualquer pagamento.";
    const ls=lines(message,W-6,9);
    const h=8+ls.length*lh(9);ensure(h+2);
    rect(M,y,W,h,preview?"#fff4dd":PALE);print([preview?"AGUARDA EMISSÃO BANCÁRIA":paid?"CONTROLE DA ARRECADAÇÃO":"DADOS BANCÁRIOS"],M+3,y+1,8,true);print(ls,M+3,y+5,9);y+=h+2;
  }else{
    // Fixed modules, real bank data and generous quiet zones. Keep the entire
    // payment section together and repeat the guide identity on a new page.
    const h=hasBar&&hasPix?57:hasBar?44:57;
    ensure(h+3);section("PAGAMENTO BANCÁRIO");const width=hasPix&&hasBar?139:W;
    if(hasBar){
      const barcode=encodeBankBarcodeI25(marks.barcode)!;
      rect(M,y,width-1,h-9);
      print(["BOLETO · LINHA DIGITÁVEL"],M+3,y+1.5,8,true,NAVY);
      const line=lineFormat(marks.digitableLine), lineLines=lines(line,width-8,9,true);
      print(lineLines,M+3,y+6,9,true);
      const barW=Math.min(width-8,126),x=M+(width-1-barW)/2,barY=y+8+lineLines.length*lh(9),barH=14;
      pdf.setFillColor("#ffffff");pdf.rect(x,barY,barW,barH,"F");pdf.setFillColor("#000000");
      for(const b of barcode.bars)pdf.rect(x+b.x*barW/barcode.totalWidth,barY,b.width*barW/barcode.totalWidth,barH,"F");
      print([marks.barcode],M+(width-1)/2,barY+barH+1,7,false,MUTED,"center");
    }
    if(hasPix){
      const x=hasBar?M+width:M, w=hasBar?W-width:W;
      rect(x,y,w,h-9);
      const code=guideQrGeometry(marks.pix), side=35, qx=x+(w-side)/2,qy=y+7;
      print(["PIX · QR CODE"],x+w/2,y+1.5,8,true,NAVY,"center");
      pdf.setFillColor("#ffffff");pdf.rect(qx,qy,side,side,"F");pdf.setFillColor("#000000");
      const unit=side/code.size;
      code.runs.forEach(r=>pdf.rect(qx+r.x*unit,qy+r.y*unit,r.w*unit,unit,"F"));
      if(!hasBar)print(["Use o aplicativo da sua instituição financeira."],x+w/2,qy+side+1,7,false,MUTED,"center");
    }
    y+=h-7;
    if(g.bankName||g.bankReference||g.bankPaymentId)
      row([{label:"INSTITUIÇÃO ARRECADADORA",value:g.bankName,w:65},{label:"REFERÊNCIA BANCÁRIA",value:g.bankReference,w:70},{label:"IDENTIFICADOR DO PAGAMENTO",value:g.bankPaymentId,w:55,size:8}]);
    if(g.bankInstructions){
      const ls=lines(g.bankInstructions,W-6,8), hh=7+ls.length*lh(8);
      ensure(hh+2);rect(M,y,W,hh,PALE);print(["INSTRUÇÕES"],M+3,y+1,7,true,MUTED);print(ls,M+3,y+4.6,8);y+=hh+2;
    }
  }
  if(paid&&g.bankAuthenticatedAt)row([{label:"DATA DE CONFIRMAÇÃO BANCÁRIA",value:date(g.bankAuthenticatedAt),w:190}]);
  const pages=pdf.getNumberOfPages();
  for(let n=1;n<=pages;n++){
    pdf.setPage(n);pdf.setDrawColor(LINE);pdf.line(M,286,M+W,286);
    print(["SIGAPRO · Documento municipal"],M,287,7,false,MUTED);
    print([n+" / "+pages],M+W,287,7,false,MUTED,"right");
  }
  return pdf;
}

export async function renderGuideOriginalPdf(props:GuiaRecolhimentoOficialProps,options?:{autoPrint?:boolean}):Promise<Blob>{
  const pdf=await createGuidePdf(props);
  if(options?.autoPrint && props.guia.nonPayablePreview)pdf.autoPrint();
  return pdf.output("blob");
}
