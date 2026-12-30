import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {beforeEach,describe,expect,it,vi} from "vitest";
import {LicenseUnitPermissions,confirmedUnitPermission,PermissionSaveUncertain,type LicenseUnitPermission,type LicenseUnitPermissionChange} from "@/components/platform/LicenseUnitPermissions";
import {FormValidationFeedback} from "@/components/platform/FormValidationFeedback";
import {beginActionFeedback} from "@/lib/actionFeedback";
import {toast} from "sonner";
vi.mock("sonner",()=>({toast:{loading:vi.fn(()=>42),success:vi.fn(),warning:vi.fn(),error:vi.fn(),info:vi.fn(),dismiss:vi.fn()}}));
const unit:LicenseUnitPermission={departmentId:"fisc",departmentName:"Fiscalização",canConsult:false,authorityId:null,legalBasis:null,updatedAt:null,authorityEligible:false,candidates:[{id:"f1",name:"Servidor ativo"}]};
const selectUnit=()=>fireEvent.change(screen.getByLabelText("Unidade municipal"),{target:{value:"fisc"}});
const checkConsult=()=>fireEvent.click(screen.getByLabelText("Consultar alvarás publicados"));
const basis=()=>screen.getByLabelText("Fundamento da autorização ou revogação");
const saveButton=()=>screen.getByRole("button",{name:"Salvar permissões da unidade"});
const fill=()=>{selectUnit();checkConsult();fireEvent.change(basis(),{target:{value:"Ato municipal válido"}});};
beforeEach(()=>vi.clearAllMocks());
describe("V277 — feedback institucional",()=>{
 it("não mostra erro na abertura, sinaliza alteração não salva e indica fundamento no clique",()=>{
  const save=vi.fn();render(<LicenseUnitPermissions units={[unit]} busy={false} onSave={save}/>);
  expect(screen.queryByRole("alert")).toBeNull();selectUnit();
  expect(screen.getByText("Nenhuma autorização adicional registrada")).toBeVisible();
  checkConsult();expect(screen.getByText("Alterações ainda não salvas")).toBeVisible();expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(saveButton());expect(save).not.toHaveBeenCalled();expect(screen.getByRole("alert")).toHaveTextContent("Informe o fundamento");
  expect(basis()).toHaveAttribute("aria-invalid","true");expect(basis()).toHaveFocus();expect(toast.warning).toHaveBeenCalled();
 });
 it("mostra processamento, impede clique duplicado e confirma somente após retorno da promessa",async()=>{
  let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});const save=vi.fn(()=>promise);
  render(<LicenseUnitPermissions units={[unit]} busy={false} onSave={save}/>);fill();
  fireEvent.click(saveButton());expect(screen.getByRole("button",{name:"Salvando permissões…"})).toBeDisabled();
  expect(toast.success).not.toHaveBeenCalled();expect(screen.getByText("Aguardando confirmação do banco institucional.")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Salvando permissões…"}));expect(save).toHaveBeenCalledTimes(1);
  await act(async()=>resolve());await waitFor(()=>expect(toast.success).toHaveBeenCalledWith("Permissões salvas com sucesso",expect.objectContaining({id:42})));
  expect(screen.getByText("Permissões salvas com sucesso")).toBeVisible();
 });
 it("preserva escolhas e exibe falha sem confirmação verde",async()=>{
  const save=vi.fn(async()=>{throw Error("Permissão alterada por outro usuário.");});
  render(<LicenseUnitPermissions units={[unit]} busy={false} onSave={save}/>);fill();fireEvent.click(saveButton());
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("Permissão alterada por outro usuário."));
  expect(screen.getByLabelText("Consultar alvarás publicados")).toBeChecked();expect(basis()).toHaveValue("Ato municipal válido");expect(toast.success).not.toHaveBeenCalled();
 });
 it("resultado inconclusivo bloqueia nova gravação até consultar",async()=>{
  const save=vi.fn(async()=>{throw new PermissionSaveUncertain("Consulte a situação registrada.");});const refresh=vi.fn(async()=>{});
  render(<LicenseUnitPermissions units={[unit]} busy={false} onSave={save} onRefresh={refresh}/>);fill();fireEvent.click(saveButton());
  await waitFor(()=>expect(screen.getByText("Confirmação pendente")).toBeVisible());expect(saveButton()).toBeDisabled();expect(toast.success).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Consultar configuração"}));await waitFor(()=>expect(refresh).toHaveBeenCalledOnce());await waitFor(()=>expect(saveButton()).toBeEnabled());
 });
 it("identifica permissão oficial somente com versão e conteúdo corretos",()=>{
  const change:LicenseUnitPermissionChange={departmentId:"fisc",canConsult:true,authorityId:null,legalBasis:"Ato municipal válido",expectedUpdatedAt:null};
  const saved={...unit,canConsult:true,legalBasis:"Ato municipal válido",updatedAt:"2026-12-29T23:00:00Z"};
  expect(confirmedUnitPermission([saved],change)).toEqual(saved);expect(confirmedUnitPermission([unit],change)).toBeNull();expect(confirmedUnitPermission([saved],{...change,authorityId:"f1"})).toBeNull();
  const {rerender}=render(<LicenseUnitPermissions units={[saved]} busy={false} onSave={vi.fn()}/>);selectUnit();
  expect(screen.getByText("Permissões salvas no banco")).toBeVisible();expect(screen.getByRole("button",{name:"Permissões salvas"})).toBeDisabled();
  rerender(<LicenseUnitPermissions units={[{...saved,updatedAt:"2026-12-29T23:05:00Z"}]} busy={false} onSave={vi.fn()}/>);expect(screen.getByText("Permissões salvas no banco")).toBeVisible();
 });
 it("notificação de operação permite apenas um resultado final",()=>{
  const feedback=beginActionFeedback("Assinando…");expect(toast.loading).toHaveBeenCalled();expect(toast.success).not.toHaveBeenCalled();
  feedback.warning("Resultado inconclusivo");feedback.success("Não deve aparecer");feedback.dismiss();
  expect(toast.warning).toHaveBeenCalledWith("Resultado inconclusivo",expect.objectContaining({id:42}));expect(toast.success).not.toHaveBeenCalled();expect(toast.dismiss).not.toHaveBeenCalled();
 });
 it("não acusa formulário ao abrir e dá retorno ao disparar validação nativa",()=>{
  render(<><FormValidationFeedback/><form><input required aria-label="Fundamento"/></form></>);
  expect(toast.warning).not.toHaveBeenCalled();fireEvent.invalid(screen.getByLabelText("Fundamento"));
  expect(toast.warning).toHaveBeenCalledWith("Preenchimento necessário",expect.objectContaining({id:"sigapro-form-validation"}));
 });
});
