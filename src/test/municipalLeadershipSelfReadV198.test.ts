import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const read=(path:string)=>readFileSync(path,"utf8");
describe("V198 — cargos institucionais no acesso do servidor",()=>{
 it("permite leitura própria e mantém a escrita administrativa",()=>{
  const migration=read("neon/migrations/20261214_zzzzzz_leadership_self_read_v198.sql");
  expect(migration).toContain("actor.id IS DISTINCT FROM p");
  expect(migration).toContain("actor.municipality_id IS DISTINCT FROM m");
  expect(migration).toContain("public.has_tenant_access(m)");
  expect(migration).not.toMatch(/UPDATE public\.profiles|set_municipal_department_leadership_v191\(/);
 });
 it("mostra os cargos em ambos os menus sem modificar o perfil operacional",()=>{
  const frame=read("src/components/platform/PortalFrame.tsx");
  expect(frame).toContain("useOwnMunicipalLeadership");
  expect(frame.match(/<MunicipalLeadershipSummary result=\{ownLeadership\}/g)).toHaveLength(2);
  const component=read("src/components/platform/MunicipalLeadershipSummary.tsx");
  expect(component).toContain('db.rpc("list_municipal_department_leadership_v191",{m,p})');
  expect(component).toContain("item.municipalityId!==m||item.profileId!==p");
  expect(component).toContain("filter(item=>item.isActive)");
  expect(component).toContain("sigapro:municipal-leadership:revision:");
  expect(component).not.toContain("activateRemoteMunicipalStaffAssignment");
 });
});
