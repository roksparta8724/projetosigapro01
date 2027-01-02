// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {CaseManifestations} from "@/components/platform/CaseManifestations";
const mock=vi.hoisted(()=>({rpc:vi.fn(),fetch:vi.fn(),getSession:vi.fn()}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:{id:"qa",role:"analista",department:"HAB"}})}));
vi.mock("@/integrations/backend/databaseClient",()=>({databaseClient:{rpc:mock.rpc,auth:{getSession:mock.getSession}}}));
const fixture={municipalityId:"11111111-1111-4111-8111-111111111111",caseId:"22222222-2222-4222-8222-222222222222",module:"reurb" as const,protocol:"QA-2026-01"};
const emptyResult={protocol:fixture.protocol,canSign:true,rows:[]};
const response=(body:unknown,ok:boolean)=>({ok,json:async()=>body});
const fill=async()=>{
 render(<CaseManifestations {...fixture}/>);
 fireEvent.click(screen.getByRole("button",{name:"Consultar"}));
 const subject=await screen.findByLabelText("Assunto");
 fireEvent.change(subject,{target:{value:"Parecer fictício"}});
 fireEvent.change(screen.getByLabelText("Conteúdo"),{target:{value:"Manifestação exclusiva de teste."}});
 fireEvent.change(screen.getByLabelText("Senha pessoal"),{target:{value:"senha-ficticia"}});
 fireEvent.click(screen.getByRole("checkbox"));
 fireEvent.click(screen.getByRole("button",{name:"Assinar e registrar"}));
 return subject;
};
beforeEach(()=>{
 mock.rpc.mockReset().mockResolvedValue({data:emptyResult,error:null});
 mock.getSession.mockReset().mockResolvedValue({data:{session:{access_token:"fixture"}}});
 mock.fetch.mockReset();vi.stubGlobal("fetch",mock.fetch);
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe("V166 — recuperação de assinatura na interface",()=>{
 it("permite corrigir texto após negativa definitiva, sem manter senha",async()=>{
  mock.fetch.mockResolvedValue(response({ok:false,code:"CASE_NOT_SIGNED",error:"Senha incorreta."},false));
  const subject=await fill();
  await screen.findByText("Senha incorreta.");
  expect(subject).toBeEnabled();
  expect(screen.getByLabelText("Conteúdo")).toBeEnabled();
  expect(screen.getByLabelText("Senha pessoal")).toHaveValue("");
  expect(screen.queryByRole("button",{name:"Confirmar novamente"})).not.toBeInTheDocument();
 });
 it("preserva conteúdo e chave após resultado incerto, mesmo que nova senha seja negada",async()=>{
  mock.fetch.mockRejectedValueOnce(Error("Conexão interrompida.")).mockResolvedValueOnce(response({ok:false,code:"CASE_NOT_SIGNED",error:"Senha incorreta."},false));
  const subject=await fill();
  await screen.findByText("Conexão interrompida.");
  expect(subject).toBeDisabled();
  const first=JSON.parse(mock.fetch.mock.calls[0][1].body);
  fireEvent.change(screen.getByLabelText("Senha pessoal"),{target:{value:"outra-senha-ficticia"}});
  fireEvent.click(screen.getByRole("button",{name:"Confirmar novamente"}));
  await screen.findByText("Senha incorreta.");
  expect(subject).toBeDisabled();
  await waitFor(()=>expect(mock.fetch).toHaveBeenCalledTimes(2));
  const second=JSON.parse(mock.fetch.mock.calls[1][1].body);
  expect(second.clientKey).toBe(first.clientKey);
  expect(second.subject).toBe(first.subject);
  expect(second.body).toBe(first.body);
  expect(screen.getByLabelText("Senha pessoal")).toHaveValue("");
 });
 it("não oferece assinatura quando o banco retorna consulta sem autorização",async()=>{
  mock.rpc.mockResolvedValue({data:{...emptyResult,canSign:false},error:null});
  render(<CaseManifestations {...fixture}/>);
  fireEvent.click(screen.getByRole("button",{name:"Consultar"}));
  await screen.findByText("Consulta disponível; assinatura depende das autorizações e dos módulos contratados.");
  expect(screen.queryByLabelText("Senha pessoal")).not.toBeInTheDocument();
  expect(mock.fetch).not.toHaveBeenCalled();
 });
});
