import {fireEvent,render,screen} from "@testing-library/react";
import {describe,expect,it,vi} from "vitest";
import {LicenseUnitPermissions,type LicenseUnitPermission} from "@/components/platform/LicenseUnitPermissions";
import {readFileSync} from "node:fs";
const unit:LicenseUnitPermission={departmentId:"fisc",departmentName:"Fiscalização",canConsult:false,authorityId:null,legalBasis:null,updatedAt:null,authorityEligible:false,candidates:[{id:"fiscal-1",name:"Fiscal designado"}]};
describe("V276 — permissões por unidade",()=>{
 it("permite consulta independente sem designação de emissão",()=>{
  const save=vi.fn();render(<LicenseUnitPermissions units={[unit]} busy={false} onSave={save}/>);
  fireEvent.change(screen.getByLabelText("Unidade municipal"),{target:{value:"fisc"}});
  fireEvent.click(screen.getByLabelText("Consultar alvarás publicados"));fireEvent.change(screen.getByLabelText("Fundamento da autorização ou revogação"),{target:{value:"Ato municipal de consulta"}});
  fireEvent.click(screen.getByRole("button",{name:"Salvar permissões da unidade"}));
  expect(save).toHaveBeenCalledWith({departmentId:"fisc",canConsult:true,authorityId:null,legalBasis:"Ato municipal de consulta",expectedUpdatedAt:null});
 });
 it("exige servidor e fundamento para autorizar emissão",()=>{
  const save=vi.fn();render(<LicenseUnitPermissions units={[unit]} busy={false} onSave={save}/>);
  fireEvent.change(screen.getByLabelText("Unidade municipal"),{target:{value:"fisc"}});
  fireEvent.click(screen.getByLabelText("Autorizar decisão e emissão de alvarás"));
  fireEvent.change(screen.getByLabelText("Fundamento da autorização ou revogação"),{target:{value:"Designação administrativa"}});
  const button=screen.getByRole("button",{name:"Salvar permissões da unidade"});expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Servidor designado"),{target:{value:"fiscal-1"}});expect(button).toBeEnabled();fireEvent.click(button);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({authorityId:"fiscal-1",canConsult:false}));
 });
 it("revoga emissão sem alterar consulta ou apagar designação histórica",()=>{
  const save=vi.fn();render(<LicenseUnitPermissions units={[{...unit,authorityId:"fiscal-1",canConsult:true,legalBasis:"Ato anterior",updatedAt:"2026-12-29T12:00:00Z",authorityEligible:true}]} busy={false} onSave={save}/>);
  fireEvent.change(screen.getByLabelText("Unidade municipal"),{target:{value:"fisc"}});
  fireEvent.click(screen.getByLabelText("Autorizar decisão e emissão de alvarás"));
  fireEvent.change(screen.getByLabelText("Fundamento da autorização ou revogação"),{target:{value:"Revogação administrativa"}});
  fireEvent.click(screen.getByRole("button",{name:"Salvar permissões da unidade"}));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({authorityId:null,canConsult:true,expectedUpdatedAt:"2026-12-29T12:00:00Z"}));
 });
 it("protege backend, assinatura e consulta somente publicada",()=>{
 const sql=readFileSync("neon/migrations/20261229_zzzzzz_license_unit_permissions_v276.sql","utf8");
 expect(sql).toContain("role='prefeitura_admin'");expect(sql).toContain("p.department_id=dept");expect(sql).toContain("tm.tenant_id=m");expect(sql).toContain("license_unit_permission_audit_v276");
 expect(sql).toContain("private.license_urbanism_authority_v182(m,actor) OR");expect(sql).toContain("private.license_signature_snapshot_v217");expect(sql).toContain("d.status='emitido'");expect(sql).toContain("x.document_kind='licenca_assinada'");expect(sql).toContain("somente leitura do documento oficial");
 });
});
