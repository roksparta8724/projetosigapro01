import {beforeEach,describe,expect,it,vi} from "vitest";
import {getOfficialImportSources,MUNICIPAL_GAZETTE_URL} from "@/lib/officialLegalImport";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP} from "@/lib/urbanOfficialLegalSources";
import {downloadOfficialPdf,isOfficialCamaraPdfUrl,parseGazetteEdition,readLimitedBody,fetchGazetteEdition} from "../../server/official-legal-sources";
import {createHash} from "node:crypto";
const pdf=Buffer.from("%PDF-1.7\nexample bytes\n%%EOF\n");
const source=getOfficialImportSources(CLP)[0];
const direct="https://www.camaracampolimpo.sp.gov.br/public/admin/globalarq/legislacao/arquivo/example.pdf";
const validHtml="<h2>Edição mais recente</h2><h2>Diário Eletrônico nº 682</h2>Quarta-feira, 30 de dezembro de 2026 · Ano V · Edição 682 · 9 páginas";
describe("V290 — fontes oficiais",()=>{
 it("offers only scoped official Câmara PDF sources and excludes proposals and entire gazette editions",()=>{
  const sources=getOfficialImportSources(CLP);
  expect(sources).toHaveLength(18);expect(getOfficialImportSources("other")).toEqual([]);
  expect(sources.every(s=>isOfficialCamaraPdfUrl(new URL(s.pdfUrl))||s.pdfUrl.startsWith("https://ecrie.com.br/sistema/conteudos/arquivo/"))).toBe(true);
  expect(sources.find(s=>s.id==="lc-473-2014")?.scope).toBe("historico");
  expect(sources.some(s=>s.id.includes("minuta")||s.id.startsWith("plc")||s.id==="lc-655-2026")).toBe(false);
 });
 it("downloads PDF, follows only explicit document wrapper and calculates the real hash",async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(new Response('<a href="'+direct+'">Clique aqui</a>',{headers:{"content-type":"text/html"}})).mockResolvedValueOnce(new Response(pdf,{headers:{"content-type":"application/pdf"}}));
  const r=await downloadOfficialPdf(source.pdfUrl,fetcher);
  expect(r.sha256).toBe(createHash("sha256").update(pdf).digest("hex"));
  expect(fetcher.mock.calls[1][0]).toBe(direct);
 });
 it("rejects changed bytes for a hash-pinned municipal annex",async()=>{
  const map=getOfficialImportSources(CLP).find(s=>s.kind==="mapa")!;
  expect(map.expectedSha256).toMatch(/^[a-f0-9]{64}$/);
  const fetcher=vi.fn().mockResolvedValue(new Response(pdf,{headers:{"content-type":"application/pdf"}}));
  await expect(downloadOfficialPdf(map.pdfUrl,fetcher,map.expectedSha256)).rejects.toThrow(/difere/);
 });
 it("rejects a malicious or alternate-law redirect before fetching",async()=>{
  for(const location of ["http://127.0.0.1/x","https://evil.example/file.pdf","https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/9999/"]){
   const fetcher=vi.fn().mockResolvedValue(new Response(null,{status:302,headers:{location}}));
   await expect(downloadOfficialPdf(source.pdfUrl,fetcher)).rejects.toThrow();
   expect(fetcher).toHaveBeenCalledTimes(1);
  }
 });
 it("rejects malformed/incomplete files, ambiguous HTML and oversized streams",async()=>{
  const make=(data:string,type:string)=>vi.fn().mockResolvedValue(new Response(data,{headers:{"content-type":type}}));
  await expect(downloadOfficialPdf(source.pdfUrl,make("%PDF-1.7","application/pdf"))).rejects.toThrow();
  await expect(downloadOfficialPdf(source.pdfUrl,make('<a href="'+direct+'">A</a><a href="'+direct.replace("example","other")+'">B</a>',"text/html"))).rejects.toThrow();
  await expect(readLimitedBody(new Response("12345"),4)).rejects.toThrow();
 });
 it("identifies the latest official edition, persists changes and rejects regressions or missing publication",()=>{
  const first=parseGazetteEdition(validHtml,"2027-01-01T15:00:00.000Z");
  expect(first).toMatchObject({edition:682,publishedOn:"2026-12-30",previousEdition:null,sourceUrl:MUNICIPAL_GAZETTE_URL});
  expect(parseGazetteEdition(validHtml,"2027-01-02T15:00:00.000Z",first).detectedAt).toEqual(first.detectedAt);
  const next=parseGazetteEdition(validHtml.replace(/682/g,"683"),"2027-01-02T15:00:00.000Z",first);
  expect(next.previousEdition).toBe(682);
  expect(()=>parseGazetteEdition(validHtml,"2027-01-03T15:00:00.000Z",next)).toThrow();
  expect(()=>parseGazetteEdition("<h2>Diário Eletrônico nº 999</h2>","2027-01-01T15:00:00.000Z")).toThrow();
 });
 it("accepts public canonical redirects only and never silently retries 403",async()=>{
  const ok=new Response(validHtml,{headers:{"content-type":"text/html; charset=UTF-8"}});
  const fetcher=vi.fn().mockResolvedValueOnce(new Response(null,{status:301,headers:{location:MUNICIPAL_GAZETTE_URL}})).mockResolvedValueOnce(ok);
  const result=await fetchGazetteEdition(null,fetcher);
  expect(result.edition).toBe(682);
  expect(fetcher.mock.calls[0][0]).toBe("https://imprensaoficialmunicipal.com.br/campo_limpo_paulista");
  expect(fetcher.mock.calls[1][0]).toBe(MUNICIPAL_GAZETTE_URL);
  const denied=vi.fn().mockResolvedValue(new Response(null,{status:403}));
  await expect(fetchGazetteEdition(null,denied)).rejects.toThrow("SOURCE_HTTP_403");
  expect(denied).toHaveBeenCalledTimes(1);
  const redirect=vi.fn().mockResolvedValue(new Response(null,{status:302,headers:{location:"https://imprensaoficialmunicipal.com.br/another_municipality"}}));
  await expect(fetchGazetteEdition(null,redirect)).rejects.toThrow("SOURCE_REDIRECT_INVALID");
  expect(redirect).toHaveBeenCalledTimes(1);
 });
 it("decodes numeric entities and distinguishes extra editions without accepting regressions",()=>{
  const first=parseGazetteEdition(validHtml.replace("Edição","Edi&#231;&#227;o").replace("Eletrônico","Eletr&#244;nico").replace("nº","n&#xBA;"),"2027-01-01T15:00:00Z");
  const extra=parseGazetteEdition(validHtml.replace(/682/g,"682A"),"2027-01-01T16:00:00Z",first);
  expect(extra.editionSuffix).toBe("A");
  expect(extra.previousEdition).toBe(682);
  expect(()=>parseGazetteEdition(validHtml,"2027-01-01T17:00:00Z",extra)).toThrow("OLDER_EDITION");
  const next=parseGazetteEdition(validHtml.replace(/682/g,"683"),"2027-01-01T18:00:00Z",extra);
  expect(next.previousEditionSuffix).toBe("A");
 });

});
const mock=vi.hoisted(()=>({rpc:vi.fn(),bearer:vi.fn(),send:vi.fn(),verify:vi.fn(),download:vi.fn()}));
vi.mock("../../server/municipal-storage.js",()=>({callDataApiRpc:mock.rpc,readBearer:mock.bearer,readEnv:()=> "fixture",resolveMunicipalDocumentTarget:async()=>null}));
vi.mock("../../server/document-storage-integrity.js",()=>({assertStoredDocumentBytes:mock.verify}));
vi.mock("@aws-sdk/client-s3",()=>({
 S3Client:class{send(...args:unknown[]){return mock.send(...args)}},
 HeadObjectCommand:class{constructor(public input:unknown){}},
 PutObjectCommand:class{constructor(public input:unknown){}},
 GetObjectCommand:class{constructor(public input:unknown){}},
}));
import handler from "../../server/api/r2-official-law-import";
import {cronAuthorized} from "../../server/api/r2-legal-gazette";
const hash=createHash("sha256").update(pdf).digest("hex");
const user={municipality_id:CLP,tenant_id:CLP,account_status:"active",is_master:false};
async function route(body:unknown={sourceId:source.id}){
 const res={statusCode:200,setHeader:vi.fn(),end:vi.fn()};
 await handler({method:"POST",headers:{host:"sigapro.local"},body} as never,res as never);
 return {status:res.statusCode,value:JSON.parse(res.end.mock.calls[0][0])};
}
beforeEach(()=>{
 vi.resetAllMocks();mock.bearer.mockReturnValue("jwt");mock.rpc.mockImplementation(async (_req:unknown,fn:string)=>{
  if(fn==="get_current_profile_context")return {ok:true,payload:user};
  if(fn==="can_manage_urban_legislation_registry_v1"||fn==="assert_municipality_entitlement_v1")return {ok:true,payload:true};
  if(fn==="list_urban_legislation_documents_v1")return {ok:true,payload:{items:[],next_offset:null}};
  if(fn==="register_urban_legislation_document_v1")return {ok:true,payload:{id:"document",revision:1,ready_for_ai:false}};
 });
 mock.send.mockRejectedValueOnce({$metadata:{httpStatusCode:404}}).mockResolvedValue({});
 mock.verify.mockResolvedValue({});
});
describe("V290 importação autenticada",()=>{
 it("requires authenticated municipal grant and rejects arbitrary URLs before download",async()=>{
  const fetcher=vi.spyOn(globalThis,"fetch");
  mock.bearer.mockReturnValueOnce("");
  expect((await route()).status).toBe(401);
  expect((await route({sourceId:source.id,url:"https://evil.example"})).status).toBe(400);
  mock.rpc.mockResolvedValueOnce({ok:true,payload:{...user,is_master:true}});
  expect((await route()).status).toBe(403);
  mock.rpc.mockResolvedValueOnce({ok:true,payload:user}).mockResolvedValueOnce({ok:true,payload:false});
  expect((await route()).status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();fetcher.mockRestore();
 });
 it("stores verified original and registers a pending revision without declared vigência",async()=>{
  const fetcher=vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response(pdf,{headers:{"content-type":"application/pdf"}}));
  const result=await route();expect(result).toMatchObject({status:200,value:{status:"imported",readyForAi:false}});
  expect(mock.verify).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({expectedSha256:hash,expectedBytes:pdf.length,requirePdf:true}));
  expect(mock.rpc).toHaveBeenCalledWith(expect.anything(),"register_urban_legislation_document_v1",expect.objectContaining({_municipality_id:CLP,_payload:expect.objectContaining({publicationDate:"",effectiveFrom:"",sha256:hash})}));
  fetcher.mockRestore();
 });
 it("never registers a PDF if integrity verification fails",async()=>{
  const fetcher=vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response(pdf,{headers:{"content-type":"application/pdf"}}));
  mock.verify.mockRejectedValueOnce(Error("integrity"));
  expect((await route()).status).toBe(503);
  expect(mock.rpc.mock.calls.some(c=>c[1]==="register_urban_legislation_document_v1")).toBe(false);fetcher.mockRestore();
 });
 it("does not create a revision if identical PDF is already in the municipal registry",async()=>{
  const fetcher=vi.spyOn(globalThis,"fetch").mockResolvedValue(new Response(pdf,{headers:{"content-type":"application/pdf"}}));
  mock.rpc.mockResolvedValueOnce({ok:true,payload:user}).mockResolvedValueOnce({ok:true,payload:true}).mockResolvedValueOnce({ok:true,payload:{items:[{municipality_id:CLP,document_kind:source.kind,document_number:source.number,document_year:source.year,sha256:hash,id:"existing",revision:2}],next_offset:null}});
  expect(await route()).toMatchObject({status:200,value:{status:"existing",revision:2}});
  expect(mock.send).not.toHaveBeenCalled();fetcher.mockRestore();
 });
 it("cron authentication fails closed",()=>{expect(cronAuthorized("Bearer correct","correct")).toBe(true);expect(cronAuthorized("Bearer wrong","correct")).toBe(false);expect(cronAuthorized("Bearer ","")).toBe(false);});
});
