// @vitest-environment node
import {beforeEach,afterEach,describe,expect,it,vi} from "vitest";
import {createHash} from "node:crypto";
import type {ServerResponse} from "node:http";
import type {ApiReq} from "./municipal-storage";
import handler,{makeDocumentReviewMac} from "./api/r2-review-document";

const fixtures=vi.hoisted(()=>({send:vi.fn(),destroy:vi.fn(),resolve:vi.fn()}));
vi.mock("./municipal-storage.js",async(importOriginal)=>{
 const actual=await importOriginal<typeof import("./municipal-storage")>();
 return {...actual,getDataApiUrl:()=>"https://qa.example.invalid/rest/v1",resolveMunicipalDocumentTarget:fixtures.resolve};
});
const actor="11111111-1111-4111-8111-111111111111";
const tenant="22222222-2222-4222-8222-222222222222";
const documentId="33333333-3333-4333-8333-333333333333";
const processId="44444444-4444-4444-8444-444444444444";
const key=`municipalities/${tenant}/documents/${actor}/${documentId}-QA.pdf`;
const pdf=Buffer.from("%PDF-1.4\nSIGAPRO SYNTHETIC QA - NO LEGAL VALUE\n%%EOF\n");
const hash=createHash("sha256").update(pdf).digest("hex");
const secret="ab".repeat(32);
const document={id:documentId,process_id:processId,municipality_id:tenant,tenant_id:tenant,file_path:key,version:2,is_valid:true,invalidated_at:null,file_hash:hash,file_size_bytes:pdf.length,mime_type:"application/pdf"};
const calls:string[]=[];
let row:Record<string,unknown>,access:boolean,write:boolean,decisionStatus:number;
function response(bytes:Buffer){return {ContentLength:bytes.length,ContentType:"application/pdf",Body:(async function*(){yield bytes.subarray(0,4);yield bytes.subarray(4);})()};}
function json(value:unknown,status=200){return new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});}
async function invoke(token="qa-synthetic",method="POST"){
 let body:unknown;
 const res={statusCode:0,setHeader:vi.fn(),end:vi.fn((value:string)=>{body=JSON.parse(value);})};
 await handler({method,headers:{authorization:token?"Bearer "+token:""},body:{documentId}} as unknown as ApiReq,res as unknown as ServerResponse);
 return {status:res.statusCode,body};
}
describe("V170 endpoint: authenticated approval with actual streamed synthetic bytes",()=>{
 beforeEach(()=>{
  vi.resetAllMocks(); calls.length=0; row={...document};access=true;write=true;decisionStatus=200;
  vi.stubEnv("SIGAPRO_BANK_CHARGE_SIGNING_SECRET",secret);
  fixtures.resolve.mockResolvedValue({client:{send:fixtures.send,destroy:fixtures.destroy},bucket:"dedicated-qa-mock",objectKey:key});
  fixtures.send.mockImplementation(async()=>{calls.push("read-bytes");return response(pdf);});
  vi.stubGlobal("fetch",vi.fn(async(input:string,init?:RequestInit)=>{
   const url=new URL(input);const path=url.pathname;
   expect((init?.headers as Record<string,string>).Authorization).toBe("Bearer qa-synthetic");
   if(path.endsWith("/process_documents")){calls.push("document");return json([row]);}
   if(path.endsWith("/get_current_profile_context"))return json({profile_id:actor,account_status:"active"});
   if(path.endsWith("/authorize_technical_document_signing_v1"))return json(access);
   if(path.endsWith("/can_write_process_analysis"))return json(write);
   if(path.endsWith("/review_process_document_verified_v170")){
    calls.push("approve");
    const args=JSON.parse(String(init?.body));
    expect(args._document_id).toBe(documentId);
    expect(args._mac).toBe(makeDocumentReviewMac(secret,[actor,documentId,"2",key,hash,String(pdf.length),args._epoch]));
    return json(decisionStatus===200?{document:{id:documentId,status:"aprovado"},audit:{id:"synthetic"}}:{message:"version changed"},decisionStatus);
   }
   throw Error("Unexpected network request: "+path);
  }));
 });
 afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
 it("approves only after reading identical bytes and returns no signing proof",async()=>{
  const r=await invoke();
  expect(r.status).toBe(200);expect(r.body).toEqual({document:{id:documentId,status:"aprovado"},audit:{id:"synthetic"}});
  expect(calls).toEqual(["document","document","read-bytes","approve"]);
  expect(fixtures.destroy).toHaveBeenCalledOnce();
 });
 it("rejects same-sized corrupted bytes without any approval",async()=>{
  const corrupted=Buffer.from(pdf);corrupted[15]^=1;
  fixtures.send.mockImplementation(async()=>{calls.push("read-bytes");return response(corrupted);});
  expect((await invoke()).status).toBe(409);expect(calls).not.toContain("approve");expect(fixtures.destroy).toHaveBeenCalledOnce();
 });
 it("rejects stale version, tenant mismatch and denied analyst before storage",async()=>{
  row={...document,is_valid:false};expect((await invoke()).status).toBe(403);
  row={...document,tenant_id:actor};expect((await invoke()).status).toBe(403);
  row={...document};access=false;expect((await invoke()).status).toBe(403);
  access=true;write=false;expect((await invoke()).status).toBe(403);
  expect(fixtures.send).not.toHaveBeenCalled();expect(calls).not.toContain("approve");
 });
 it("handles missing auth and wrong method without network; conflicts fail closed",async()=>{
  expect((await invoke("")).status).toBe(401);expect((await invoke("qa-synthetic","GET")).status).toBe(405);
  expect(calls).toEqual([]);decisionStatus=403;
  expect((await invoke()).status).toBe(403);expect(calls).toContain("approve");
 });
});
