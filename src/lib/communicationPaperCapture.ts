import html2canvas from "html2canvas";

// A4 at 96 CSS pixels per inch. Capture the actual read-only institutional paper,
// not a second PDF template. Keep individual text lines and signature cards intact.
export function paperPageBreaks(height:number,pageHeight:number,protectedRanges:[number,number][]){
 const result:number[]=[0];let start=0;
 while(start<height){
  let end=Math.min(height,start+pageHeight);
  if(end<height){
   for(;;){const overlaps=protectedRanges.filter(([a,b])=>a<end&&b>end&&a>start+1);if(!overlaps.length)break;const next=Math.floor(Math.min(...overlaps.map(([a])=>a)));if(next<=start||next>=end)break;end=next;}
  }
  if(end<=start)throw Error("Não foi possível paginar a folha institucional.");
  result.push(end);start=end;
 }
 return result;
}
const frame=()=>new Promise<void>(resolve=>{let finished=false;const complete=()=>{if(finished)return;finished=true;clearTimeout(timer);resolve();};const timer=setTimeout(complete,100);requestAnimationFrame(complete);});
function bounded<T>(work:Promise<T>,message:string,ms=20000):Promise<T>{return new Promise<T>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(message)),ms);work.then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});});}

// Export must use the persisted municipal asset, not a temporary signed URL
// or an external fallback that can be displayed but cannot be read by canvas.
export function officialCommunicationLogoPath(municipalityId:string,objectKey:unknown){
 if(typeof objectKey!=="string")return "";
 const id=municipalityId.toLowerCase();
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))return "";
 const key=objectKey.trim().replace(/^\/+/, "");
 if(!key.toLowerCase().startsWith("municipalities/"+id+"/branding/")||key.includes("..")||!/^municipalities\/[0-9a-f-]{36}\/branding\/[a-zA-Z0-9/_ .()-]+\.(png|webp|jpe?g)$/i.test(key))return "";
 return "/api/municipality-logo-open?objectKey="+encodeURIComponent(key);
}
export async function loadCommunicationPaperLogo(municipalityId:string){
 const {getMunicipalityBrandingSafe}=await import("@/integrations/backend/platform");
 const branding=await bounded(getMunicipalityBrandingSafe(municipalityId),"Não foi possível consultar a identidade institucional.");
 if(!branding)return "";
 if(String(branding.municipality_id)!==municipalityId)throw Error("Identidade municipal divergente.");
 const key=branding.header_logo_object_key||branding.logo_object_key;
 if(!key)return "";
 const path=officialCommunicationLogoPath(municipalityId,key);
 if(!path)throw Error("Referência do brasão institucional inválida.");
 let lastError:unknown;
 for(let attempt=0;attempt<2;attempt++){
  try{
   const response=await fetch(path,{credentials:"same-origin",cache:"no-cache",signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw Error("HTTP "+response.status);
   const blob=await response.blob();
   if(!blob.size||blob.size>10*1024*1024||!/^image\/(png|jpeg|jpg|webp)$/i.test(blob.type))throw Error("Imagem institucional inválida.");
   const data=await bounded(new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error("Leitura do brasão indisponível."));reader.readAsDataURL(blob);}),"Tempo limite para leitura do brasão.");
   const image=new Image();image.src=data;await bounded(image.decode(),"Não foi possível decodificar o brasão oficial.");
   if(!image.naturalWidth)throw Error("Imagem institucional vazia.");
   return data;
  }catch(error){lastError=error;if(attempt===0)await new Promise<void>(resolve=>setTimeout(resolve,350));}
 }
 throw Error("Não foi possível carregar o brasão oficial cadastrado no SIGAPRO. "+(lastError instanceof Error?lastError.message:""));
}

