import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
const read=(p:string)=>readFileSync(p,"utf8");
describe("V200 — gestão real por unidade e competência separada",()=>{
 it("utiliza perfil de gestão já autorizado e vínculo ativo do próprio servidor",()=>{
  const sql=read("neon/migrations/20261214_zzzzzzz_leadership_operational_v200.sql");
  const activate=sql.split("CREATE OR REPLACE FUNCTION public.activate_municipal_leadership_context_v200")[1];
  expect(activate).toContain("actor.role<>'prefeitura_supervisor'");
  expect(activate).toContain("profile_id=actor.id AND municipality_id=actor.municipality_id AND is_active");
  expect(activate).toContain("unit_type='secretaria'");
  expect(activate).toContain("role='prefeitura_supervisor'");
  expect(activate).not.toContain("SET role=");
  expect(activate).toContain("base_department_id");
  expect(sql).toContain("c.designation_id");
  expect(sql).toContain("a.id=coalesce(");
  expect(sql).toContain("leadership_revocation_v200");
  expect(sql).toContain("leadership_unit_change_v200");
  expect(sql).toContain("REVOKE ALL ON FUNCTION public.activate_municipal_leadership_context_v200(uuid) FROM PUBLIC,anonymous");
 });
 it("somente competência expressa na unidade atual autoriza a função urbanística nova",()=>{
  const sql=read("neon/migrations/20261214_zzzzzzz_leadership_operational_v200.sql");
  expect(sql).toContain("ADD COLUMN IF NOT EXISTS urbanism_authorized boolean NOT NULL DEFAULT false");
  expect(sql).toContain("a.is_active AND a.urbanism_authorized AND d.is_active");
  expect(sql).toContain("p.department_id=d.id");
  expect(sql).toContain("private.is_urbanism_leadership_unit_v200");
  expect(sql).toContain("actor.role<>'prefeitura_admin'");
  expect(sql).toContain("SET is_active=false,urbanism_authorized=false");
  expect(sql).toContain("THEN RETURN NULL; END IF;");
 });
 it("permite selecionar o cargo confirmado, sem promover a conta na interface",()=>{
  const summary=read("src/components/platform/MunicipalLeadershipSummary.tsx");
  expect(summary).toContain('session.role==="prefeitura_supervisor"');
  expect(summary).toContain('client.rpc("activate_municipal_leadership_context_v200"');
  expect(summary).toContain("row.profileId!==session.id");
  expect(summary).toContain("row.municipalityId!==municipalityId");
  expect(summary).toContain("item.canManage&&item.isCurrent");
  expect(summary).toContain("refreshRemoteStore(null,assignment,confirm)");
  expect(summary).toContain("finishMunicipalContextTransition");
  const editor=read("src/components/platform/MunicipalDepartmentLeadershipEditor.tsx");
  expect(editor).toContain("Configurar gestão");
  expect(editor).toContain("Competência de Urbanismo");
  expect(editor).toContain('db.rpc("set_municipal_leadership_urbanism_v200"');
  const admin=read("src/pages/saas/TenantAdminPage.tsx");
  expect(admin).toContain("onConfigureManager={canManageAccount(user)");
  expect(admin).toContain('role:"prefeitura_supervisor",profileLabel:');
 });
});
