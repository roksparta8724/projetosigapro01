import {describe,it,expect,vi} from "vitest";
import {callMunicipalRpc,isMunicipalSchemaCacheError,municipalRpcMessage,readLicenseWorkspace} from "@/lib/municipalRpcRecovery";
const stale={data:null,error:{code:"PGRST202",message:"Could not find the function in the schema cache"}};
const ok={data:{mode:"externo"},error:null};
describe("Recuperação segura da API municipal",()=>{
 it("recupera leitura após cache desatualizado",async()=>{const rpc=vi.fn().mockResolvedValueOnce(stale).mockResolvedValueOnce(ok);const wait=vi.fn().mockResolvedValue(undefined);expect(await callMunicipalRpc("municipal_service_v1","context",rpc,wait)).toEqual(ok);expect(rpc).toHaveBeenCalledTimes(2);expect(wait).toHaveBeenCalledWith(350);});
 it.each(["create","submit","register","complete","set_predial_policy","update_draft"])("não repete gravação %s",async action=>{const rpc=vi.fn().mockResolvedValue(stale);await callMunicipalRpc("municipal_service_v1",action,rpc);expect(rpc).toHaveBeenCalledOnce();});
 it("não repete autorização negada",async()=>{const rpc=vi.fn().mockResolvedValue({data:null,error:{code:"42501"}});await callMunicipalRpc("municipal_service_v1","context",rpc);expect(rpc).toHaveBeenCalledOnce();});
 it("limita tentativas e não expõe mensagem técnica de cache",async()=>{const rpc=vi.fn().mockResolvedValue(stale);await callMunicipalRpc("municipal_service_v1","list",rpc,async()=>{});expect(rpc).toHaveBeenCalledTimes(3);expect(isMunicipalSchemaCacheError(stale.error)).toBe(true);expect(municipalRpcMessage(stale.error,"erro")).not.toContain("schema cache");});
 it("não repete uma exceção de transporte",async()=>{const rpc=vi.fn().mockRejectedValue(Error("network"));await expect(callMunicipalRpc("municipal_service_v1","context",rpc)).rejects.toThrow("network");expect(rpc).toHaveBeenCalledOnce();});
});

describe("Recuperação do expediente sem repetir gravações",()=>{
 const offline={data:null,error:{code:"",message:"TypeError: Failed to fetch"}};
 it("recupera a leitura quando a conexão volta",async()=>{
  const rpc=vi.fn().mockResolvedValueOnce(offline).mockResolvedValueOnce(ok);
  const wait=vi.fn().mockResolvedValue(undefined);
  expect(await callMunicipalRpc("municipal_communication_thread_v1","detail",rpc,wait)).toEqual(ok);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(wait).toHaveBeenCalledWith(350);
 });
 it("limita falhas de rede e traduz o erro",async()=>{
  const rpc=vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const result=await callMunicipalRpc("municipal_communication_attachment_v1","read",rpc,async()=>{});
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(result.data).toBeNull();
  expect(municipalRpcMessage(result.error,"erro")).not.toContain("Failed to fetch");
 });
 it("não repete uma manifestação nem uma falha de permissão",async()=>{
  const reply=vi.fn().mockResolvedValue(offline);
  await callMunicipalRpc("municipal_communication_thread_v1","reply",reply);
  expect(reply).toHaveBeenCalledOnce();
  const denied=vi.fn().mockResolvedValue({data:null,error:{code:"42501",message:"permission denied"}});
  await callMunicipalRpc("municipal_communication_thread_v1","detail",denied);
  expect(denied).toHaveBeenCalledOnce();
 });
});

describe("V139 — recuperação da consulta inicial de Alvarás",()=>{
 it("usa uma única chamada quando a API atual está disponível",async()=>{
  const data={context:{mode:"fiscal"},list:{rows:[],hasMore:false}};
  const combined=vi.fn().mockResolvedValue({data,error:null}),context=vi.fn(),list=vi.fn();
  expect(await readLicenseWorkspace(combined,context,list)).toEqual({data,error:null});
  expect(combined).toHaveBeenCalledOnce();expect(context).not.toHaveBeenCalled();expect(list).not.toHaveBeenCalled();
 });
 it("recupera somente o cache ausente sem pintar fila intermediária",async()=>{
  const context=vi.fn().mockResolvedValue({data:{mode:"protocolo"},error:null});
  const list=vi.fn().mockResolvedValue({data:{rows:[],hasMore:false},error:null});
  expect(await readLicenseWorkspace(vi.fn().mockResolvedValue(stale),context,list)).toEqual({data:{context:{mode:"protocolo"},list:{rows:[],hasMore:false}},error:null});
  expect(context).toHaveBeenCalledOnce();expect(list).toHaveBeenCalledOnce();
 });
 it("perfil de consulta nunca carrega fila",async()=>{
  const list=vi.fn();const data={mode:"consulta",catalog:[]};
  expect(await readLicenseWorkspace(vi.fn().mockResolvedValue(stale),vi.fn().mockResolvedValue({data,error:null}),list)).toEqual({data:{context:data,list:null},error:null});
  expect(list).not.toHaveBeenCalled();
 });
 it("não tenta contornar acesso negado, no endpoint novo ou antigo",async()=>{
  const denied={data:null,error:{code:"42501",message:"permission denied"}};
  const context=vi.fn().mockResolvedValue(denied),list=vi.fn();
  expect(await readLicenseWorkspace(vi.fn().mockResolvedValue(denied),context,list)).toEqual(denied);
  expect(context).not.toHaveBeenCalled();
  expect(await readLicenseWorkspace(vi.fn().mockResolvedValue(stale),context,list)).toEqual(denied);
  expect(list).not.toHaveBeenCalled();
 });
 it("não apresenta dados fictícios quando a fila falha",async()=>{
  const denied={data:null,error:{code:"42501",message:"permission denied"}};
  expect(await readLicenseWorkspace(vi.fn().mockResolvedValue(stale),vi.fn().mockResolvedValue(ok),vi.fn().mockResolvedValue(denied))).toEqual(denied);
 });
});

describe("V245 — leituras municipais",()=>{
 it.each([["municipal_fee_settings_v244","read"],["municipal_registry_ingest_v43","property_detail"],["municipal_reurb_v157","list"],["municipal_license_v97","context"],["municipal_service_v1","detail"]])("recupera %s após falha transitória",async(fn,action)=>{
  const rpc=vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(ok);
  expect(await callMunicipalRpc(fn,action,rpc,async()=>{})).toEqual(ok);
  expect(rpc).toHaveBeenCalledTimes(2);
 });
 it("não repete gravação financeira nem consulta negada",async()=>{
  const save=vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  await expect(callMunicipalRpc("municipal_fee_settings_v244","save",save)).rejects.toThrow();
  expect(save).toHaveBeenCalledOnce();
  const denied=vi.fn().mockResolvedValue({data:null,error:{code:"42501",message:"permission denied"}});
  await callMunicipalRpc("municipal_fee_settings_v244","read",denied);
  expect(denied).toHaveBeenCalledOnce();
 });
});
