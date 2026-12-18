import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {releaseRecoveryUrl,withoutReleaseRecoveryParam,canRetryMissingChunk,isStaleChunkFailure,releaseEntryFromSources} from "@/lib/chunkRecovery";

const origin="https://projetosigapro01-git-homologacao-example.vercel.app";
const documentHtml=(entry:string)=>'<html><meta name="sigapro-static-app-document"><div id="root"></div><script type="module" src="'+entry+'"></script></html>';
function setup(entry:string|null,html:string,eligible=true){
 const messages:string[]=[];
 class Channel {
  port1:{onmessage?: (event:{data:unknown})=>void;close:()=>void}={close:()=>{}};
  port2={reply:(data:unknown)=>this.port1.onmessage?.({data})};
 }
 const client={type:"window",url:origin+"/prefeitura",postMessage:(msg:{type:string;location?:string},ports?:{reply:(data:unknown)=>void}[])=>{
  messages.push(msg.type);
  if(msg.type==="SIGAPRO_RELEASE_ENTRY_PROBE")ports?.[0].reply({entry});
  if(msg.type==="SIGAPRO_LIVE_RELOAD_PROBE")ports?.[0].reply({type:"SIGAPRO_LIVE_RELOAD_ELIGIBLE",eligible,location:msg.location});
 }};
 const context={self:{location:{origin,hostname:new URL(origin).hostname},addEventListener:()=>{},clients:{get:async()=>client}},URL,Request,Response,MessageChannel:Channel,setTimeout,clearTimeout,fetch:async()=>new Response(html,{headers:{"content-type":"text/html"}})};
 const worker=runInNewContext(readFileSync("public/sigapro-sw.js","utf8")+"\n;({tryPreserveLiveQaDocument,entryFromHtml})",context);
 const request={url:origin+"/prefeitura?secao=usuarios",isReloadNavigation:true};
 return {worker,messages,event:{request,clientId:"client",preloadResponse:Promise.resolve(undefined)}};
}
describe("V197 — continuidade entre releases",()=>{
 it("mantém a rota, filtros e hash sem acumular marcadores de recuperação",()=>{
  const href=origin+"/prefeitura?secao=usuarios#detalhes";
  const recovery=releaseRecoveryUrl(href,123);
  expect(new URL(recovery).searchParams.get("__sigapro_release_recovery")).toBe("123");
  expect(withoutReleaseRecoveryParam(recovery)).toBe(href);
  expect(new URL(releaseRecoveryUrl(recovery,456)).searchParams.getAll("__sigapro_release_recovery")).toEqual(["456"]);
 });
 it("identifica o bundle JavaScript real do documento, sem aceitar módulos externos ou CSS",()=>{
  expect(releaseEntryFromSources(["https://external.example/assets/index.js","/assets/index.css","/assets/index-currentA1.js"],origin)).toBe("/assets/index-currentA1.js");
  expect(releaseEntryFromSources(["/assets/index-currentA1.mjs?x=1"],origin)).toBe("/assets/index-currentA1.mjs");
  expect(releaseEntryFromSources(["/api/private.js","/assets/index.css"],origin)).toBe("");
 });
 it("não recarrega erros de permissão nem entra em loop",()=>{
  expect(isStaleChunkFailure(new Error("Acesso negado"),origin)).toBe(false);
  expect(isStaleChunkFailure(new Error("Failed to fetch dynamically imported module: "+origin+"/assets/old.js"),origin)).toBe(true);
  expect(isStaleChunkFailure(new Error("Failed to fetch dynamically imported module: https://external.example/assets/old.js"),origin)).toBe(false);
  expect(canRetryMissingChunk(JSON.stringify({route:"/prefeitura",at:100}),"/prefeitura",200)).toBe(false);
 });
 it("recusa o F5 que manteria um documento antigo após novo deploy",async()=>{
  const {worker,event,messages}=setup("/assets/index-old.js",documentHtml("/assets/index-new.js"));
  expect(await worker.tryPreserveLiveQaDocument(event)).toBe(false);
  expect(messages).not.toContain("SIGAPRO_LIVE_RELOAD_REFRESH");
 });
 it("preserva a atualização rápida somente com a mesma versão e autorização positiva",async()=>{
  const {worker,event,messages}=setup("/assets/index-new.js",documentHtml("/assets/index-new.js"));
  expect(await worker.tryPreserveLiveQaDocument(event)).toBe(true);
  expect(messages).toContain("SIGAPRO_LIVE_RELOAD_REFRESH");
  const denied=setup("/assets/index-new.js",documentHtml("/assets/index-new.js"),false);
  expect(await denied.worker.tryPreserveLiveQaDocument(denied.event)).toBe(false);
 });
 it("não preserva página sem prova de versão, resposta SSO ou recuperação explícita",async()=>{
  for(const [entry,html] of [[null,documentHtml("/assets/index-new.js")],["/assets/index-new.js","<html>Vercel Authentication</html>"]] as const){
   const {worker,event}=setup(entry,html);
   expect(await worker.tryPreserveLiveQaDocument(event)).toBe(false);
  }
  const {worker,event}=setup("/assets/index-new.js",documentHtml("/assets/index-new.js"));
  event.request.url=releaseRecoveryUrl(event.request.url,123);
  expect(await worker.tryPreserveLiveQaDocument(event)).toBe(false);
 });
});
