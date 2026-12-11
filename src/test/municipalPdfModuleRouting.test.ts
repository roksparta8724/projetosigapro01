// @vitest-environment node
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import type {ServerResponse} from "node:http";
import type {ApiReq} from "../../server/municipal-storage";
import {transferMunicipalPdfWithToken} from "@/lib/municipalPdfTransfer";
const rpc=vi.hoisted(()=>vi.fn());
const target=vi.hoisted(()=>vi.fn());
vi.mock("../../server/municipal-storage.js",()=>({callDataApiRpc:rpc,readBearer:()=> "synthetic-test-token",readEnv:()=>""}));
vi.mock("../../server/municipal-license-storage.js",()=>({resolveServicePdfTarget:target}));
import handler from "../../server/api/r2-service-pdf";
const m="12345678-1234-4234-8234-123456789abc",r="12345678-1234-4234-8234-123456789abd",a="12345678-1234-4234-8234-123456789abe";
beforeEach(()=>{rpc.mockReset();target.mockReset();});
afterEach(()=>vi.unstubAllGlobals());
describe("Transferência documental municipal — módulo preservado do navegador à API",()=>{
 it.each(["servicos","licencas","reurb"] as const)("envia módulo %s tanto no upload quanto na leitura",async module=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(Response.json({ok:true,id:a})).mockResolvedValueOnce(new Response("%PDF-1.4\n%%EOF",{headers:{"Content-Type":"application/pdf"}}));
  vi.stubGlobal("fetch",fetchMock);
  const file=new File(["%PDF-1.4\n%%EOF"],"original.pdf",{type:"application/pdf"});
  expect(await transferMunicipalPdfWithToken("synthetic",m,r,"upload",file,"guia_protocolo",module)).toMatchObject({ok:true,id:a});
  expect(await transferMunicipalPdfWithToken("synthetic",m,r,"read",a,"guia_protocolo",module)).toBeInstanceOf(Blob);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({municipalityId:m,documentId:r,module,operation:"upload",documentKind:"guia_protocolo",filename:"original.pdf"});
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({municipalityId:m,documentId:r,module,operation:"read",attachmentId:a});
 });
 it("mantém os chamadores legados de serviços e não envia sem sessão",async()=>{
  const fetchMock=vi.fn().mockResolvedValue(new Response("%PDF-1.4\n%%EOF",{headers:{"Content-Type":"application/pdf"}}));vi.stubGlobal("fetch",fetchMock);
  await transferMunicipalPdfWithToken("synthetic",m,r,"read",a);
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).module).toBe("servicos");
  await expect(transferMunicipalPdfWithToken("",m,r,"read",a)).rejects.toThrow("Sessão expirada");
  expect(fetchMock).toHaveBeenCalledTimes(1);
 });
 it("a função autenticada repassa o módulo ao transporte",()=>{
  const source=readFileSync("src/integrations/backend/platformImpl.ts","utf8");
  expect(source).toContain("return transferMunicipalPdfWithToken(token,municipalityId,documentId,operation,fileOrId,documentKind,module)");
 });
 async function route(module?:string){
  const req={method:"POST",body:{municipalityId:m,documentId:r,operation:"read",attachmentId:a,...(module===undefined?{}:{module})}} as unknown as ApiReq;
  const res={statusCode:0,setHeader:vi.fn(),end:vi.fn()};
  rpc.mockResolvedValue({ok:false,payload:null});
  await handler(req,res as unknown as ServerResponse);
  return res;
 }
 it.each([["licencas","municipal_license_v97"],["reurb","municipal_reurb_v157"],["servicos","municipal_service_v1"],[undefined,"municipal_service_v1"]])("encaminha %s somente ao RPC autorizado, sem acessar R2 quando negado",async (module,fn)=>{
  const response=await route(module);
  expect(response.statusCode).toBe(403);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls[0][1]).toBe(fn);
  expect(rpc.mock.calls[0][2]).toEqual({m,a:"read",payload:{id:r,attachmentId:a}});
  expect(target).not.toHaveBeenCalled();
 });
 it("rejeita módulo desconhecido antes de qualquer acesso",async()=>{
  expect((await route("desconhecido")).statusCode).toBe(400);
  expect(rpc).not.toHaveBeenCalled();expect(target).not.toHaveBeenCalled();
 });
});

