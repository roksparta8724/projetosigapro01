import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const stub=vi.hoisted(()=>({bearer:vi.fn(),rpc:vi.fn(),env:vi.fn()}));
vi.mock("../../server/municipal-storage.js",()=>({readBearer:stub.bearer,callDataApiRpc:stub.rpc,readEnv:stub.env}));
import handler from "../../api/ai-assistant";
import readiness from "../../api/ai-legal-readiness";
const tenant="11111111-1111-4111-8111-111111111111";
const other="22222222-2222-4222-8222-222222222222";
const identity={profile_id:"33333333-3333-4333-8333-333333333333",account_status:"active",is_master:false,tenant_id:tenant,municipality_id:tenant};
const law={municipality_id:tenant,evidence_id:"44444444-4444-4444-8444-444444444444",document_title:"LC 379/2009",document_sha256:"a".repeat(64),page_number:36,metric:"front_setback_m",excerpt:"Recuo frontal mínimo de cinco metros.",zone_code:"AIU2",use_code:"R",effective_from:"2025-01-01",effective_until:null,verification_method:"text_layer_verified"};
const rule={municipality_id:tenant,status:"active",effective_from:"2025-01-01",zone_code:"AIU2",use_code:"R",rules:[{metric:"front_setback_m",limit:5,reference:"LC 379/2009, página 36"}]};
let active:unknown[],evidence:unknown[],person:Record<string,unknown>,env:Record<string,string>;let allowed:boolean;
async function invoke(options:{query?:string;body?:unknown;get?:boolean}={}){
 let payload:Record<string,unknown>={};
 const req={method:options.get?"GET":"POST",url:options.get?"/api/ai-legal-readiness?q="+encodeURIComponent(options.query||"recuo"):"/api/ai-assistant",headers:{host:"sigapromunicipal.com.br"},body:options.body??{mode:"legal",municipality_id:other,messages:[{role:"user",content:options.query||"recuo frontal"}]}};
 const res={statusCode:200,setHeader:vi.fn(),end:vi.fn((v:string)=>{payload=JSON.parse(v)})};
 await (options.get?readiness:handler)(req as never,res as never);
 return {status:res.statusCode,payload};
}
beforeEach(()=>{
 vi.resetAllMocks();active=[rule];evidence=[law];person={...identity};allowed=true;env={};
 stub.bearer.mockReturnValue("verified-token");
 stub.env.mockImplementation((key:string)=>env[key]||"");
 stub.rpc.mockImplementation(async (_req:unknown,name:string,args:Record<string,unknown>)=>{
  if(name==="get_current_profile_context")return {ok:true,status:200,payload:person};
  expect(args._municipality_id).toBe(tenant);
  return {ok:allowed,status:allowed?200:403,payload:name==="list_urban_regulation_versions_v1"?active:evidence};
 });
 vi.stubGlobal("fetch",vi.fn());
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
const configurePrivate=()=>{env={SIGAPRO_AI_LEGAL_RAG_ENABLED:"true",SIGAPRO_AI_PROVIDER:"private",SIGAPRO_AI_GATEWAY_URL:"https://gateway.example.com",SIGAPRO_AI_GATEWAY_TOKEN:"x".repeat(32),SIGAPRO_AI_MODEL:"test-model"};};
describe("V289 — consulta legislativa integrada ao assistente",()=>{
 it("returns only authenticated tenant evidence without calling any provider by default",async()=>{
  evidence.push({...law,municipality_id:other,document_title:"Outra Prefeitura"});
  const r=await invoke();
  expect(r.status).toBe(200);
  expect(r.payload.message).toContain("LC 379/2009 · página 36");
  expect(r.payload.message).not.toContain("Outra Prefeitura");
  expect(r.payload.generated).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
 });
 it("does not manufacture a response or incur model cost without verified matches",async()=>{
  configurePrivate();evidence=[];
  const r=await invoke();
  expect(r.payload.message).toContain("Não encontrei evidência");
  expect(fetch).not.toHaveBeenCalled();
 });
 it("enforces identity and RPC authorization and rejects overly long queries",async()=>{
  person={...identity,tenant_id:other};
  expect((await invoke()).status).toBe(403);
  person={...identity};allowed=false;
  expect((await invoke()).status).toBe(403);
  allowed=true;
  expect((await invoke({query:"a".repeat(161)})).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
 });
 it("never sends evidence to a public provider despite a configured flag",async()=>{
  env={SIGAPRO_AI_LEGAL_RAG_ENABLED:"true",SIGAPRO_AI_PROVIDER:"openai",OPENAI_API_KEY:"fake"};
  expect((await invoke()).payload.generated).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
 });
 it("uses only approved, scoped evidence with a separately enabled private gateway and server citations",async()=>{
  configurePrivate(); evidence.push({...law,municipality_id:other,excerpt:"INFORMAÇÃO DE OUTRO MUNICÍPIO"});
  vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({choices:[{message:{content:"O trecho indica cinco metros [1]."}}]}),{status:200}));
  const r=await invoke({body:{mode:"legal",messages:[{role:"assistant",content:"HISTÓRICO NÃO AUTORIZADO"},{role:"user",content:"recuo frontal"}]}});
  expect(r.payload.generated).toBe(true);
  expect(r.payload.message).toContain("Fontes recuperadas:");
  expect(r.payload.message).toContain("LC 379/2009 · página 36");
  const call=vi.mocked(fetch).mock.calls[0];
  expect(call[0]).toBe("https://gateway.example.com/v1/chat/completions");
  const body=String(call[1]?.body);
  expect(body).toContain("Recuo frontal mínimo");
  expect(body).not.toContain("OUTRO MUNICÍPIO");
  expect(body).not.toContain("HISTÓRICO NÃO AUTORIZADO");
 });
 it("falls back to confirmed excerpts if the model cites an unknown source or scope is inactive",async()=>{
  configurePrivate(); vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({choices:[{message:{content:"Lei inexistente [99]."}}]}),{status:200}));
  const r=await invoke(); expect(r.payload.generated).toBe(false);expect(r.payload.message).not.toContain("Lei inexistente");
  vi.mocked(fetch).mockClear();active=[];
  expect((await invoke()).payload.generated).toBe(false);expect(fetch).not.toHaveBeenCalled();
 });
 it("supports secure evidence search without transmission independently of model configuration",async()=>{
  configurePrivate();
  const r=await invoke({get:true,query:"recuo"});
  expect(r.payload.search).toEqual({matchedEvidence:1,activeScopeMatches:1,returned:1});
  expect(r.payload.cloudflareTransmission).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
 });
});
