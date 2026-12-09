import {describe,it,expect,vi} from "vitest";
import {readFileSync} from "node:fs";
import {reurbStages,reurbDocumentLabels,reurbRequiredFor,reurbModality,reurbMoney} from "@/lib/municipalReurb";
import {isMunicipalHousingDepartment,getSessionLandingPath,canAccessMunicipalArea,type SessionUser} from "@/lib/platform";
import {verifyLoginLandingAccess,type LoginAccessRpc} from "@/lib/loginLandingAccess";
const read=(path:string)=>readFileSync(path,"utf8");
const sql=read("neon/migrations/20261208_zzzzzzzzzzzz_reurb_workspace_v157.sql"),ui=read("src/pages/saas/MunicipalReurbPage.tsx");
describe("Habitação e REURB — fluxo próprio, fases e segregação",()=>{
 it.each(["HAB","Habitação","Habitação e Regularização Fundiária","Administração / HAB — Habitação e Regularização Fundiária"])("seleciona Habitação em %s",department=>{
  const session={id:"qa",role:"setor_intersetorial",department,title:"Cargo anterior",accessLevel:2} as SessionUser;
  expect(isMunicipalHousingDepartment(department)).toBe(true);
  expect(getSessionLandingPath(session)).toBe("/prefeitura/habitacao");
  for(const area of ["protocolos","analise","financeiro"] as const)expect(canAccessMunicipalArea(session,area)).toBe(false);
 });
 it("login valida o módulo técnico da lotação confirmada e não o de protocolo",async()=>{
  const rpc=vi.fn<LoginAccessRpc>().mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:null,error:null});
  expect(await verifyLoginLandingAccess("setor_intersetorial","49dac0b6-6352-4744-9aab-9ff91c59d970",rpc,async()=>({isTi:false,allowed:true,housing:true}))).toEqual({ok:true,path:"/prefeitura/habitacao"});
  expect(rpc).toHaveBeenLastCalledWith("assert_municipality_entitlement_v1",{_municipality_id:"49dac0b6-6352-4744-9aab-9ff91c59d970",_capability:"module:Analise tecnica",_increment:0});
 });
 it("mantém as fases separadas e exige os documentos da etapa",()=>{
  expect(reurbStages).toEqual(["requerimento","processamento","projeto","saneamento","decisao","aprovado","crf","registrado"]);
  for(const phase of ["rascunho",...reurbStages])for(const kind of reurbRequiredFor(phase))expect(reurbDocumentLabels[kind]).toBeTruthy();
  expect(reurbRequiredFor("rascunho")).toEqual(["identificacao","requerimento"]);
  expect(reurbRequiredFor("aprovado")).toContain("crf");
  expect(reurbRequiredFor("crf")).toContain("registro_cartorio");
  expect(reurbModality("S")).toBe("REURB-S");expect(reurbModality("E")).toBe("REURB-E");
  expect(reurbMoney(123)).toMatch(/1,23/);
 });
 it("requer vínculo ativo, competência, autor distinto e tabelas privadas",()=>{
  for(const rule of ["public.has_tenant_access(m)","p.id=pol.authority_id","is_authority AND NOT is_author","mode='financeiro' AND NOT is_author","ENABLE ROW LEVEL SECURITY","FROM PUBLIC,anonymous,authenticated","c.author_id=p.id","municipality_id=m FOR UPDATE","GRANT EXECUTE ON FUNCTION public.municipal_reurb_v157(uuid,text,jsonb) TO authenticated"])expect(sql).toContain(rule);
  expect(sql).not.toMatch(/UPDATE public\.(?:processes|municipal_service_requests|municipal_license_requests_v97|payment_guides|profiles)\b/);
 });
 it("reutiliza a sequência oficial e congela valor apenas após classificação E com base municipal",()=>{
  expect(sql).toContain("public.next_tenant_protocol_number(m,coalesce(prefix,'PM')");
  expect(sql).toContain("payload->>'modality'='E' AND pol.charge_specific");
  expect(sql).toContain("CHECK(modality IS DISTINCT FROM 'S' OR fee_state='not_due')");
  expect(sql).toContain("fee_state='documented_payment'");
  expect(sql).toContain("c.fee_state NOT IN('not_due','documented_payment')");
  expect(sql).toContain("reurb_v157_proof_once");
  expect(sql).not.toContain("'bank_confirmed'");
 });
 it("não confunde CRF expedida, prenotação e registro; não gera assinatura fictícia",()=>{
  expect(sql).toContain("required_docs:=ARRAY['crf']||CASE WHEN c.title_instrument IN");
  expect(sql).toContain("required_docs:=ARRAY['registro_cartorio'];target_phase:='registrado'");
  expect(sql).toContain("registry_date=(payload->>'registryDate')::date");
  expect(ui).toContain("A anexação não constitui assinatura eletrônica");
 });
 it("usa URLs de detalhe, fila compartilhada, atualização silenciosa e bloqueio em falha",()=>{
  expect(ui).toContain('params.get("id")');
  expect(ui).toContain('useScopedSilentResource');
  expect(ui).toContain('MunicipalRecordRegistry');
  expect(ui).toContain('preventScrollReset:true');
  expect(ui).toContain('!!detailResource.error');
  expect(ui).toContain('canRetainMunicipalQueue');
  expect(ui).not.toMatch(/animate-pulse|animate-in|setInterval\(/);
  const css=read("src/pages/saas/municipal-reurb-v157.css");expect(css).toContain("animation:none!important");expect(css).not.toContain("@keyframes");
 });
 it("separa a página externa e a municipal, ambas com proteção de perfil",()=>{
  const app=read("src/App.tsx");expect(app).toContain('path="/prefeitura/habitacao" element={<PermissionRoute');expect(app).toContain('path="/externo/habitacao" element={<PermissionRoute');
  expect(ui).toContain('transferMunicipalServicePdf(m,id,"upload",file,kind,"reurb")');
 });
});

