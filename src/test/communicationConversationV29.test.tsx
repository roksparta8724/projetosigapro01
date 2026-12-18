import type {ReactNode} from "react";
import {describe,it,expect,vi,afterEach} from "vitest";import {render,screen,cleanup,fireEvent} from "@testing-library/react";import {MemoryRouter} from "react-router-dom";import {MunicipalCommunicationThread} from "@/pages/saas/MunicipalCommunicationThread";import {communicationTimeline} from "@/lib/communicationTimeline";
const {rpc,signerDirectory,workspace}=vi.hoisted(()=>({rpc:vi.fn(),signerDirectory:vi.fn(),workspace:vi.fn()}));vi.mock("@/integrations/backend/platform",()=>({municipalCommunicationThread:rpc,municipalSignerDirectory:signerDirectory,municipalTiWorkspace:workspace,municipalCommunicationAttachments:vi.fn(),transferMunicipalCommunicationPdf:vi.fn()}));vi.mock("@/pages/saas/MunicipalCommunicationPaper",()=>({MunicipalCommunicationPaper:()=>null}));vi.mock("@/lib/platform",()=>({buildProcessPath:()=>"/processos/teste"}));
const msg={id:"1",author_id:"a",author_context:{name:"Servidor",title:"Analista"},body:"Resposta oficial",created_at:"2026-12-01T13:00:00Z"};const event={actor_name:"Servidor",action:"doc_sign",created_at:"2026-12-01T12:00:00Z"};afterEach(cleanup);
describe("V29 conversa institucional única",()=>{it("ordena eventos e mensagens e evita repetição de mensagens",()=>{expect(communicationTimeline([msg,msg],[event]).map(x=>x.type)).toEqual(["event","message"]);expect(communicationTimeline([msg],[event],50)).toHaveLength(1);});it("monta um único expediente com documento, anexos e conversa durante atualizações",async()=>{rpc.mockResolvedValue({document:{id:"d",number:1,kind:"memorando",subject:"Teste",author_name:"Servidor"},process:null,messages:[msg],canReply:true});const ui=(events:typeof event[]) => <MemoryRouter><MunicipalCommunicationThread municipalityId="m" documentId="d" actor="a" subject="Teste" events={events} author={{name:"Servidor"}} recipient={{name:"Destinatário"}}><div data-testid="original">Folha oficial</div><section aria-label="Documentos complementares">Anexos</section></MunicipalCommunicationThread></MemoryRouter>;const {rerender}=render(ui([event]));await screen.findByText("Resposta oficial");for(let i=0;i<16;i++){rerender(ui([event]));expect(screen.getAllByRole("region",{name:"Conversa do expediente"})).toHaveLength(1);expect(screen.getAllByRole("region",{name:"Documentos complementares"})).toHaveLength(1);expect(screen.getAllByTestId("original")).toHaveLength(1);}expect(screen.getByText("Assinatura e emissão")).toBeVisible();expect(screen.queryByRole("button",{name:"Enviar mensagem"})).toBeNull();fireEvent.click(screen.getByRole("button",{name:"Responder"}));expect(screen.getByRole("button",{name:"Enviar mensagem"})).toBeVisible();});});

describe("V31 manifestação oficial",()=>{it("mantém original e editor de manifestação em uma conversa, sem resposta simples duplicada",async()=>{rpc.mockResolvedValue({document:{id:"d",number:1,kind:"memorando",subject:"Teste",author_name:"Servidor"},process:null,messages:[],canReply:true});const next=vi.fn();const open=vi.fn();const ui=(continuation?:ReactNode)=><MemoryRouter><MunicipalCommunicationThread municipalityId="m" documentId="d" actor="a" onNewDispatch={next} onOpenRelated={open} related={[{id:"p",number:2,kind:"despacho",subject:"Manifestação anterior",status:"sent",author_name:"Servidor",created_at:"2026-12-01T12:00:00Z"}]} continuation={continuation}><div>Documento original de teste</div></MunicipalCommunicationThread></MemoryRouter>;const {rerender}=render(ui());await screen.findByRole("button",{name:"Nova manifestação"});expect(screen.queryByRole("button",{name:"Responder"})).toBeNull();fireEvent.click(screen.getByRole("button",{name:"Nova manifestação"}));expect(next).toHaveBeenCalledTimes(1);expect(screen.getByRole("button",{name:"Ler manifestação"})).toBeVisible();fireEvent.click(screen.getByRole("button",{name:"Ler manifestação"}));expect(screen.getByRole("button",{name:"Recolher"})).toBeVisible();expect(open).not.toHaveBeenCalled();rerender(ui(<div>Editor oficial completo</div>));expect(screen.getByText("Documento original de teste")).toBeVisible();expect(screen.getByText("Editor oficial completo")).toBeVisible();expect(screen.getAllByRole("region",{name:"Conversa do expediente"})).toHaveLength(1);expect(screen.queryByRole("button",{name:"Nova manifestação"})).toBeNull();});});

