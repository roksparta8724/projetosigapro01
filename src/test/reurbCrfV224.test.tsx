// @vitest-environment jsdom
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {CrfSignature} from "@/components/platform/CrfSignature";
const auth=vi.hoisted(()=>({getSession:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({databaseClient:{auth}}));
const send=vi.fn(),refresh=vi.fn(),download=vi.fn(),failed=vi.fn();
const files=["a","b"].map(id=>({id,filename:"crf.pdf",document_kind:"crf",sha256:id.repeat(64),size_bytes:700}));
const run=async(task:()=>Promise<void>)=>{try{await task();}catch(e){failed(e);}};
function open(ready=true){
 render(<CrfSignature m="qa" id="case" files={files} note="Fundamento QA" ready={ready} disabled={false} download={download} run={run} refresh={refresh}/>);
 fireEvent.change(screen.getByLabelText(/Arquivo definitivo/),{target:{value:"a"}});
}
const password=()=>screen.getByLabelText("Senha pessoal") as HTMLInputElement;
const consent=()=>screen.getByRole("checkbox") as HTMLInputElement;
function confirm(){fireEvent.change(password(),{target:{value:"apenas-teste"}});fireEvent.click(consent());}
function submit(){fireEvent.click(screen.getByRole("button",{name:/Assinar e emitir CRF|Registrar CRF oficial assinada/}));}
beforeEach(()=>{
 vi.resetAllMocks();vi.stubGlobal("fetch",send);
 auth.getSession.mockResolvedValue({data:{session:{access_token:"qa"}}});
 send.mockResolvedValue({ok:true,json:async()=>({ok:true})});
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe("CRF de Habitação",()=>{
 it("exige os documentos obrigatórios e consentimento",()=>{
  open(false);expect(password().disabled).toBe(true);submit();expect(send).not.toHaveBeenCalled();
 });
 it("confere e assina apenas a versão selecionada com nova confirmação",async()=>{
  open();submit();expect(send).not.toHaveBeenCalled();confirm();
  fireEvent.change(screen.getByLabelText(/Arquivo definitivo/),{target:{value:"b"}});
  expect(password().value).toBe("");expect(consent().checked).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"Conferir PDF"}));expect(download).toHaveBeenCalledWith(files[1]);
  confirm();submit();await waitFor(()=>expect(refresh).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0][0]).toBe("/api/e-sign-artifact?action=municipal-reurb-crf");
  expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({attachmentId:"b",documentHash:files[1].sha256,signatureMode:"institutional",consent:true});
  expect(password().value).toBe("");expect(consent().checked).toBe(false);
 });
 it("separa a publicação externa da assinatura institucional",async()=>{
  open();confirm();fireEvent.change(screen.getByLabelText(/Modalidade/),{target:{value:"external"}});
  expect(password().value).toBe("");expect(consent().checked).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"Baixar PDF"}));expect(download).toHaveBeenCalledWith(files[0],true);
  confirm();submit();await waitFor(()=>expect(refresh).toHaveBeenCalledTimes(1));
  expect(JSON.parse(send.mock.calls[0][1].body).signatureMode).toBe("external");
 });
 it("limpa os dados de confirmação e consulta a etapa após falha de rede",async()=>{
  send.mockRejectedValueOnce(Error("indisponível"));open();confirm();submit();
  await waitFor(()=>expect(failed).toHaveBeenCalledTimes(1));
  expect(refresh).toHaveBeenCalledTimes(1);expect(send).toHaveBeenCalledTimes(1);
  expect(password().value).toBe("");expect(consent().checked).toBe(false);
 });
 it("impede envio sem sessão",async()=>{
  auth.getSession.mockResolvedValueOnce({data:{session:null}});open();confirm();submit();
  await waitFor(()=>expect(failed).toHaveBeenCalledTimes(1));expect(send).not.toHaveBeenCalled();
 });
});
