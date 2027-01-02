import { createHash } from "node:crypto";
import { MUNICIPAL_GAZETTE_URL, getOfficialImportSources, type GazetteObservation } from "../src/lib/officialLegalImport.js";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP} from "../src/lib/urbanOfficialLegalSources.js";
export const LEGAL_SOURCE_MAX_BYTES=100*1024*1024;
/** No arbitrary URLs, credentials, queries, ports, or redirect targets. */
export function isOfficialCamaraPdfUrl(url:URL):boolean{
 return url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&
  /^(?:www\.)?camaracampolimpo\.sp\.gov\.br$/.test(url.hostname)&&
  /^\/(?:public\/)?legislacao\/download-lei\/\d+\/?$|^\/public\/admin\/globalarq\/legislacao\/arquivo\/[a-zA-Z0-9_-]+\.pdf$/i.test(url.pathname);
}
export async function readLimitedBody(response:Response,max:number):Promise<Buffer>{
 const advertised=Number(response.headers.get("content-length")||"0");
 if(advertised>max){await response.body?.cancel().catch(()=>undefined);throw Error("O arquivo excede o limite de tamanho.");}
 if(!response.body)throw Error("A fonte oficial não entregou conteúdo.");
 const reader=response.body.getReader();let total=0;const chunks:Buffer[]=[];
 try{
  while(true){const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>max)throw Error("O arquivo excede o limite de tamanho.");
   chunks.push(Buffer.from(value));
  }
 }finally{await reader.cancel().catch(()=>undefined);reader.releaseLock();}
 return Buffer.concat(chunks,total);
}
export async function downloadOfficialPdf(sourceUrl:string,fetcher:typeof fetch=fetch,expectedSha256?:string){
 let url=new URL(sourceUrl);const signal=AbortSignal.timeout(25000);
 const portal=getOfficialImportSources(CLP).some(s=>s.pdfUrl===sourceUrl&&s.pdfUrl.startsWith("https://ecrie.com.br/sistema/conteudos/arquivo/"));
 const seen=new Set<string>();
 for(let attempt=0;attempt<4;attempt++){
  if((!isOfficialCamaraPdfUrl(url)&&!(portal&&url.href===sourceUrl))||seen.has(url.href))throw Error("Endereço ou redirecionamento oficial não autorizado.");
  seen.add(url.href);
  const res=await fetcher(url.href,{redirect:"manual",signal,headers:{Accept:"application/pdf,text/html;q=0.8"},cache:"no-store"});
  if([301,302,303,307,308].includes(res.status)){
   const location=res.headers.get("location");await res.body?.cancel().catch(()=>undefined);
   if(!location)throw Error("Redirecionamento sem destino.");
   const next=new URL(location,url);
   if(portal&&next.href!==sourceUrl)throw Error("O anexo não está no endereço oficial publicado.");
   // Never follow an alternate document-number endpoint.
   if(/download-lei/.test(next.pathname)&&next.pathname.replace(/^\/public/,"").replace(/\/$/,"")!==new URL(sourceUrl).pathname.replace(/^\/public/,"").replace(/\/$/,""))throw Error("A fonte tentou substituir a identificação da norma.");
   url=next;continue;
  }
  if(!res.ok){await res.body?.cancel().catch(()=>undefined);throw Error("A Câmara não disponibilizou o PDF nesta consulta (HTTP "+res.status+").");}
  const contentType=res.headers.get("content-type")||"";
  if(/text\/html/i.test(contentType)){
   if(portal){await res.body?.cancel().catch(()=>undefined);throw Error("O anexo oficial não retornou o PDF.");}
   const html=(await readLimitedBody(res,256*1024)).toString("utf8");
   // The Câmara download wrapper supplies a single link to its official PDF.
   const links=[...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].flatMap(m=>{
    try{const u=new URL(m[1],url);return isOfficialCamaraPdfUrl(u)&&/\/arquivo\/[a-z0-9_-]+\.pdf$/i.test(u.pathname)?[u.href]:[];}catch{return [];}
   });
   const unique=[...new Set(links)];if(unique.length!==1)throw Error("A fonte não identificou um PDF único. Utilize o envio manual.");
   url=new URL(unique[0]);continue;
  }
  if(!/^(application\/pdf|application\/octet-stream)(?:\s*;|$)/i.test(contentType)){await res.body?.cancel().catch(()=>undefined);throw Error("A fonte não retornou um PDF.");}
  const bytes=await readLimitedBody(res,LEGAL_SOURCE_MAX_BYTES);
  if(bytes.subarray(0,5).toString("ascii")!=="%PDF-"||!/%%EOF\s*$/.test(bytes.subarray(-4096).toString("latin1")))throw Error("O PDF recebido está incompleto ou inválido.");
  const sha256=createHash("sha256").update(bytes).digest("hex");
  if(expectedSha256&&sha256!==expectedSha256)throw Error("O PDF difere da versão documental já conferida. Revise a fonte e registre manualmente a nova versão.");
  return {bytes,sha256};
 }
 throw Error("A fonte oficial excedeu o limite de redirecionamentos.");
}
const MONTHS=["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const namedEntities:Record<string,string>={nbsp:" ",ordm:"º",deg:"°",atilde:"ã",ccedil:"ç",ocirc:"ô",iacute:"í",eacute:"é",aacute:"á",otilde:"õ",uacute:"ú"};
function decodeGazetteText(html:string){
 return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<[^>]*>/g," ")
 .replace(/&#(x[0-9a-f]+|[0-9]+);/gi,(_m,value:string)=>{
  const n=value.toLowerCase().startsWith("x")?parseInt(value.slice(1),16):Number(value);
  return Number.isInteger(n)&&n>0&&n<=0x10ffff?String.fromCodePoint(n):" ";
 }).replace(/&([a-z]+);/gi,(m,key:string)=>{
  const decoded=namedEntities[key.toLowerCase()];return decoded===undefined?m:key[0]===key[0].toUpperCase()?decoded.toUpperCase():decoded;
 }).normalize("NFC").replace(/\s+/g," ");
}
export function parseGazetteEdition(html:string,checkedAt:string,previous?:GazetteObservation|null):GazetteObservation{
 const clean=decodeGazetteText(html);
 const latest=/Edição mais recente/i.exec(clean);if(!latest)throw Error("LATEST_SECTION_MISSING");
 const section=clean.slice(latest.index,latest.index+900);
 const edition=/Diário Eletrônico\s*n[º°o.]?\s*(\d{1,8})([A-Z]{0,3})(?![0-9A-Z])/i.exec(section);
 const date=/\b(\d{1,2}) de ([a-zç]+) de (\d{4})\b/i.exec(section);
 if(!edition||!date)throw Error("EDITION_OR_DATE_MISSING");
 const month=MONTHS.indexOf(date[2].toLowerCase())+1;
 const publishedOn=date[3]+"-"+String(month).padStart(2,"0")+"-"+date[1].padStart(2,"0");
 if(!month||!Number.isFinite(Date.parse(publishedOn))||new Date(publishedOn).toISOString().slice(0,10)!==publishedOn||publishedOn>checkedAt.slice(0,10))throw Error("INVALID_EDITION_DATE");
 const number=Number(edition[1]),suffix=edition[2].toUpperCase(),prevSuffix=previous?.editionSuffix||"";
 if(number<1||previous&&(number<previous.edition||number===previous.edition&&suffix<prevSuffix||publishedOn<previous.publishedOn))throw Error("OLDER_EDITION");
 if(previous?.edition===number&&suffix===prevSuffix&&publishedOn!==previous.publishedOn)throw Error("CHANGED_EDITION_DATE");
 const changed=previous?.edition!==number||suffix!==prevSuffix;
 return {edition:number,...(suffix?{editionSuffix:suffix}:{}),publishedOn,checkedAt,sourceUrl:MUNICIPAL_GAZETTE_URL,
 previousEdition:changed?previous?.edition??null:previous?.previousEdition??null,
 ...(changed?prevSuffix?{previousEditionSuffix:prevSuffix}:{}:previous?.previousEditionSuffix?{previousEditionSuffix:previous.previousEditionSuffix}:{}),
 detectedAt:changed?checkedAt:previous!.detectedAt};
}
/** Both hostnames are confirmed public URLs for the same publisher and exact municipality.
 * No redirection to another path, municipality, host or scheme; no retries on access denial. */
