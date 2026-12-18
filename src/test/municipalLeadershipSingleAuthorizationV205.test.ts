import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
describe("V205 — autorização administrativa única",()=>{
 it("faz a designação conceder gestão no mesmo ato, sem assinatura automática",()=>{
 const sql=readFileSync("neon/migrations/20261214_zzzzzzzzzz_leadership_single_authorization_v205.sql","utf8");
 expect(sql).toContain("PERFORM public.set_municipal_leadership_management_v203(m,p,changed,true)");
 expect(sql).toContain("actor.id=p");
 expect(sql).toContain("last_grant.event='grant'");
 expect(sql).toContain("administrator.role='prefeitura_admin'");
 expect(sql).toContain("NOT EXISTS(SELECT 1 FROM private.municipal_leadership_management_audit_v203");
 expect(sql).not.toContain("urbanism_authorized=true");
 });
});
