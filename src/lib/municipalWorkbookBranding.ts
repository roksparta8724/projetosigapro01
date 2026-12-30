import { decodeWorkbookPng, type WorkbookLogo } from "@/lib/institutionalWorkbook";

/** Capture only the institutional header for the current municipality.
 * No platform logo, unofficial image, or cached logo from another tenant. */
export function readWorkbookInstitution(scopeId?: string | null) {
  const header = document.querySelector<HTMLElement>(".sig-app-frame[data-report-municipality]");
  if (!header || (scopeId && header.dataset.reportScope !== scopeId)) return null;
  const municipality = header.dataset.reportMunicipality || "";
  const element = header.querySelector<HTMLImageElement>('[data-logo-context="municipality"][data-logo-variant="header"] img');
  const source = element?.currentSrc || element?.src || "";
  return { municipality, source, element, department: header.dataset.reportDepartment || "",
    configuredLogo: header.dataset.reportLogoPrimary || "", fallbackLogo: header.dataset.reportLogoFallback || "" };
}

function imageToPng(img: HTMLImageElement): WorkbookLogo | undefined {
  if (!img.complete || !img.naturalWidth || !img.naturalHeight) return undefined;
  try {
    const max=512, scale=Math.min(1,max/img.naturalWidth,max/img.naturalHeight);
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext("2d");
    if(!ctx)return undefined;
    ctx.fillStyle="#ffffff"; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return decodeWorkbookPng(canvas.toDataURL("image/png"));
  } catch { return undefined; }
}

async function fetchLogo(source: string): Promise<WorkbookLogo | undefined> {
  if (!source) return undefined;
  let temporary="";
  try {
    const url=new URL(source,window.location.href);
    // Never misidentify the platform's own public logos as municipal artwork.
    if(/\/(?:sigapro-logo(?:-official)?|sigapro-topbar-logo)\.png$/i.test(url.pathname))return undefined;
    // Same municipal-logo endpoint as the institutional document capture.
    if(url.pathname==="/api/municipality-logo-open"){
      url.host=window.location.host; url.protocol=window.location.protocol;
    }
    if(!["https:","http:","data:","blob:"].includes(url.protocol))return undefined;
    const response=await fetch(url.href,{
      credentials:url.origin===window.location.origin?"same-origin":"omit",
      signal:AbortSignal.timeout(5000), cache:"no-store",
    });
    if(!response.ok)return undefined;
    const blob=await response.blob();
    if(!blob.type.startsWith("image/")||!blob.size||blob.size>5*1024*1024)return undefined;
    temporary=URL.createObjectURL(blob);
    const img=new Image(); img.src=temporary;
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      await Promise.race([img.decode(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error("Tempo limite do brasão")),3000);})]);
      return imageToPng(img);
    }finally{if(timer)clearTimeout(timer);}
  }catch{return undefined;}finally{if(temporary)URL.revokeObjectURL(temporary);}
}

export async function prepareMunicipalWorkbookLogo(
  scopeId?: string | null,
  ...configuredSources: Array<string | null | undefined>
): Promise<WorkbookLogo | undefined> {
  const institution=readWorkbookInstitution(scopeId);
  // The already-rendered current logo needs no additional network.
  if(institution?.element){
    const bitmap=imageToPng(institution.element);
    if(bitmap)return bitmap;
  }
  // Snapshot candidates before awaiting; do not re-read DOM after a scope switch.
  const candidates=[...new Set([institution?.source,institution?.configuredLogo,institution?.fallbackLogo,...configuredSources].filter((s):s is string=>!!s))];
  const results=await Promise.all(candidates.map(fetchLogo));
  return results.find(Boolean);
}