export function isGazetteUrl(url:URL){
 return url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&!url.search&&!url.hash&&
  /^(?:www\.)?imprensaoficialmunicipal\.com\.br$/.test(url.hostname)&&/^\/campo_limpo_paulista\/?$/.test(url.pathname);
}
export async function fetchGazetteEdition(previous?:GazetteObservation|null,fetcher:typeof fetch=fetch){
 let url=new URL("https://imprensaoficialmunicipal.com.br/campo_limpo_paulista");
 const seen=new Set<string>(),signal=AbortSignal.timeout(12000);
 for(let attempt=0;attempt<3;attempt++){
  if(!isGazetteUrl(url)||seen.has(url.href))throw Error("SOURCE_REDIRECT_INVALID");
  seen.add(url.href);
  let res:Response;
  try{res=await fetcher(url.href,{redirect:"manual",signal,cache:"no-store",headers:{Accept:"text/html,application/xhtml+xml","User-Agent":"SIGAPRO/1.0 (monitor institucional de publicações)"}});}
  catch(e){throw Error(signal.aborted?"SOURCE_TIMEOUT":"SOURCE_NETWORK_FAILURE");}
  if([301,302,303,307,308].includes(res.status)){
   const location=res.headers.get("location");await res.body?.cancel().catch(()=>undefined);
   if(!location)throw Error("SOURCE_REDIRECT_INVALID");
   try{url=new URL(location,url);}catch{throw Error("SOURCE_REDIRECT_INVALID");}
   continue;
  }
  if(!res.ok){await res.body?.cancel().catch(()=>undefined);throw Error("SOURCE_HTTP_"+res.status);}
  if(!/^(?:text\/html|application\/xhtml\+xml)/i.test(res.headers.get("content-type")||"")){await res.body?.cancel().catch(()=>undefined);throw Error("SOURCE_CONTENT_TYPE");}
  let html:string;
  try{html=(await readLimitedBody(res,2*1024*1024)).toString("utf8");}
  catch{throw Error("SOURCE_BODY_FAILURE");}
  return parseGazetteEdition(html,new Date().toISOString(),previous);
 }
 throw Error("SOURCE_REDIRECT_INVALID");
}
