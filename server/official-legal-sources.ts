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
export function parseGazetteEdition(html:string,checkedAt:string,previous?:GazetteObservation|null):GazetteObservation{
 const clean=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&ordm;|&#186;/gi,"º").replace(/&atilde;/gi,"ã").replace(/&ccedil;/gi,"ç").replace(/&ocirc;/gi,"ô").replace(/&iacute;/gi,"í").replace(/&eacute;/gi,"é").replace(/&aacute;/gi,"á").replace(/&otilde;/gi,"õ").replace(/\s+/g," ");
 const latest=/Edição mais recente/i.exec(clean);if(!latest)throw Error("A edição mais recente não pôde ser identificada.");
 const section=clean.slice(latest.index,latest.index+900);
 const edition=/Diário Eletrônico\s*n[º°o.]?\s*(\d{1,8})/i.exec(section);
 const date=/\b(\d{1,2}) de ([a-zç]+) de (\d{4})\b/i.exec(section);
 if(!edition||!date)throw Error("Número e data da edição não confirmados.");
 const month=MONTHS.indexOf(date[2].toLowerCase())+1;
 const publishedOn=date[3]+"-"+String(month).padStart(2,"0")+"-"+date[1].padStart(2,"0");
 if(!month||!Number.isFinite(Date.parse(publishedOn))||new Date(publishedOn).toISOString().slice(0,10)!==publishedOn||publishedOn>checkedAt.slice(0,10))throw Error("Data da edição inválida.");
 const number=Number(edition[1]);if(number<1||previous&&number<previous.edition)throw Error("A fonte retornou uma edição anterior; a última consulta foi preservada.");
 const changed=previous?.edition!==number;
 return {edition:number,publishedOn,checkedAt,sourceUrl:MUNICIPAL_GAZETTE_URL,previousEdition:changed?previous?.edition??null:previous?.previousEdition??null,detectedAt:changed?checkedAt:previous!.detectedAt};
}
export async function fetchGazetteEdition(previous?:GazetteObservation|null,fetcher:typeof fetch=fetch){
 const res=await fetcher(MUNICIPAL_GAZETTE_URL,{redirect:"error",signal:AbortSignal.timeout(12000),cache:"no-store",headers:{Accept:"text/html"}});
 if(!res.ok||!/^text\/html/i.test(res.headers.get("content-type")||"")){await res.body?.cancel().catch(()=>undefined);throw Error("Diário Oficial temporariamente indisponível.");}
 return parseGazetteEdition((await readLimitedBody(res,2*1024*1024)).toString("utf8"),new Date().toISOString(),previous);
}