describe("Contrato documental completo — sucesso comprovado e preservação de bytes",()=>{
 it.each([{ok:false,id:a},{ok:true},{ok:true,id:"invalid"},null])("não aceita confirmação de upload incompleta: %j",async confirmation=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json(confirmation)));
  await expect(transferMunicipalPdfWithToken("synthetic",m,r,"upload",new File(["%PDF-1.4\n%%EOF"],"original.pdf"),"guia_protocolo","licencas")).rejects.toThrow("Envio não confirmado");
 });
 it.each([["text/html","<html>Login</html>"],["application/pdf","%PDF-1.4\ntruncated"],["application/pdf","not a pdf"]])("rejeita resposta 200 que não contém o PDF íntegro (%s)",async (contentType,body)=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(body,{headers:{"Content-Type":contentType}})));
  await expect(transferMunicipalPdfWithToken("synthetic",m,r,"read",a,"guia_protocolo","licencas")).rejects.toThrow(/PDF original/);
 });
 it("rejeita formato de operação incoerente antes da rede",async()=>{
  const fetchMock=vi.fn();vi.stubGlobal("fetch",fetchMock);
  await expect(transferMunicipalPdfWithToken("synthetic",m,r,"upload",a)).rejects.toThrow("Documento inválido");
  await expect(transferMunicipalPdfWithToken("synthetic",m,r,"read",new File(["%PDF-1.4\n%%EOF"],"original.pdf"))).rejects.toThrow("Documento inválido");
  expect(fetchMock).not.toHaveBeenCalled();
 });
 it.each(["servicos","licencas","reurb"] as const)("atravessa o transporte e o handler %s preservando os bytes",async module=>{
  const bytes=Buffer.from("%PDF-1.4\nfixture\n%%EOF");
  const objectKey="municipalities/"+m+"/service-pdfs/"+r+"/"+a+".pdf";
  const sha256=createHash("sha256").update(bytes).digest("hex");
  rpc.mockResolvedValue({ok:true,payload:{object_key:objectKey,sha256,size_bytes:bytes.length,filename:"original.pdf"}});
  const send=vi.fn().mockImplementation(async()=>({Body:(async function*(){yield bytes;})(),ContentLength:bytes.length,ContentType:"application/pdf"}));
  target.mockResolvedValue({client:{send},bucket:"qa-fixture",objectKey});
  vi.stubGlobal("fetch",vi.fn().mockImplementation(async(_url,init)=>{
   const headers=new Headers();
   let data:BodyInit|null=null;
   const res={statusCode:0,setHeader:(key:string,value:string)=>headers.set(key,value),end:(body:Buffer|string)=>{data=typeof body==="string"?body:new Uint8Array(body);}};
   await handler({method:"POST",body:JSON.parse(String(init.body))} as unknown as ApiReq,res as unknown as ServerResponse);
   return new Response(data,{status:res.statusCode,headers});
  }));
  const result=await transferMunicipalPdfWithToken("synthetic",m,r,"read",a,"complementar",module);
  expect(result).toBeInstanceOf(Blob);
  expect(Buffer.from(await (result as Blob).arrayBuffer())).toEqual(bytes);
  expect(rpc.mock.calls[0][1]).toBe(module==="reurb"?"municipal_reurb_v157":module==="licencas"?"municipal_license_v97":"municipal_service_v1");
  expect(target).toHaveBeenCalledWith(expect.anything(),m,objectKey);
  expect(send).toHaveBeenCalledOnce();
 });
 it("não entrega arquivo com SHA-256 divergente mesmo após autorização",async()=>{
  const bytes=Buffer.from("%PDF-1.4\nfixture\n%%EOF"),objectKey="municipalities/"+m+"/service-pdfs/"+r+"/"+a+".pdf";
  rpc.mockResolvedValue({ok:true,payload:{object_key:objectKey,sha256:"0".repeat(64),size_bytes:bytes.length,filename:"original.pdf"}});
  target.mockResolvedValue({client:{send:vi.fn().mockResolvedValue({Body:(async function*(){yield bytes;})(),ContentLength:bytes.length,ContentType:"application/pdf"})},bucket:"qa-fixture",objectKey});
  const res={statusCode:0,setHeader:vi.fn(),end:vi.fn()};
  await handler({method:"POST",body:{municipalityId:m,documentId:r,module:"licencas",operation:"read",attachmentId:a}} as unknown as ApiReq,res as unknown as ServerResponse);
  expect(res.statusCode).toBe(503);
  expect(res.end).toHaveBeenCalledWith(expect.stringContaining("integridade"));
 });
});
