import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
const sql=readFileSync("neon/migrations/20261214_zzzzzzzzz_mixed_management_v203.sql","utf8");
describe("V203 — gestão alternável explicitamente autorizada",()=>{
 it("preserva o perfil original até a escolha e nega autoautorização",()=>{
  expect(sql).toContain("management_authorized boolean NOT NULL DEFAULT false");
  expect(sql).toContain("actor.id=p");
  expect(sql).toContain("actor.role<>'prefeitura_admin'");
  expect(sql).toContain("AND NOT link.management_authorized");
  expect(sql).toContain("role_code=actor.role");
 });
 it("mantém somente um papel efetivo e restaura a lotação operacional",()=>{
  expect(sql).toContain("role_id<>supervisor_id AND is_active");
  expect(sql).toContain("base_role=excluded.base_role");
  expect(sql).toContain("PERFORM public._apply_staff_context_v1");
  expect(sql).toContain("leadership_restore_management_v203");
  expect(sql).toContain("NEW.management_authorized:=false");
  expect(sql).toContain("REVOKE ALL ON FUNCTION private.enter_mixed_management_v203");
 });
 it("reutiliza a confirmação do banco nos dois menus e separa gestão de assinatura",()=>{
  const summary=readFileSync("src/components/platform/MunicipalLeadershipSummary.tsx","utf8");
  const switcher=readFileSync("src/components/platform/MunicipalDepartmentSwitcher.tsx","utf8");
  const editor=readFileSync("src/components/platform/MunicipalDepartmentLeadershipEditor.tsx","utf8");
  expect(summary).toContain("row.canManage");
  expect(summary).toContain("refreshRemoteStore(null,assignment,confirm)");
  expect(switcher).toContain('session.role === "prefeitura_supervisor"');
  expect(switcher).toContain("confirmAssignment");
  expect(editor).toContain('db.rpc("set_municipal_leadership_management_v203"');
  expect(editor).toContain('db.rpc("set_municipal_leadership_urbanism_v200"');
 });
});
