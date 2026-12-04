import {describe,it,expect,vi} from "vitest";
import {callMunicipalRpc,isMunicipalSchemaCacheError,municipalRpcMessage} from "@/lib/municipalRpcRecovery";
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