it("congela o checklist local e condiciona estudos e titulação à decisão humana",()=>{for(const rule of ["intake_required","classification_required","pol.intake_extra","pol.require_committee","parecer_comite","foto_aerea","jsonb_typeof(conditions->'risk')","jsonb_typeof(conditions->'environment')","jsonb_typeof(conditions->'infrastructure')","title_instrument","dk=ANY(upload_kinds)","'allowedUploadKinds',upload_kinds"])expect(sql).toContain(rule);expect(ui).toContain("detail.allowedUploadKinds.includes(k)");expect(ui).toContain("Não aplicável, justificar");});

it("prepara a unidade inexistente pelo cadastro institucional sem criar servidores ou presumir hierarquia",()=>{expect(sql).toContain("a='create_unit'");expect(sql).toContain("public.upsert_municipal_department_v1(m,NULL,'Habitação e Regularização Fundiária','HAB'");expect(sql).toContain("Cadastro institucional restrito");expect(ui).toContain("HousingUnitSetup");expect(ui).toContain("Confirmo a posição no organograma municipal");});

import {validateMunicipalPdfBatch} from "@/lib/municipalServiceQueue";
it("permite checklist REURB completo sem alterar limite dos demais módulos",()=>{const doc={name:"qa.pdf",size:128};expect(validateMunicipalPdfBatch([doc],20)).toContain("20 PDFs");expect(validateMunicipalPdfBatch([doc],25,60)).toBeNull();expect(validateMunicipalPdfBatch([doc],59,60)).toBeNull();expect(validateMunicipalPdfBatch([doc],60,60)).toContain("60 PDFs");expect(validateMunicipalPdfBatch([{...doc,size:3000001}],0,60)).toBeTruthy();const migration=read("neon/migrations/20261209_reurb_document_limit_v157.sql");expect(migration).toContain("WHERE case_id=c.id)>=60");expect(ui).toContain("validateMunicipalPdfBatch(files,detail.attachments.length,60)");});
