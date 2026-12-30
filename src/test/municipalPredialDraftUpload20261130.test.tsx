// @vitest-environment jsdom
import {clearMunicipalSessionCaches} from "@/lib/municipalSessionCache";
import {beforeEach,describe,it,expect,vi} from "vitest";
import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {MunicipalServicesPage} from "@/pages/saas/MunicipalServicesPage";
import {sendMunicipalDraftFiles} from "@/lib/municipalDraftUpload";
import {defaultPredialRequired} from "@/lib/municipalPredialDocuments";
import type {ReactNode} from "react";
const mock=vi.hoisted(()=>({rpc:vi.fn(),upload:vi.fn(),licensed:vi.fn((module:string)=>["Numeração predial","Fiscalização"].includes(module))}));
vi.mock("@/hooks/usePlanEntitlements",()=>({usePlanEntitlements:()=>({canUseModule:mock.licensed,isResolving:false,isDenialConfirmed:true})}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:{id:"qa",name:"QA",municipalityId:"m",department:"Externo"}})}));
vi.mock("@/components/platform/PortalFrame",()=>({PortalFrame:({children}:{children:ReactNode})=><div>{children}</div>}));
vi.mock("@/components/platform/PageShell",()=>({PageShell:({children}:{children:ReactNode})=><div>{children}</div>}));
vi.mock("@/components/platform/InternalTabs",()=>({InternalTabs:()=>null}));
vi.mock("@/integrations/backend/platform",()=>({municipalService:mock.rpc,transferMunicipalServicePdf:mock.upload}));
beforeEach(()=>clearMunicipalSessionCaches());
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

it("mantém protocolo exclusivamente predial mesmo com destinos sem lotação",async()=>{mock.rpc.mockClear();mock.rpc.mockImplementation(async(_m,a)=>a==="context"?{mode:"protocolo",fiscal:true,cadastro:true,protocoloReady:true,fiscalReady:false,cadastroReady:false,requiredKinds:defaultPredialRequired}:{rows:[]});render(<MemoryRouter initialEntries={["/prefeitura/servicos"]}><MunicipalServicesPage/></MemoryRouter>);expect(await screen.findByRole("button",{name:"Novo atendimento de balcão"})).toBeEnabled();expect(screen.queryByText("Disponibilidade para tramitação")).not.toBeInTheDocument();await screen.findByText("Nenhuma solicitação localizada.");expect(mock.rpc.mock.calls.some(c=>c[1]==="list"&&c[2].kind==="numeracao")).toBe(true);});
it("mostra origem real e impede repetir movimentação confirmada quando a leitura falha",async()=>{mock.rpc.mockClear();let moved=false;const row={id:"r",kind:"numeracao",intake_channel:"balcao",year:2026,status:"triagem",applicant:"Pessoa QA",address:"Rua QA",inscription:"123",protocol_number:"PM-2026-1"};mock.rpc.mockImplementation(async(_m,a)=>{if(a==="context")return {mode:"protocolo",fiscal:true,cadastro:true,fiscalReady:true,cadastroReady:true,protocoloReady:true};if(a==="list")return {rows:[row]};if(a==="detail"){if(moved)throw Error("consulta indisponível");return {request:row,canEdit:false,events:[],attachments:[]};}if(a==="fiscal"){moved=true;return {request:{...row,status:"fiscalizacao"}};}throw Error("unexpected");});render(<MemoryRouter initialEntries={["/prefeitura/servicos"]}><MunicipalServicesPage/></MemoryRouter>);fireEvent.click(await screen.findByRole("button",{name:"Abrir"}));expect(await screen.findByText("Atendimento presencial",{exact:true})).toBeInTheDocument();fireEvent.change(screen.getByLabelText("Parecer / justificativa"),{target:{value:"Encaminhamento conferido"}});fireEvent.click(screen.getByRole("button",{name:"Encaminhar à Fiscalização"}));expect(await screen.findByRole("button",{name:"Atualizar requerimento"})).toBeInTheDocument();expect(screen.queryByRole("button",{name:"Encaminhar à Fiscalização"})).not.toBeInTheDocument();expect(mock.rpc.mock.calls.filter(c=>c[1]==="fiscal")).toHaveLength(1);});

