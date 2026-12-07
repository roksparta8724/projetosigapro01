/** Convert inspection photos to a bounded PDF without uploading original images.
 * The server still authorizes, hashes and verifies the resulting PDF. */
export async function buildLicensePhotoReport(files:readonly File[],protocol:string,address:string):Promise<File>{
 if(files.length<1||files.length>6)throw Error("Selecione de 1 a 6 fotografias.");
 if(files.some(f=>!["image/jpeg","image/png"].includes(f.type)||f.size<1||f.size>12000000))throw Error("Use imagens JPEG ou PNG de até 12 MB.");
 const {jsPDF}=await import("jspdf");
 const doc=new jsPDF({unit:"mm",format:"a4",compress:true});
 for(let i=0;i<files.length;i++){
  const file=files[i];let bitmap:ImageBitmap;
  try{bitmap=await createImageBitmap(file);}catch{throw Error("Não foi possível abrir a fotografia "+(i+1)+".");}
  try{
   if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>60000000)throw Error("Resolução da fotografia excede o limite.");
   const scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=canvas.getContext("2d");if(!ctx)throw Error("Processamento de imagens indisponível.");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   if(i)doc.addPage();doc.setTextColor(23,54,80);doc.setFontSize(15);doc.text("RELATÓRIO FOTOGRÁFICO DE VISTORIA",16,20);doc.setTextColor(30,41,59);doc.setFontSize(10);doc.text("Protocolo: "+protocol,16,29);const lines=doc.splitTextToSize("Local: "+address,178) as string[];doc.text(lines,16,35);const top=Math.max(52,35+lines.length*5+8);const w=Math.min(178,(248-top)*canvas.width/canvas.height),h=w*canvas.height/canvas.width;doc.addImage(canvas.toDataURL("image/jpeg",0.68),"JPEG",(210-w)/2,top,w,h);doc.text("Fotografia "+(i+1)+" de "+files.length+" — imagem reduzida para registro",16,270);doc.text(doc.splitTextToSize(file.name.slice(0,120),178),16,276);
  }finally{bitmap.close();}
 }
 const blob=doc.output("blob");if(blob.size>3000000)throw Error("Relatório excede 3 MB. Selecione menos fotos.");return new File([blob],"relatorio-fotografico.pdf",{type:"application/pdf"});
}
