import {describe,it,expect,vi} from "vitest";
import {readFileSync} from "node:fs";
import {callMunicipalRpc,municipalRpcMessage} from "@/lib/municipalRpcRecovery";
describe("Canal fiscal V55 — contrato estável",()=>{
 it("usa o mesmo RPC já publicado para lista e transporte dos anexos",()=>{
  const page=readFileSync("src/pages/saas/CitizenFiscalChannelPage.tsx","utf8");
  const api=readFileSync("server/api/r2-citizen-fiscal.ts","utf8");
  const migration=readFileSync("neon/migrations/20261203_zzzzzzzzzzz_citizen_fiscal_cache_v55.sql","utf8");
  expect(page).toContain('rpc<{rows:FiscalAttachment[]}>("attachment_list",{caseId:id})');
  expect(page).not.toContain('backendClient?.rpc("citizen_fiscal_attachment_v53"');
  expect(api).toContain('callDataApiRpc<T>(req,"citizen_fiscal_channel_v46",{m,a:"attachment_"+a');
  expect(migration).toContain("RETURN public.citizen_fiscal_attachment_v53(m,substring(a from 12),payload)");
  expect(page).toContain("Consulta pendente");
 });
 it("repete exclusivamente a consulta com cache desatualizado, nunca o registro",async()=>{
  const error={code:"PGRST202",message:"Could not find the function public.citizen_fiscal_attachment_v53 without parameters in the schema cache"};
  const read=vi.fn().mockResolvedValueOnce({data:null,error}).mockResolvedValueOnce({data:{rows:[]},error:null});
  const wait=vi.fn().mockResolvedValue(undefined);
  expect(await callMunicipalRpc("citizen_fiscal_channel_v46","attachment_list",read,wait)).toEqual({data:{rows:[]},error:null});
  expect(read).toHaveBeenCalledTimes(2);
  const write=vi.fn().mockResolvedValue({data:null,error});
  await callMunicipalRpc("citizen_fiscal_channel_v46","attachment_register",write,wait);
  expect(write).toHaveBeenCalledTimes(1);
  expect(municipalRpcMessage(error,"Falha")).not.toContain("schema cache");
 });
});
