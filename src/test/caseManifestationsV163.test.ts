import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const read=(path:string)=>readFileSync(path,"utf8");
describe("Comunicação assinada vinculada V163",()=>{
 it("usa as autorizações nativas de todos os expedientes, sem criar processos de projeto",()=>{
  const sql=read("neon/migrations/20261209_zzzzz_case_manifestation_v163.sql");
  for(const rpc of ["municipal_service_v1","municipal_license_v97","municipal_reurb_v157"])expect(sql).toContain("public."+rpc+"(m,'detail'");
  expect(sql).toContain("src#>>'{request,municipality_id}' IS DISTINCT FROM m::text");
  expect(sql).toContain("protocol IS NULL");
  expect(sql).not.toMatch(/INSERT\s+INTO\s+public\.processes/i);
 });
 it("exige prova do servidor e reautenticação recente; restringe leitura e gravação",()=>{
  const sql=read("neon/migrations/20261209_zzzzz_case_manifestation_v163.sql");
  for(const part of ["ENABLE ROW LEVEL SECURITY","FROM PUBLIC,authenticated,anonymous","module:Assinatura","module:Comunicação vinculada","serverSecret","public.current_auth_subject()",">120","UNIQUE(municipality_id,case_module,case_id,actor_id,client_key)","sha256(convert_to(snap::text"])expect(sql).toContain(part);
  expect(sql).not.toMatch(/UPDATE\s+private\.municipal_case_manifestation_v163|DELETE\s+FROM\s+private\.municipal_case_manifestation_v163/i);
  const api=read("api/e-sign-artifact.ts");
  const part=api.slice(api.indexOf('get("action")==="municipal-case-manifestation"'),api.indexOf('get("action")==="municipal-license"'));
  expect(part).toContain("reauthenticateWithPassword(c.email,password)");
  expect(part).toContain("confirmed.identity.id!==c.auth_subject");
  expect(part).toContain('detail.payload?.canSign!==true');
  expect(part).toContain('a:"sign"');
 });
 it("mantém a interface restrita ao expediente oficial e não declara assinatura ICP",()=>{
  for(const [path,module] of [["MunicipalServicesPage.tsx","servicos"],["MunicipalLicensesPage.tsx","licencas"],["MunicipalReurbPage.tsx","reurb"]]){
   const source=read("src/pages/saas/"+path);
   expect(source).toContain('module="'+module+'"');
   expect(source).toContain("<CaseManifestations");
  }
  const source=read("src/components/platform/CaseManifestations.tsx");
  expect(source).toContain("<InstitutionalSignatureFields");
  const fields=read("src/components/platform/InstitutionalSignatureFields.tsx");
  expect(fields).toContain('type="password"');
  expect(fields).toContain('autoComplete="current-password"');
  expect(fields).toContain('checked={consent}');
  expect(source).toContain("key.current||=crypto.randomUUID()");
  expect(source).toContain("Não constitui PDF com assinatura ICP-Brasil incorporada");
 });
});

describe("Escopo da IA externa V165",()=>{
 it("confere contrato no servidor antes da leitura externa, preservando leitura local",()=>{
  const api=read("server/ai-project-extract.ts");
  expect(api).toContain('"municipality_plan_entitlements_v1"');
  expect(api).toContain('modules.includes("analise urbanistica com ia")');
  expect(api).toContain('!nativeTextRequested&&!await externalUrbanAiLicensed(req,tenant)');
  expect(api.indexOf('code:"AI_PLAN_SCOPE"')).toBeLessThan(api.indexOf("const pdf=await pdfBytes"));
 });
});