it("bloqueia nova tramitação após resposta perdida até atualizar o histórico",async()=>{mock.rpc.mockClear();let attempted=false;const row={id:"r2",kind:"numeracao",year:2026,status:"triagem",applicant:"QA",address:"Rua QA",inscription:"123",protocol_number:"PM-2026-2"};mock.rpc.mockImplementation(async(_m,a)=>{if(a==="context")return {mode:"protocolo",fiscal:true,cadastro:true,fiscalReady:true,cadastroReady:true,protocoloReady:true};if(a==="list")return {rows:[row]};if(a==="detail")return {request:{...row,status:attempted?"fiscalizacao":"triagem"},canEdit:false,events:[],attachments:[]};if(a==="fiscal"){attempted=true;throw Error("conexão interrompida");}throw Error("unexpected");});render(<MemoryRouter initialEntries={["/prefeitura/servicos"]}><MunicipalServicesPage/></MemoryRouter>);fireEvent.click(await screen.findByRole("button",{name:"Abrir"}));fireEvent.change(await screen.findByLabelText("Parecer / justificativa"),{target:{value:"Encaminhamento conferido"}});fireEvent.click(screen.getByRole("button",{name:"Encaminhar à Fiscalização"}));const refresh=await screen.findByRole("button",{name:"Atualizar requerimento"});expect(screen.queryByRole("button",{name:"Encaminhar à Fiscalização"})).not.toBeInTheDocument();fireEvent.click(refresh);await waitFor(()=>expect(screen.queryByRole("button",{name:"Atualizar requerimento"})).not.toBeInTheDocument());expect(mock.rpc.mock.calls.filter(c=>c[1]==="fiscal")).toHaveLength(1);});
it("mantém os dados da criação incerta e repete a mesma chave somente por ação explícita",async()=>{mock.rpc.mockClear();let attempts=0;const row={id:"r3",kind:"numeracao",year:2026,status:"rascunho",applicant:"QA Cidadão",address:"Rua QA 123",inscription:"",notes:""};mock.rpc.mockImplementation(async(_m,a)=>{if(a==="context")return {mode:"protocolo",fiscal:true,cadastro:true,protocoloReady:true,requiredKinds:defaultPredialRequired};if(a==="list")return {rows:[]};if(a==="create"){attempts++;if(attempts===1)throw Error("conexão interrompida");return {request:row};}if(a==="detail")return {request:row,canEdit:true,events:[],attachments:[]};throw Error("unexpected");});render(<MemoryRouter initialEntries={["/prefeitura/servicos"]}><MunicipalServicesPage/></MemoryRouter>);fireEvent.click(await screen.findByRole("button",{name:"Novo atendimento de balcão"}));fireEvent.change(screen.getByLabelText("Nome completo do cidadão / requerente"),{target:{value:"QA Cidadão"}});fireEvent.change(screen.getByLabelText("Endereço do imóvel"),{target:{value:"Rua QA 123"}});fireEvent.click(screen.getByRole("button",{name:"Salvar rascunho e documentos"}));const confirm=await screen.findByRole("button",{name:"Confirmar rascunho"});expect(screen.getByLabelText("Endereço do imóvel")).toBeDisabled();fireEvent.click(confirm);await screen.findByText("Origem do atendimento");const calls=mock.rpc.mock.calls.filter(c=>c[1]==="create");expect(calls).toHaveLength(2);expect(calls[0][2]).toEqual(calls[1][2]);});

it("revela a estrutura definitiva apenas após consultar permissões e fila",async()=>{mock.rpc.mockClear();let release!:(value:unknown)=>void;const ctx=new Promise(resolve=>{release=resolve;});mock.rpc.mockImplementation(async(_m,a)=>a==="context"?ctx:{rows:[]});render(<MemoryRouter initialEntries={["/prefeitura/servicos"]}><MunicipalServicesPage/></MemoryRouter>);expect(screen.getByText("Consultando os registros autorizados…")).toBeInTheDocument();expect(screen.queryByText("Fila de atendimento")).not.toBeInTheDocument();expect(screen.queryByText("Disponibilidade para tramitação")).not.toBeInTheDocument();expect(screen.queryByText("Nenhuma solicitação localizada.")).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:"Novo atendimento de balcão"})).not.toBeInTheDocument();release({mode:"protocolo",fiscal:true,cadastro:true,protocoloReady:true});expect(await screen.findByRole("button",{name:"Novo atendimento de balcão"})).toBeEnabled();await screen.findByText("Nenhuma solicitação localizada.");expect(screen.getAllByText("Fila de atendimento")).toHaveLength(1);});


it("não abre nova solicitação sem contratação de numeração predial",async()=>{mock.rpc.mockClear();mock.licensed.mockReturnValue(false);try{mock.rpc.mockImplementation(async(_m,a)=>a==="context"?{mode:"protocolo",protocoloReady:true,requiredKinds:defaultPredialRequired}:{rows:[]});render(<MemoryRouter initialEntries={["/prefeitura/servicos"]}><MunicipalServicesPage/></MemoryRouter>);await screen.findByText("Nenhuma solicitação localizada.");expect(screen.queryByRole("button",{name:"Novo atendimento de balcão"})).not.toBeInTheDocument();expect(mock.rpc.mock.calls.some(c=>c[1]==="create")).toBe(false);}finally{mock.licensed.mockImplementation(module=>["Numeração predial","Fiscalização"].includes(module));}});


it("bloqueia a abertura direta de numeração predial sem licença, mantendo a consulta",async()=>{mock.rpc.mockClear();mock.licensed.mockReturnValue(false);try{mock.rpc.mockImplementation(async(_m,a)=>a==="context"?{mode:"externo",requiredKinds:defaultPredialRequired}:{rows:[]});render(<MemoryRouter initialEntries={["/externo/servicos?novo=numeracao"]}><MunicipalServicesPage/></MemoryRouter>);await screen.findByText("Nenhuma solicitação localizada.");expect(screen.queryByLabelText("Anexar IPTU")).not.toBeInTheDocument();expect(mock.rpc.mock.calls.some(c=>c[1]==="create")).toBe(false);}finally{mock.licensed.mockImplementation(module=>["Numeração predial","Fiscalização"].includes(module));}});
