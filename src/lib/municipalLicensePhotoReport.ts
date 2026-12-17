/** Photos remain in their original aspect ratio. The PDF is only a visual
 * annex; the server separately authorizes, hashes and archives its bytes. */
export async function buildLicensePhotoReport(files:readonly File[],protocol:string,address:string):Promise<File>{
 if(files.length<1||files.length>6)throw Error("Selecione de 1 a 6 fotografias.");
 if(files.some(f=>!["image/jpeg","image/png"].includes(f.type)||f.size<1||f.size>12000000))
  throw Error("Use imagens JPEG ou PNG de até 12 MB.");
 const {jsPDF}=await import("jspdf");
 const doc=new jsPDF({unit:"mm",format:"a4",compress:true});
 const navy:[number,number,number]=[19,48,71],teal:[number,number,number]=[7,100,91];
 const clean=(v:string)=>Array.from(String(v||""),ch=>{const n=ch.charCodeAt(0);return n<32||n===127?" ":ch;}).join("").replace(/\s+/g," ").trim();
 const protocolSafe=clean(protocol),addressSafe=clean(address);
 for(let i=0;i<files.length;i++){
  const file=files[i];let bitmap:ImageBitmap;
  try{bitmap=await createImageBitmap(file);}
  catch{throw Error("Não foi possível abrir a fotografia "+(i+1)+".");}
  try{
   if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>60000000)
    throw Error("Resolução da fotografia excede o limite.");
   const factor=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));
   const canvas=document.createElement("canvas");
   canvas.width=Math.max(1,Math.round(bitmap.width*factor));
   canvas.height=Math.max(1,Math.round(bitmap.height*factor));
   const ctx=canvas.getContext("2d");
   if(!ctx)throw Error("Processamento de imagens indisponível.");
   ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   if(i)doc.addPage();
   doc.setFillColor(...navy);doc.rect(0,0,210,38,"F");
   doc.setFillColor(...teal);doc.rect(0,37,210,1.3,"F");
   doc.setFont("helvetica","bold");doc.setTextColor(255,255,255);
   doc.setFontSize(9.3);doc.text("SIGAPRO  /  FISCALIZAÇÃO E VISTORIA",17,13);
   doc.setFontSize(17);doc.text("Relatório Fotográfico",17,27);
   doc.setFillColor(241,246,250);doc.roundedRect(16,45,178,20,3,3,"F");
   doc.setTextColor(...navy);doc.setFontSize(9.6);
   doc.text("PROTOCOLO  "+protocolSafe,20,51.5);
   doc.setFont("helvetica","normal");doc.setFontSize(9);
   const location=doc.splitTextToSize("Local: "+addressSafe,170) as string[];
   if(location.length>2)throw Error("RELATORIO_LOCAL_EXTENSO");
   doc.text(location,20,58,{lineHeightFactor:1.15});
   // Fit the photograph into a fixed frame, never stretching or cropping it.
   const frame={x:16,y:71,w:178,h:176};
   doc.setDrawColor(191,207,218);doc.setLineWidth(.2);
   doc.roundedRect(frame.x,frame.y,frame.w,frame.h,2.6,2.6,"S");
   const maxW=172,maxH=170;
   const imageFactor=Math.min(maxW/canvas.width,maxH/canvas.height);
   const w=canvas.width*imageFactor,h=canvas.height*imageFactor;
   doc.addImage(canvas.toDataURL("image/jpeg",0.78),"JPEG",105-w/2,frame.y+frame.h/2-h/2,w,h);
   doc.setFont("helvetica","bold");doc.setTextColor(...navy);doc.setFontSize(10.2);
   doc.text("FOTOGRAFIA "+String(i+1).padStart(2,"0")+" / "+String(files.length).padStart(2,"0"),17,259);
   doc.setFont("helvetica","normal");doc.setFontSize(8.8);doc.setTextColor(71,85,105);
   const filenames=doc.splitTextToSize("Arquivo de origem: "+clean(file.name.slice(0,120)),176) as string[];
   doc.text(filenames.slice(0,2),17,267,{lineHeightFactor:1.16});
   doc.setDrawColor(191,207,218);doc.line(17,280,193,280);
   doc.setFont("helvetica","bold");doc.setFontSize(8);
   doc.text("SIGAPRO Municipal  /  Anexo visual não assinado",17,287);
   doc.setFont("helvetica","normal");
   doc.text("Página "+(i+1)+" de "+files.length,193,287,{align:"right"});
  }finally{bitmap.close();}
 }
 const blob=doc.output("blob");
 if(blob.size>3000000)throw Error("Relatório excede 3 MB. Selecione menos fotos.");
 return new File([blob],"relatorio-fotografico.pdf",{type:"application/pdf"});
}