it("V32 não apresenta criação de rascunho nem minutas vinculadas no histórico oficial",async()=>{rpc.mockResolvedValue({document:{id:"d",number:1,kind:"memorando",subject:"Teste",author_name:"Servidor"},process:null,messages:[msg],canReply:true});render(<MemoryRouter><MunicipalCommunicationThread municipalityId="m" documentId="d" actor="a" events={[event,{...event,action:"rascunho"}]} related={[{id:"draft",number:2,kind:"despacho",subject:"Minuta reservada",status:"draft",author_name:"Servidor",created_at:"2026-12-01T12:00:00Z"}]}/></MemoryRouter>);await screen.findByText("Resposta oficial");expect(screen.queryByText("Rascunho criado")).toBeNull();expect(screen.queryByText(/Minuta reservada/)).toBeNull();expect(screen.getByText("Assinatura e emissão")).toBeVisible();});

it("V33 mantém nova manifestação abaixo das folhas já registradas",async()=>{rpc.mockResolvedValue({document:{id:"d",number:1,kind:"memorando",subject:"Teste",author_name:"Servidor"},process:null,messages:[],canReply:true});render(<MemoryRouter><MunicipalCommunicationThread municipalityId="m" documentId="d" actor="a" onNewDispatch={()=>{}} related={[{id:"p",number:2,kind:"despacho",subject:"Assunto repetido",status:"sent",author_name:"Servidor",created_at:"2026-12-01T12:00:00Z"}]}/></MemoryRouter>);const next=await screen.findByRole("button",{name:"Nova manifestação"});const related=screen.getByRole("region",{name:"Manifestações vinculadas"});expect(related.compareDocumentPosition(next)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(screen.queryByText(/Assunto repetido/)).toBeNull();});

it("V34 mantém manifestações anteriores antes da folha selecionada e posteriores antes da redação",async()=>{rpc.mockResolvedValue({document:{id:"current",number:2,kind:"despacho",subject:"Teste",author_name:"Servidor"},process:null,messages:[],canReply:true});render(<MemoryRouter><MunicipalCommunicationThread municipalityId="m" documentId="current" actor="a" selectedIsContinuation selectedCreatedAt="2026-12-01T12:00:00Z" onNewDispatch={()=>{}} related={[{id:"later",number:3,kind:"despacho",subject:"Teste",status:"sent",author_name:"Servidor",created_at:"2026-12-01T13:00:00Z"},{id:"root",number:1,kind:"memorando",subject:"Teste",status:"sent",author_name:"Servidor",created_at:"2026-12-01T11:00:00Z"}]}><div>Folha selecionada</div></MunicipalCommunicationThread></MemoryRouter>);const current=screen.getByText("Folha selecionada");const prev=screen.getByRole("region",{name:"Manifestações anteriores"});const later=screen.getByRole("region",{name:"Manifestações vinculadas"});expect(prev.compareDocumentPosition(current)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(current.compareDocumentPosition(later)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();expect(later.compareDocumentPosition(screen.getByRole("button",{name:"Nova manifestação"}))&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();});

it("mostra índice cronológico apenas das peças autorizadas e permite navegação sem duplicar a folha",async()=>{
 rpc.mockResolvedValue({document:{id:"current",number:2,kind:"despacho",subject:"Expediente",author_name:"Servidor"},process:null,messages:[],canReply:true});
 const open=vi.fn();const {container}=render(<MemoryRouter><MunicipalCommunicationThread municipalityId="m" documentId="current" actor="a" number={2} kind="despacho" selectedCreatedAt="2026-12-01T12:00:00Z" onOpenRelated={open} related={[{id:"root",number:1,kind:"memorando",subject:"Origem",status:"sent",author_name:"Servidor",created_at:"2026-12-01T11:00:00Z"},{id:"draft",number:3,kind:"despacho",subject:"Minuta",status:"draft",author_name:"Servidor",created_at:"2026-12-01T13:00:00Z"}]}><div data-testid="official-paper">Folha oficial</div></MunicipalCommunicationThread></MemoryRouter>);
 const nav=screen.getByRole("navigation",{name:"Documentos oficiais vinculados"});
 const buttons=nav.querySelectorAll("button");
 expect(buttons).toHaveLength(2);
 expect(buttons[0]).toHaveTextContent("Memorando nº 000001");
 expect(buttons[1]).toHaveAttribute("aria-current","page");
 fireEvent.click(buttons[0]);expect(open).toHaveBeenCalledWith("root");
 expect(screen.getAllByTestId("official-paper")).toHaveLength(1);
 expect(container.querySelector(".mc-expedient-index")).toBeVisible();
});

import {communicationUnits} from "@/lib/communicationUnits";
it("consolida lotações históricas sem duplicar origens, destinos ou cópias",()=>{
 const units=communicationUnits([{kind:"origin",code:"OBR",organogram:"OBR — Obras"},{kind:"destination",code:"FIN",organogram:"FIN — Financeiro"},{kind:"cc",code:"FIN",organogram:"FIN — Financeiro"},{kind:"forward",organogram:"Lotação a regularizar no organograma",source:"unlinked"}]);
 expect(units).toHaveLength(2);expect(units[1].roles).toEqual(["destination","cc"]);
});

import {MunicipalSignatureRequest} from "@/pages/saas/MunicipalSignatureRequest";
it("abre assinatura pessoal no primeiro clique e lista servidores na primeira abertura",async()=>{
 const person={id:"server",name:"Servidor de teste",full_name:"Servidor de teste",code:"OBR",organogram:"Obras",canRequestSignature:true};
 signerDirectory.mockResolvedValue({rows:[person]});workspace.mockResolvedValue({document:{id:"d",requested_signer_id:"server"}});
 const onSign=vi.fn(),onOpenChange=vi.fn(),onChanged=vi.fn().mockResolvedValue(undefined);
 const props={municipalityId:"m",documentId:"d",isAuthor:true,canSign:true,disabled:false,onSign,onOpenChange,onChanged};
 const {rerender}=render(<MunicipalSignatureRequest {...props} open={false}/>);
 fireEvent.click(screen.getByRole("button",{name:"Assinar"}));expect(onSign).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole("button",{name:"Solicitar assinatura de outra pessoa"}));expect(onOpenChange).toHaveBeenCalledWith(true);
 rerender(<MunicipalSignatureRequest {...props} open/>);
 const choice=await screen.findByRole("button",{name:/Servidor de teste/});
 expect(signerDirectory).toHaveBeenCalledWith("m","",0);
 fireEvent.click(choice);fireEvent.click(screen.getByRole("button",{name:"Confirmar solicitação"}));
 await screen.findByRole("button",{name:"Confirmar solicitação"});
 expect(workspace).toHaveBeenCalledWith("m","doc_request_signature",{folder:"comunicacoes",id:"d",signerId:"server"});
});

import {readFileSync} from "node:fs";
it("V64 apresenta um único conjunto de ações e distingue PDF individual de expediente completo",async()=>{
 rpc.mockResolvedValue({document:{id:"d",number:1,kind:"memorando",subject:"Teste",author_name:"Servidor"},process:null,messages:[],canReply:false});
 const props={municipalityId:"m",documentId:"d",actor:"a",loadOfficialDetail:vi.fn().mockResolvedValue({document:{id:"d",status:"sent"},events:[]})};
 const {rerender}=render(<MemoryRouter><MunicipalCommunicationThread {...props} statusLabel="Encaminhado" workflowActions={<button>Encaminhar</button>}/></MemoryRouter>);
 const toolbar=screen.getByRole("group",{name:"Ações do expediente"});
 expect(toolbar).toContainElement(screen.getByRole("button",{name:"Encaminhar"}));
 expect(screen.getAllByRole("button",{name:"Baixar documento (PDF)"})).toHaveLength(1);
 expect(screen.getAllByRole("button",{name:"Baixar expediente completo"})).toHaveLength(1);
 expect(toolbar).not.toContainElement(screen.getByText("Encaminhado"));
 rerender(<MemoryRouter><MunicipalCommunicationThread {...props} statusLabel="Rascunho"/></MemoryRouter>);
 expect(screen.queryByRole("button",{name:"Baixar documento (PDF)"})).toBeNull();
 expect(screen.queryByRole("button",{name:"Baixar expediente completo"})).toBeNull();
 const parent=readFileSync("src/pages/saas/MunicipalTiAdministration.tsx","utf8");
 expect(parent).not.toContain("PDF do documento");expect(parent).not.toContain("window.print()");expect(parent).toContain("workflowActions={canForward(doc)");
});

it("V65 mantém a sequência de anexos antes da assinatura e um único ponto de retorno do PDF",()=>{
 const admin=readFileSync("src/pages/saas/MunicipalTiAdministration.tsx","utf8");const draft=admin.slice(admin.indexOf("const draftEditor="),admin.indexOf("return <section className=\"ti-panel ti-admin-workspace"));
 expect(draft.indexOf("05 · Anexos")).toBeGreaterThan(draft.indexOf("04 · Redação institucional"));expect(draft.indexOf("06 · Assinatura eletrônica")).toBeGreaterThan(draft.indexOf("05 · Anexos"));
 const detail=admin.slice(admin.indexOf('<MunicipalCommunicationThread key='),admin.indexOf('</MunicipalCommunicationThread>'));expect(detail.indexOf('<MunicipalCommunicationAttachments')).toBeLessThan(detail.indexOf('<MunicipalSignatureRequest'));
 const thread=readFileSync("src/pages/saas/MunicipalCommunicationThread.tsx","utf8");expect(thread.match(/downloadReady\.url/g)).toHaveLength(1);expect(thread.indexOf('className="mc-export-feedback"')).toBeLessThan(thread.indexOf('className="mc-conversation-activity'));
 expect(thread).toContain('!external&&data?.process&&<Link');
});
