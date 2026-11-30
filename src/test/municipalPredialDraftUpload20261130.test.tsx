// @vitest-environment jsdom
import {describe,it,expect,vi} from "vitest";
import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {MunicipalServicesPage} from "@/pages/saas/MunicipalServicesPage";
import {sendMunicipalDraftFiles} from "@/lib/municipalDraftUpload";
import {defaultPredialRequired} from "@/lib/municipalPredialDocuments";
import type {ReactNode} from "react";
const mock=vi.hoisted(()=>({rpc:vi.fn(),upload:vi.fn()}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:{id:"qa",name:"QA",municipalityId:"m",department:"Externo"}})}));
vi.mock("@/components/platform/PortalFrame",()=>({PortalFrame:({children}:{children:ReactNode})=><div>{children}</div>}));
vi.mock("@/components/platform/PageShell",()=>({PageShell:({children}:{children:ReactNode})=><div>{children}</div>}));
vi.mock("@/components/platform/InternalTabs",()=>({InternalTabs:()=>null}));
vi.mock("@/integrations/backend/platform",()=>({municipalService:mock.rpc,transferMunicipalServicePdf:mock.upload}));
describe("Anexos visíveis no novo requerimento",()=>{
 it("mostra os oito campos antes de salvar, permite selecionar e remover IPTU",async()=>{
 mock.rpc.mockImplementation(async(_m,a)=>a==="context"?{mode:"externo",requiredKinds:defaultPredialRequired}:{rows:[]});
 render(<MemoryRouter initialEntries={["/externo/servicos?novo=numeracao"]}><MunicipalServicesPage/></MemoryRouter>);
 const input=await screen.findByLabelText("Anexar IPTU");
 expect(screen.getAllByLabelText(/^Anexar /)).toHaveLength(8);
 expect(mock.rpc.mock.calls.some(c=>c[1]==="create")).toBe(false);
 const file=new File(["%PDF-1.7"],"iptu.pdf",{type:"application/pdf"});
 fireEvent.change(input,{target:{files:[file]}});
 expect(screen.getByText("iptu.pdf · Selecionado")).toBeInTheDocument();
 expect(screen.getByText("1/6 categorias preenchidas")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Remover iptu.pdf"}));
 expect(screen.queryByText("iptu.pdf · Selecionado")).not.toBeInTheDocument();
 expect(mock.upload).not.toHaveBeenCalled();
 await waitFor(()=>expect(screen.getByText("0/6 categorias preenchidas")).toBeInTheDocument());
 });
 it("revalida no servidor o arquivo já registrado antes de descartar a seleção",async()=>{
 const file=new File(["%PDF-1.7"],"iptu.pdf"),item={id:1,kind:"iptu",file};
 const upload=vi.fn(),confirmed=vi.fn();await sendMunicipalDraftFiles([item],[{id:"a",filename:"iptu.pdf",size_bytes:file.size,document_kind:"iptu",sha256:"hash"}],upload,confirmed,async()=>"hash");
 expect(upload).toHaveBeenCalledOnce();expect(confirmed).toHaveBeenCalledWith(item);
 });
 it("mantém os arquivos não confirmados após falha parcial",async()=>{
 const a={id:1,kind:"iptu",file:new File(["%PDF-1.7"],"a.pdf")},b={id:2,kind:"matricula",file:new File(["%PDF-1.7"],"b.pdf")};
 const upload=vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error("falha")),confirmed=vi.fn();
 await expect(sendMunicipalDraftFiles([a,b],[],upload,confirmed,async file=>file.name)).rejects.toThrow("falha");
 expect(confirmed).toHaveBeenCalledTimes(1);expect(confirmed).toHaveBeenCalledWith(a);
 });
});

it("não descarta duplicatas locais se o envio do primeiro arquivo falhar",async()=>{const file=new File(["%PDF-1.7"],"iptu.pdf"),a={id:1,kind:"iptu",file},b={id:2,kind:"iptu",file};const upload=vi.fn().mockRejectedValue(Error("falha")),confirmed=vi.fn();await expect(sendMunicipalDraftFiles([a,b],[],upload,confirmed,async()=>"same")).rejects.toThrow("falha");expect(confirmed).not.toHaveBeenCalled();});
