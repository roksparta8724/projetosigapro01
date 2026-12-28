import {formatPendingGuideReference} from "@/lib/paymentReferenceDisplay";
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
  const title="GUIA DE ARRECADAÇÃO MUNICIPAL — DAM";
  const displayGuide=g.displayNumber||formatPendingGuideReference(g.numeroGuia);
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
  function crest(x:number,top:number,maxWidth:number,maxHeight:number){
    if(!logo)return 0;
    try{
      const info=pdf.getImageProperties(logo),ratio=Math.min(maxWidth/info.width,maxHeight/info.height);
      if(Number.isFinite(ratio)&&ratio>0){
        pdf.addImage(logo,info.fileType,x,top,info.width*ratio,info.height*ratio);
        return maxWidth+3;
      }
    }catch{/* Invalid branding must not hide financial data. */}
    return 0;
  }
  function header(continued=false){
    y=M;
    const logoWidth=crest(M,y,22,18);
    const name=lines(p.nome,W-logoWidth,12,true);
    const sec=p.secretaria?lines(p.secretaria,W-logoWidth,7.5):[];
    const addr=[p.endereco,p.cidade,p.uf,p.cep,p.telefone?"Tel. "+p.telefone:""].filter(Boolean).join(" · ");
    const contact=addr?lines(addr,W-logoWidth,7):[];
    print(name,M+logoWidth,y,12,true,NAVY);let hy=y+name.length*lh(12)+.5;
    if(sec.length){print(sec,M+logoWidth,hy,7.5,false,MUTED);hy+=sec.length*lh(7.5)+.5;}
    if(contact.length){print(contact,M+logoWidth,hy,7,false,MUTED);hy+=contact.length*lh(7)+.5;}
    y=Math.max(hy+1,M+(logoWidth?19:0));
    pdf.setFillColor(NAVY);pdf.roundedRect(M,y,W,9,1.2,1.2,"F");
    print([continued?"DAM · CONTINUAÇÃO":title],M+3,y+1.6,11,true,"#ffffff");
    print(["VIA DO CONTRIBUINTE"],M+W-3,y+2.3,7.5,true,"#ffffff","right");y+=10.5;
    if(preview||qa||paid){
      const warning=preview?(qa?"HOMOLOGAÇÃO · PRÉVIA NÃO PAGÁVEL":"PRÉVIA NÃO PAGÁVEL · SEM REGISTRO BANCÁRIO"):qa?"HOMOLOGAÇÃO · NÃO EFETUAR PAGAMENTO":"PAGAMENTO COMPENSADO · NÃO PAGAR NOVAMENTE";
      const col=paid?"#14633d":"#92400e";
      rect(M,y,W,6.5,paid?"#eaf7ee":"#fff4dd",paid?"#b2d8be":"#e3bd75");print([warning],M+3,y+1.2,8,true,col);y+=7.8;
    }
    if(continued){print(lines(g.numeroGuia,W,9,true),M,y,9,true);y+=5;}
  }
  function ensure(h:number){
    if(y+h>BOTTOM){pdf.addPage();header(true);}
    if(y+h>BOTTOM)throw Error("Conteúdo da guia excede o espaço de uma página. Confira os dados cadastrados.");
  }
  function section(name:string){
    ensure(12);print([name],M,y,8.6,true,NAVY);y+=4.6;
  }
  const measureRow=(cells:Cell[])=>Math.max(...cells.map(a=>6.1+lines(a.value,a.w-6,a.size??9,a.bold??false).length*lh(a.size??9)),10.5);
  function row(cells:Cell[]){
    const data=cells.map(a=>({...a,ls:lines(a.value,a.w-6,a.size??9,a.bold??false)}));
    const h=measureRow(cells);
    ensure(h+2);
    let x=M;
    data.forEach(a=>{
      rect(x,y,a.w-1,h);
      print([a.label],x+2.5,y+.75,6.6,true,MUTED);
      print(a.ls,x+2.5,y+4,a.size??9,a.bold??false);
      x+=a.w;
    });y+=h+1;
  }
  header();
  row([{label:"NÚMERO DA GUIA",value:displayGuide,w:82,size:11,bold:true},
    {label:"EMISSÃO",value:date(g.dataDocumento),w:32},{label:"VENCIMENTO",value:date(g.vencimento),w:36,bold:true},
    {label:preview?"VALOR REFERENCIAL":"VALOR DA GUIA",value:money(total),w:40,size:11,bold:true}]);
  if(g.processReference)row([{label:g.preProtocolReference?"PRÉ-PROTOCOLO · REFERÊNCIA TEMPORÁRIA":"PROCESSO MUNICIPAL",value:g.processReference,w:190,bold:true}]);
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
    pdf.setFillColor(PALE);pdf.rect(M,y,W,5.5,"F");
    ["ANO","DESCRIÇÃO","TABELA","PRINCIPAL","MULTA","JUROS","CORREÇÃO","TOTAL"].forEach((v,i)=>{
      print([v],x+2,y+.65,6.6,true,NAVY);x+=widths[i];
    });y+=5.5;
  };
  tableHeader();
  for(const i of itens){
    const extra=[i.sb!==undefined&&i.sb!==""?"SB: "+i.sb:"",i.pc!==undefined&&i.pc!==""?"PC: "+i.pc:""].filter(Boolean).join(" · ");
    const values=[i.ano,[i.divida,extra].filter(Boolean).join(" · "),i.tabela,money(i.principal),money(i.multa),money(i.juros),money(i.correcao),money(i.total)];
    const wrapped=values.map((v,j)=>lines(v,widths[j]-4,7.7,j===7));
    const h=Math.max(7,2.5+Math.max(...wrapped.map(ls=>ls.length))*lh(7.7));
    if(y+h>BOTTOM){pdf.addPage();header(true);tableHeader();}
    ensure(h);
    let x=M;
    pdf.setDrawColor(LINE);pdf.setLineWidth(.18);pdf.line(M,y+h,M+W,y+h);
    wrapped.forEach((ls,j)=>{print(ls,j>=3?x+widths[j]-2:x+2,y+1,7.7,j===7,INK,j>=3?"right":"left");x+=widths[j];});y+=h;
  }
  y+=1.5;
  ensure(11);pdf.setFillColor(NAVY);pdf.roundedRect(M,y,W,9,1.2,1.2,"F");
  print([preview?"VALOR REFERENCIAL · NÃO PAGAR":paid?"VALOR COMPENSADO":"VALOR TOTAL"],M+3,y+1.4,9,true,"#ffffff");
  print([money(total)],M+W-3,y+.8,13,true,"#ffffff","right");y+=10.5;
  if(Number(g.descontos)||Number(g.outrosAcrescimos)){
    row([{label:"VALOR DOCUMENTO",value:money(g.valorDocumento),w:64},{label:"DESCONTOS",value:money(g.descontos),w:63},{label:"ACRÉSCIMOS",value:money(g.outrosAcrescimos),w:63}]);
  }
  if(g.observacao){
    const ls=lines(g.observacao,W-6,8);
    const h=7+ls.length*lh(8);ensure(h+2);rect(M,y,W,h,PALE);print(["OBSERVAÇÕES"],M+3,y+1,7,true,MUTED);print(ls,M+3,y+4.6,8);y+=h+2;
  }
  const hasBar=!!marks.barcode&&!paid,hasPix=!!marks.pix&&!paid;
  // The detachable bank slip has its own complete identity, even when the
  // collection has not been issued. Never manufacture placeholder bar/QR marks.
  const bankLabel=preview?"Emissão bancária pendente":paid?"Pagamento compensado":
    clean(g.bankName||g.bankMunicipalName)||"Instituição arrecadadora";
  const receiptName=lines(p.nome, W-21,10,true);
  // The detailed item ledger remains on the taxpayer copy. The detachable
  // slip intentionally keeps the first revenue description and item count.
  const firstRevenue=clean(itens[0]?.divida)||clean(g.referencia)||"Arrecadação municipal";
  const distinctRevenue=itens.length>1?firstRevenue+" · "+itens.length+" itens discriminados na via do contribuinte":firstRevenue;
  const slipRows:Cell[][]=[
    [{label:"NÚMERO DA GUIA",value:displayGuide,w:91,size:9,bold:true},{label:"VENCIMENTO",value:date(g.vencimento),w:49,size:9,bold:true},{label:preview?"VALOR REFERENCIAL":"VALOR DA GUIA",value:money(total),w:50,size:10,bold:true}],
    [{label:"CONTRIBUINTE",value:c.nome,w:118,size:8},{label:"CPF / CNPJ",value:c.cpfCnpj,w:72,size:8}],
    [{label:"NATUREZA DA ARRECADAÇÃO",value:distinctRevenue,w:190,size:8}],
  ];
  const bankInfo=lines([bankLabel,displayGuide!==g.numeroGuia?"Ref. original: "+g.numeroGuia:"",g.bankCode&&!preview?"Banco "+g.bankCode:"",g.bankReference&&!preview?"Referência: "+g.bankReference:"",g.bankPaymentId&&!preview?"Pagamento: "+g.bankPaymentId:""].filter(Boolean).join(" · "),W-6,7.5);
  const instructions=g.bankInstructions&&!preview?lines(g.bankInstructions,W-6,7):[];
  const receiptHead=Math.max(14,receiptName.length*lh(10)+8);
  const bankHeight=4+bankInfo.length*lh(7.5);
  const paymentHeight=hasBar||hasPix?43:19;
  const receiptHeight=6+receiptHead+7+slipRows.reduce((h,r)=>h+measureRow(r)+1,0)+bankHeight+paymentHeight+5+(paid&&g.bankAuthenticatedAt?4:0)+(instructions.length?instructions.length*lh(7)+3:0);
  ensure(receiptHeight);
  pdf.setDrawColor(MUTED);pdf.setLineWidth(.22);pdf.setLineDashPattern([1.5,1.5],0);
  pdf.line(M,y+2,M+W,y+2);pdf.setLineDashPattern([],0);
  pdf.setFillColor("#ffffff");pdf.rect(M+W/2-13,y,26,4,"F");
  print(["CORTE AQUI"],M+W/2,y+.4,6.8,true,MUTED,"center");y+=6;
  const slipLogo=crest(M,y,17,12);
  print(receiptName,M+slipLogo,y,10,true,NAVY);
  print([hasPix&&!hasBar?"VIA DE PAGAMENTO PIX":"VIA DE ARRECADAÇÃO / FICHA DE COMPENSAÇÃO"],M+slipLogo,y+receiptName.length*lh(10)+.8,8.4,true,NAVY);
  y+=receiptHead;
  pdf.setFillColor(PALE);pdf.rect(M,y,W,6,"F");
  print([preview?"PRÉVIA NÃO PAGÁVEL · AGUARDA REGISTRO":qa?"HOMOLOGAÇÃO · NÃO PAGAR":paid?"COMPENSADA · NÃO PAGAR NOVAMENTE":"DOCUMENTO DE ARRECADAÇÃO MUNICIPAL"],M+2,y+.9,7.6,true,preview||qa?"#92400e":NAVY);y+=7;
  slipRows.forEach(row);
  print(bankInfo,M,y,7.5,true,MUTED);y+=bankHeight;
  if(hasBar||hasPix){
    const width=hasPix&&hasBar?139:W;
    if(hasBar){
      const barcode=encodeBankBarcodeI25(marks.barcode)!;
      rect(M,y,width-1,41);
      print([marks.digitableLine.length===47?"BOLETO BANCÁRIO · BANCO "+marks.barcode.slice(0,3)+" · LINHA DIGITÁVEL":"ARRECADAÇÃO · LINHA DIGITÁVEL"],M+3,y+1.1,7.6,true,NAVY);
      const lineLines=lines(lineFormat(marks.digitableLine),width-8,8.7,true);
      print(lineLines,M+3,y+5,8.7,true);
      const barW=Math.min(width-8,126),x=M+(width-1-barW)/2,barY=y+7+lineLines.length*lh(8.7),barH=14;
      pdf.setFillColor("#ffffff");pdf.rect(x,barY,barW,barH,"F");pdf.setFillColor("#000000");
      for(const b of barcode.bars)pdf.rect(x+b.x*barW/barcode.totalWidth,barY,b.width*barW/barcode.totalWidth,barH,"F");
      print([marks.barcode],M+(width-1)/2,barY+barH+1,7,false,MUTED,"center");
    }
    if(hasPix){
      const x=hasBar?M+width:M,w=hasBar?W-width:W;
      rect(x,y,w,41);
      const code=guideQrGeometry(marks.pix),side=33,qx=hasBar?x+(w-side)/2:x+w-side-5,qy=y+6;
      print(["PIX · QR CODE"],qx+side/2,y+.9,7.6,true,NAVY,"center");
      if(!hasBar){
        print(["PAGAMENTO VIA PIX"],x+5,y+4,11,true,NAVY);
        print(["Escaneie o código com o aplicativo do seu banco."],x+5,y+12,8.5,false,INK);
        print(["Confira o beneficiário e o valor antes de confirmar."],x+5,y+18,8.5,false,INK);
        print([money(total)],x+5,y+26,15,true,NAVY);
      }
      pdf.setFillColor("#ffffff");pdf.rect(qx,qy,side,side,"F");pdf.setFillColor("#000000");
      const unit=side/code.size;
      code.runs.forEach(r=>pdf.rect(qx+r.x*unit,qy+r.y*unit,r.w*unit,unit,"F"));
    }
    y+=43;
  }else{
    const labels=paid?["BOLETO","PIX"]:["CÓDIGO DE BARRAS / LINHA DIGITÁVEL","PIX / QR CODE"];
    const msg=paid?"Guia compensada — não pagar.":preview?"Aguarda emissão pela instituição arrecadadora.":"Não disponibilizado pela instituição arrecadadora.";
    for(let n=0;n<2;n++){
      const x=M+n*95;rect(x,y,94,17,preview?"#fff9ec":PALE);
      print([labels[n]],x+2.5,y+1,7.5,true,NAVY);
      print(lines(msg,89,7.8),x+2.5,y+5,7.8,false,MUTED);
    }y+=19;
  }
  if(instructions.length){print(instructions,M,y,7,false,MUTED);y+=instructions.length*lh(7)+2;}
  if(paid&&g.bankAuthenticatedAt){print(["Confirmação bancária: "+date(g.bankAuthenticatedAt)],M,y,7,true,MUTED);y+=4;}
  print([preview?"Sem valor para pagamento ou compensação.":paid?"Registro de arrecadação — não efetuar pagamento.":"Autenticação mecânica / registro bancário"],M,y,7,false,MUTED);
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
