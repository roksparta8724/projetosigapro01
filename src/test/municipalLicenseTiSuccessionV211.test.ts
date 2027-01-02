import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {callMunicipalRpc} from "@/lib/municipalRpcRecovery";
const sql=readFileSync("neon/migrations/20261214_zzzzzzzzzzzzz_license_ti_succession_v211.sql","utf8");
const ui=readFileSync("src/pages/saas/MunicipalLicensesPage.tsx","utf8");
const client=readFileSync("src/integrations/backend/platformImpl.ts","utf8");
describe("V211 — sucessão após gestão de quadro autorizada",()=>{
 it("reutiliza o TI delegado sem conceder poder emissor",()=>{
  expect(sql).toContain("public.municipal_ti_support_v1(m,actor)");
  expect(sql).toContain("public.municipal_ti_shared_grant_v1(m,'servidores',true)");
  expect(sql).toContain("public.municipal_ti_shared_target_v1(NEW.municipality_id,NEW.id)");
  expect(sql).toContain("NEW.blocked_by_profile_id IS DISTINCT FROM actor.id");
  expect(sql).toContain("REVOKE ALL ON FUNCTION private.reconcile_license_succession_v210");
  expect(sql).not.toContain("GRANT EXECUTE");
  expect(sql).toContain("c IS DISTINCT FROM r.author_id AND c IS DISTINCT FROM r.reviewer_id");
 });
 it("mantém a auditoria do perfil Neon sem gravar um UUID legado inexistente",()=>{
  expect(sql).toContain("JOIN auth.users legacy ON legacy.id=p2.user_id");
  expect(sql).toContain("blocked_by_profile_id=_blocked_by_profile_id");
 });
 it("registra referência sanitizada sem expor conteúdo do expediente",()=>{
  expect(client).toContain('console.warn("[SIGAPRO][Urbanismo] list_license_succession_queue_v210",{code})');
  expect(ui).toContain("Referência: {successionError}");
 });
 it("repete apenas leitura quando o catálogo REST está desatualizado",async()=>{
  let calls=0;const result=await callMunicipalRpc("list_license_succession_queue_v210","list",async()=>++calls===1?{data:null,error:{code:"PGRST202"}}:{data:{authorized:true,rows:[],total:0},error:null},async()=>{});
  expect(calls).toBe(2);expect(result.error).toBeNull();
  calls=0;await callMunicipalRpc("list_license_succession_queue_v210","list",async()=>{calls++;return {data:null,error:{code:"42501"}}},async()=>{});
  expect(calls).toBe(1);
 });
});
