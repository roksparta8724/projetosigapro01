import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({bearer:vi.fn(),rpc:vi.fn(),page:vi.fn(),download:vi.fn(),verify:vi.fn(),send:vi.fn()}));
vi.mock("../../server/municipal-storage.js",()=>({readBearer:mocks.bearer,callDataApiRpc:mocks.rpc,readEnv:()=>"fixture",resolveMunicipalDocumentTarget:async()=>null}));
vi.mock("../../server/camara-legal-discovery.js",()=>({getCamaraLawPage:mocks.page,camaraLawImportSource:(law:{id:number})=>({id:"camara-law-"+law.id,title:"Lei municipal 2673/2026",kind:"lei_ordinaria",number:"2673",year:2026,scope:"historico",pdfUrl:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/"+law.id+"/",officialPageUrl:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/"+law.id+"/"})}));
vi.mock("../../server/official-legal-sources.js",()=>({downloadOfficialPdf:mocks.download,LEGAL_SOURCE_MAX_BYTES:10000000}));
vi.mock("../../server/document-storage-integrity.js",()=>({assertStoredDocumentBytes:mocks.verify}));
vi.mock("@aws-sdk/client-s3",()=>({S3Client:class{send(...args:unknown[]){return mocks.send(...args)}},HeadObjectCommand:class{},PutObjectCommand:class{}}));
import indexHandler from "../../server/api/r2-camara-legal-index";
import importHandler from "../../server/api/r2-official-law-import";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP} from "@/lib/urbanOfficialLegalSources";
const user={municipality_id:CLP,tenant_id:CLP,account_status:"active",is_master:false};
const page={year:2026,offset:0,laws:[{id:6282}]};
async function route(index:boolean,queryOrBody:unknown=index?"year=2026&offset=0":{sourceId:"camara-2026-0-6282"}){
 const res={statusCode:200,setHeader:vi.fn(),end:vi.fn()};
 const req={method:index?"GET":"POST",url:"/api/r2?"+(index?queryOrBody:""),headers:{host:"sigapro.local"},body:index?undefined:queryOrBody};
 await (index?indexHandler:importHandler)(req as never,res as never);
 return {status:res.statusCode,value:JSON.parse(res.end.mock.calls[0][0])};
}
beforeEach(()=>{
 vi.resetAllMocks();mocks.bearer.mockReturnValue("jwt");
 mocks.rpc.mockImplementation(async(_req:unknown,fn:string)=>{
  if(fn==="get_current_profile_context")return {ok:true,payload:user};
  if(fn==="can_manage_urban_legislation_registry_v1"||fn==="assert_municipality_entitlement_v1")return {ok:true,payload:true};
  if(fn==="list_urban_legislation_documents_v1")return {ok:true,payload:{items:[],next_offset:null}};
  if(fn==="register_urban_legislation_document_v1")return {ok:true,payload:{id:"doc",revision:1,ready_for_ai:false}};
 });
 mocks.page.mockResolvedValue(page);
 mocks.download.mockResolvedValue({bytes:Buffer.from("test"),sha256:"a".repeat(64)});
 mocks.send.mockResolvedValue({});mocks.verify.mockResolvedValue({});
});
describe("V291 - access gates",()=>{
 it("requires active scoped identity for API calls, rejects malformed year/offset",async()=>{
  mocks.bearer.mockReturnValueOnce("");
  expect((await route(true)).status).toBe(401);
  mocks.rpc.mockResolvedValueOnce({ok:true,payload:{...user,municipality_id:"other"}});
  expect((await route(true)).status).toBe(403);
  expect((await route(true,"year=2026&offset=1")).status).toBe(400);
  expect(mocks.page).not.toHaveBeenCalled();
  expect(await route(true)).toMatchObject({status:200,value:page});
 });
 it("fails closed when source is unavailable",async()=>{
  mocks.page.mockRejectedValue(Error("CAMARA_HTTP_403"));
  expect((await route(true)).status).toBe(503);
  expect((await route(false)).status).toBe(503);
  expect(mocks.download).not.toHaveBeenCalled();
 });
 it("does not perform API lookup or download before municipal administration permission",async()=>{
  mocks.rpc.mockResolvedValueOnce({ok:true,payload:user}).mockResolvedValueOnce({ok:true,payload:false});
  expect((await route(false)).status).toBe(403);
  expect(mocks.page).not.toHaveBeenCalled();
  expect(mocks.download).not.toHaveBeenCalled();
  mocks.rpc.mockResolvedValueOnce({ok:true,payload:{...user,municipality_id:"other",tenant_id:"other"}});
  expect((await route(false)).status).toBe(404);
  expect(mocks.page).not.toHaveBeenCalled();
 });
 it("rejects a missing public ID and never accepts client metadata",async()=>{
  expect((await route(false,{sourceId:"camara-2026-0-9999"})).status).toBe(404);
  expect((await route(false,{sourceId:"camara-2026-0-6282",url:"https://evil.example"})).status).toBe(400);
  expect(mocks.download).not.toHaveBeenCalled();
 });
 it("registers only verified original as pending historical reference, with no validity dates",async()=>{
  expect(await route(false)).toMatchObject({status:200,value:{readyForAi:false}});
  expect(mocks.download).toHaveBeenCalledWith("https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/6282/",expect.anything(),undefined);
  expect(mocks.rpc).toHaveBeenCalledWith(expect.anything(),"register_urban_legislation_document_v1",expect.objectContaining({_municipality_id:CLP,_payload:expect.objectContaining({legalScope:"historico",publicationDate:"",effectiveFrom:""})}));
 });
});
