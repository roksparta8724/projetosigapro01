import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { municipalCollectionError } from "@/lib/collectionDiagnostics";
const { rpc }=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("../../server/municipal-storage.js",()=>({callDataApiRpc:rpc}));
import handler from "../../api/collection-configuration";

const municipalityId="11111111-1111-4111-8111-111111111111";
const ok=(payload:unknown)=>({ok:true,status:200,payload,error:""});
async function request(action:string, payload:Record<string,unknown>={}){
  let body:Record<string,unknown>={};
  const req={method:"POST",body:{municipalityId,action,...payload}};
  const res={statusCode:200,setHeader:vi.fn(),end:vi.fn((s:string)=>{body=JSON.parse(s);})};
  await handler(req as never,res as never);
  return {status:res.statusCode,body};
}
beforeEach(()=>rpc.mockReset());
describe("V255 first-time municipal banking and collection setup",()=>{
  it("prevents the exact missing-row error when validating a new municipality",async()=>{
    rpc.mockResolvedValueOnce(ok({municipality_id:municipalityId,status:"not_configured",mode:"sigapro"}));
    const out=await request("validate");
    expect(out.status).toBe(400);
    expect(out.body.error).toContain("Nenhuma modalidade de emissão foi salva");
    expect(rpc.mock.calls.map(c=>c[1])).toEqual(["get_municipal_collection_configuration_v1"]);
  });
  it("blocks final activation before saving and validating the modality",async()=>{
    rpc.mockResolvedValueOnce(ok({status:"not_configured"}));
    const out=await request("activate");
    expect(out.status).toBe(400);
    expect(out.body.error).toContain("Salve e valide");
    expect(rpc).toHaveBeenCalledOnce();
  });
  it("blocks saving a production SIGAPRO modality before the bank is active",async()=>{
    rpc.mockResolvedValueOnce(ok({provider:"manual",environment:"test",status:"inactive"}));
    const out=await request("save",{mode:"sigapro",environment:"production"});
    expect(out.status).toBe(400);
    expect(out.body.error).toContain("conexão bancária de produção");
    expect(rpc.mock.calls.map(c=>c[1])).toEqual(["get_municipal_payment_connection_v1"]);
  });
  it("allows first production modality after an active production bank is confirmed",async()=>{
    rpc.mockResolvedValueOnce(ok({provider:"mercado_pago",environment:"production",status:"active"}))
       .mockResolvedValueOnce(ok({version:1,mode:"sigapro",environment:"production",status:"homologation"}));
    const out=await request("save",{mode:"sigapro",environment:"production",capabilities:{payment:true}});
    expect(out.status).toBe(200);
    expect(out.body.version).toBe(1);
    expect(rpc.mock.calls[1][1]).toBe("save_municipal_collection_configuration_v1");
    expect(rpc.mock.calls[1][2]._capabilities.payment).toBe(true);
  });
  it("translates an unexpected missing row without claiming success",async()=>{
    rpc.mockResolvedValueOnce({ok:false,status:400,payload:null,error:"query returned no rows"});
    const out=await request("validate");
    expect(out.status).toBe(400);
    expect(out.body.error).not.toContain("query returned no rows");
    expect(municipalCollectionError("query returned no rows")).toContain("Salve primeiro");
  });
  it("distinguishes the bank card and modality actions and requires the saved state",()=>{
    const parent=readFileSync("src/components/platform/MunicipalCollectionSettings.tsx","utf8");
    const child=readFileSync("src/components/platform/MunicipalPaymentSettings.tsx","utf8");
    expect(parent).toContain("onConnectionReadyChange={setBankConnectionReady}");
    expect(parent).toContain("!hasSavedModality||bankStepPending");
    expect(parent).toContain("Salvar modalidade");
    expect(child).toContain("Salvar conexão bancária");
    expect(child).toContain("não a Public Key");
    expect(child).toContain("data-bank-setup-next-step");
  });
});