// Prefer the already decoded institutional image; avoid an unnecessary network request.
async function imageData(img:HTMLImageElement){
 const embedded=img.currentSrc||img.src;
 if(/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(embedded)){await bounded(img.decode(),"Tempo limite para decodificar o brasão institucional.");return embedded;}
 if(!img.complete)await bounded(img.decode(),"Tempo limite para carregar o brasão institucional.");
 if(!img.naturalWidth)throw Error("Brasão institucional indisponível para exportação.");
 const canvas=document.createElement("canvas");canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
 try{const ctx=canvas.getContext("2d");if(ctx){ctx.drawImage(img,0,0);return canvas.toDataURL("image/png");}}catch{/* A cross-origin image requires an authorized CORS read. */}finally{canvas.width=0;canvas.height=0;}
 const source=new URL(img.currentSrc||img.src,window.location.href);
 if(source.pathname==="/api/municipality-logo-open"){
  source.host=window.location.host;
  source.protocol=window.location.protocol;
 }
 let response:Response;
 try{response=await fetch(source.href,{credentials:"same-origin",signal:AbortSignal.timeout(20000)});}catch{throw Error("Não foi possível incorporar o brasão institucional. A imagem não está disponível para exportação nesta conexão.");}
 if(!response.ok)throw Error("Não foi possível carregar o brasão institucional para o PDF.");
 const blob=await response.blob();
 if(!blob.size||!blob.type.startsWith("image/"))throw Error("O brasão retornou um arquivo inválido.");
 return new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error("Não foi possível incorporar o brasão institucional."));reader.readAsDataURL(blob);});
}
export type CapturedCommunicationPages=Uint8Array[]&{signaturePageIndexes:number[]};
export async function captureCommunicationPaper(documentId:string):Promise<CapturedCommunicationPages>{
 let stage:HTMLElement|null=null;
 for(let i=0;i<120;i++){stage=document.querySelector<HTMLElement>('[data-pdf-sheet="'+CSS.escape(documentId)+'"]');if(stage?.querySelector(".mc-paper"))break;await frame();}
 const paper=stage?.querySelector<HTMLElement>(".mc-paper");
 if(!paper)throw Error("Folha institucional não disponível para exportação.");
 if(document.fonts)await bounded(document.fonts.ready,"As fontes do documento não ficaram disponíveis.");await frame();await frame();
 const images=Array.from(paper.querySelectorAll("img"));const sources=await Promise.all(images.map(imageData));
 const bounds=paper.getBoundingClientRect(),height=Math.ceil(bounds.height),width=Math.ceil(bounds.width);
 if(!width||!height||height>15000)throw Error("A folha ultrapassa o limite de renderização segura.");
 const ranges:[number,number][]=[];
 for(const el of paper.querySelectorAll(".mc-paper-header,.mc-paper-meta,.mc-paper-closing,.mc-signature-unified,.mc-paper-footer")){
  const r=el.getBoundingClientRect();if(r.height<1010)ranges.push([r.top-bounds.top-3,r.bottom-bounds.top+3]);
 }
 const prose=paper.querySelector(".mc-paper-prose");
 if(prose){const walker=document.createTreeWalker(prose,NodeFilter.SHOW_TEXT);let node:Node|null;while((node=walker.nextNode())){const range=document.createRange();range.selectNodeContents(node);for(const r of range.getClientRects())ranges.push([r.top-bounds.top-2,r.bottom-bounds.top+2]);}}
 const pageHeight=Math.floor(width*841.89/595.28)-72;
 // Keep the centered name and closing with the first signature when the
 // combined block fits on a physical sheet. Further signatures remain intact.
 const closing=paper.querySelector(".mc-paper-closing"),firstSignature=paper.querySelector(".mc-signature-unified");
 if(closing&&firstSignature){const start=closing.getBoundingClientRect().top-bounds.top-3,end=firstSignature.getBoundingClientRect().bottom-bounds.top+3;if(end-start<pageHeight-4)ranges.push([start,end]);}
 const breaks=paperPageBreaks(height,pageHeight,ranges);
 const signatureRanges=Array.from(paper.querySelectorAll(".mc-signature-unified")).map(el=>{const r=el.getBoundingClientRect();return [r.top-bounds.top,r.bottom-bounds.top];});
 const signaturePageIndexes=breaks.slice(0,-1).flatMap((top,index)=>signatureRanges.some(([a,b])=>a>=top-1&&b<=breaks[index+1]+1)?[index]:[]);
 const canvas=await html2canvas(paper,{scale:2.5,backgroundColor:"#ffffff",useCORS:true,allowTaint:false,logging:false,windowWidth:1280,windowHeight:Math.max(1200,height+100),scrollX:0,scrollY:0,onclone:async cloned=>{const target=cloned.querySelector<HTMLElement>('[data-pdf-sheet="'+CSS.escape(documentId)+'"]');if(!target)return;target.style.setProperty("left","0","important");target.style.setProperty("top","0","important");target.style.setProperty("z-index","0","important");await Promise.all(Array.from(target.querySelectorAll("img")).map(async(img,index)=>{img.src=sources[index];img.removeAttribute("srcset");await img.decode();}));}});
 const ratio=canvas.height/height;const output:Uint8Array[]=[];
 for(let i=1;i<breaks.length;i++){
  const top=Math.round(breaks[i-1]*ratio),bottom=Math.round(breaks[i]*ratio);
  const slice=document.createElement("canvas");slice.width=canvas.width;slice.height=bottom-top;
  const ctx=slice.getContext("2d");if(!ctx)throw Error("Renderização da folha indisponível.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,slice.width,slice.height);ctx.drawImage(canvas,0,top,canvas.width,slice.height,0,0,slice.width,slice.height);
  const blob=await new Promise<Blob|null>(resolve=>slice.toBlob(resolve,"image/png"));if(!blob)throw Error("Não foi possível codificar a folha institucional.");
  output.push(new Uint8Array(await blob.arrayBuffer()));slice.width=0;slice.height=0;
 }
 canvas.width=0;canvas.height=0;return Object.assign(output,{signaturePageIndexes});
}
