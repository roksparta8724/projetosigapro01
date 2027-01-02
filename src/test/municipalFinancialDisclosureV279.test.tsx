// @vitest-environment jsdom
import {act,renderHook,waitFor} from "@testing-library/react";
import {describe,expect,it,vi,beforeEach} from "vitest";
import {readFileSync} from "node:fs";
import type {SessionUser} from "@/lib/platform";
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc}}));
import {useMunicipalFinancialDisclosure} from "@/hooks/useMunicipalFinancialDisclosure";
const session=(role:SessionUser["role"],department="Fiscalização",municipalityId="m1"):SessionUser=>({id:"qa",name:"QA",email:"qa@example.invalid",role,department,municipalityId,title:"Diretor",accessLevel:3,accountStatus:"active"});
describe("V279 — sigilo financeiro institucional",()=>{
 beforeEach(()=>rpc.mockReset());
 it.each(["fiscal","prefeitura_admin","master_admin","profissional_externo"] as const)("não consulta nem libera totais no perfil %s, mesmo com título de diretor",async role=>{
  const {result}=renderHook(()=>useMunicipalFinancialDisclosure(session(role)));
  expect(result.current.allowed).toBe(false);
  expect(rpc).not.toHaveBeenCalled();
 });
 it("nega enquanto o servidor não confirma e libera apenas a resposta booleana verdadeira",async()=>{
  let resolve!:(value:unknown)=>void;
  rpc.mockReturnValue(new Promise(r=>{resolve=r;}));
  const {result}=renderHook(()=>useMunicipalFinancialDisclosure(session("prefeitura_supervisor","Diretoria")));
  expect(result.current.allowed).toBe(false);
  await act(async()=>resolve({data:true,error:null}));
  await waitFor(()=>expect(result.current.allowed).toBe(true));
  expect(rpc).toHaveBeenCalledWith("municipal_financial_dashboard_access_v279",{_municipality_id:"m1"});
 });
 it("bloqueia ao trocar unidade ou município, sem reutilizar a autorização anterior",async()=>{
  rpc.mockResolvedValueOnce({data:true,error:null}).mockResolvedValue({data:false,error:null});
  const {result,rerender}=renderHook(({user})=>useMunicipalFinancialDisclosure(user),{initialProps:{user:session("financeiro","Tesouraria")}});
  await waitFor(()=>expect(result.current.allowed).toBe(true));
  rerender({user:session("financeiro","Tributos","m2")});
  expect(result.current.allowed).toBe(false);
  await waitFor(()=>expect(result.current.loading).toBe(false));
  expect(result.current.allowed).toBe(false);
 });
 it("não confia em respostas malformadas ou falha de consulta",async()=>{
  rpc.mockResolvedValue({data:{allowed:true},error:null});
  const {result}=renderHook(()=>useMunicipalFinancialDisclosure(session("setor_intersetorial","Contabilidade")));
  await waitFor(()=>expect(result.current.error).toBeTruthy());
  expect(result.current.allowed).toBe(false);
 });
 it("protege aba, URL direta, cálculo institucional, leitura operacional e PDF original",()=>{
  const dash=readFileSync("src/pages/saas/DashboardHomePage.tsx","utf8");
  const backend=readFileSync("src/integrations/backend/platformImpl.ts","utf8");
  const sql=readFileSync("neon/migrations/20261230_v279_financial_dashboard_scope.sql","utf8");
  const raw=readFileSync("neon/migrations/20261230_zz_v279_financial_raw_guide_guard.sql","utf8");
  expect(dash).toContain("financeRequested && !canViewFinance");
  expect(dash).toContain("section === \"financeiro\" && canViewFinance");
  expect(dash).toContain("canViewFinance ? processGuideRows");
  expect(backend.match(/from\("payment_guides_operational_v279"\)/g)).toHaveLength(2);
  expect(sql).toContain("a.is_active AND a.kind IN ('diretoria','secretaria')");
  expect(sql).toContain("d.id=p.department_id");
  expect(sql).toContain("NOT a.allowed AS amount_restricted");
  expect(sql).toContain("security_barrier=true");
  const masked=sql.slice(sql.indexOf("ELSE jsonb_build_object("),sql.indexOf("END)).*,"));
  expect(masked).not.toMatch(/'amount'|'pix_code'|'barcode'|'bank_reference'|'document_snapshot'/);
  expect(raw).toContain("AS RESTRICTIVE FOR SELECT TO authenticated");
  expect(raw).toContain("IF NOT public.can_read_payment_guide_amount_v279");
 });
});
