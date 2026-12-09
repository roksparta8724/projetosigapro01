import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {commercialScopeRows,planScopeStatus,toggleMunicipalModule,MUNICIPAL_SCOPE_VERSION,DOCUMENTAL_SCOPE} from "@/lib/municipalPlanScope";
describe("Licenciamento municipal V158",()=>{
 it("does not infer licensing from a plan name or advertise an unconfigured scope",()=>{
  expect(planScopeStatus({modulesIncluded:["Financeiro"]},"Financeiro")).toBe("A configurar");
  expect(planScopeStatus({modulesIncluded:[MUNICIPAL_SCOPE_VERSION]},"Financeiro")).toBe("Não incluído");
 });
 it("uses persisted modules and always excludes documentary management",()=>{
  const plans=[{modulesIncluded:[MUNICIPAL_SCOPE_VERSION,"Protocolo digital"]},{modulesIncluded:[MUNICIPAL_SCOPE_VERSION,"Protocolo digital","Habitação e REURB",DOCUMENTAL_SCOPE]}];
  const rows=commercialScopeRows(plans);
  expect(rows.find(row=>row.key==="Habitação e REURB")?.values).toEqual(["Não incluído","Incluído"]);
  expect(rows.find(row=>row.key===DOCUMENTAL_SCOPE)?.values).toEqual(["Não incluído","Não incluído"]);
 });
 it("preserves unrelated grants and prevents adding Documental to a Municipal plan",()=>{
  const initial=["Protocolo digital","Configurações","Financeiro"];
  const updated=toggleMunicipalModule(initial,"Habitação e REURB",true);
  expect(updated).toEqual([...initial,"Habitação e REURB",MUNICIPAL_SCOPE_VERSION]);
  expect(toggleMunicipalModule(updated,DOCUMENTAL_SCOPE,true)).toEqual(updated);
  expect(toggleMunicipalModule(updated,"Habitação e REURB",false)).not.toContain("Habitação e REURB");
 });
 it("shares the same rows between screen and PDF; scope is enforced at database writes",()=>{
  const read=(path:string)=>readFileSync(path,"utf8");
  expect(read("src/lib/commercialPdf.ts")).toContain("commercialScopeRows(group)");
  expect(read("src/components/platform/MunicipalPlanComparison.tsx")).toContain("commercialScopeRows(plans)");
  const migration=read("neon/migrations/20261209_zz_municipal_product_scope_v158.sql");
  expect(migration).toContain("assert_municipality_entitlement_v1(NEW.municipality_id");
  expect(migration).toContain("trg_municipal_product_scope_replies_v158");
  expect(migration).toContain("coalesce(p.municipality_id,p.tenant_id)=NEW.municipality_id");
  expect(migration).not.toMatch(/DELETE\s+FROM\s+public\./i);
 });
});
