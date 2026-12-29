// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { ProtocolarProjetoPage } from "@/pages/saas/ProtocolarProjetoPage";
import { FileDropZone, type UploadedFileItem } from "@/components/platform/FileDropZone";
import { defaultProtocolDraftForm, readProtocolDraft, saveProtocolDraft } from "@/lib/protocolDraft";
import { getChecklistTemplate } from "@/lib/platform";
import { protocolDocumentId, validateProtocolIntake } from "@/lib/protocolIntakeValidation";

const mocks = vi.hoisted(() => ({
  create: vi.fn(), register: vi.fn(), upload: vi.fn(), remove: vi.fn(), remote: vi.fn(),
  append:vi.fn(), refresh:vi.fn(), verify:vi.fn(), processes: [], session: { id:"qa-protocol", name:"Profissional QA", email:"qa@example.org", role:"profissional_externo", tenantId:"qa-municipality" },
}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:mocks.session})}));
vi.mock("@/hooks/useMunicipality",()=>({useMunicipality:()=>({municipality:{id:"qa-municipality"},scopeId:"qa-municipality",institutionSettingsCompat:{registroProfissionalObrigatorio:true}})}));
vi.mock("@/hooks/usePlatformData",()=>({usePlatformData:()=>({processes:mocks.processes,getInstitutionSettings:()=>null,getUserProfile:()=>null,refreshRemoteStore:mocks.refresh,appendProcessDocuments:mocks.append})}));
vi.mock("@/hooks/usePlanEntitlements",()=>({usePlanEntitlements:()=>({maxProcesses:null,maxStorageGb:null})}));
vi.mock("@/components/platform/PortalFrame",()=>({PortalFrame:({children}:{children:ReactNode})=><div>{children}</div>}));
vi.mock("@/components/platform/InternalTabs",()=>({InternalTabs:()=>null}));
vi.mock("@/integrations/backend/platform",()=>({createRemoteExternalProcessV2:mocks.create,registerRemoteExternalAccount:mocks.register,getRemoteExternalPreprotocolDraft:mocks.remote}));
vi.mock("@/integrations/backend/databaseClient",()=>({hasBackendEnv:true}));
vi.mock("@/integrations/r2/storage",()=>({uploadFileToStorage:mocks.upload,deleteFileFromStorage:mocks.remove}));
vi.mock("@/integrations/r2/client",()=>({getSignedUrlForObjectStrict:vi.fn(async()=>"https://example.org/test.pdf"),verifyRecoverableProcessFile:mocks.verify}));
vi.mock("@/integrations/permits/constructionPermitClient",()=>({getOfficialConstructionPermit:vi.fn()}));

const file: UploadedFileItem = { id:"attachment-1",fileName:"projeto-qa.pdf",mimeType:"application/pdf",sizeLabel:"20 KB",storagePath:"qa/projeto.pdf",fileHash:"a".repeat(64),fileSizeBytes:20480 };
const valid = {...defaultProtocolDraftForm,tipo:"Aprovação de Projeto Residencial",profissional:"QA",profissionalDocumento:"123",email:"qa@example.org",registro:"123",proprietario:"Titular",documento:"456",titulo:"Projeto QA",tipoObra:"Construção nova",endereco:"Rua QA",iptu:"123",matricula:"456"};
const options = {habiteSe:false,counter:false,registrationRequired:true};
beforeEach(()=>{
  localStorage.clear();
  vi.clearAllMocks();
  Object.defineProperty(HTMLElement.prototype,"scrollIntoView",{value:vi.fn(),configurable:true});
});
afterEach(cleanup);

describe("V246 - recuperação do protocolo",()=>{
  it("indica cada campo obrigatório e não autoriza o envio de serviço vazio",()=>{
    const issues=validateProtocolIntake({...defaultProtocolDraftForm,execucaoMesmoResponsavel:false,protocolanteMesmoResponsavel:false},options);
    expect(issues.map(i=>i.field)).toEqual(expect.arrayContaining(["tipo","profissional","profissionalDocumento","email","registro","proprietario","documento","titulo","tipoObra","endereco","iptu","matricula","execucaoNome","execucaoDocumento","execucaoTipoProfissional","execucaoRegistro","protocolanteNome","protocolanteDocumento"]));
    expect(validateProtocolIntake(valid,options)).toEqual([]);
  });
  it("mantém Habite-se independente, com vínculo e área positiva",()=>{
    expect(validateProtocolIntake({...valid,tipo:"Habite-se"},options).map(i=>i.field)).toContain("tipo");
    expect(validateProtocolIntake(valid,{...options,habiteSe:true}).map(i=>i.field)).toEqual(["processoAprovacao","numeroAlvara","area"]);
  });
  it("reabre o rascunho do vídeo com anexos e serviço ausente sem desabilitar categorias",async()=>{
    const draftNumber="PRE-QA-V246";
    saveProtocolDraft(mocks.session.id,mocks.session.tenantId,{draftNumber,entryMode:"projeto",form:{...valid,tipo:""},files:{"Projeto Arquitetônico":[file]},updatedAt:new Date().toISOString()});
    render(<MemoryRouter initialEntries={[`/externo/protocolar?rascunho=${draftNumber}`]}><ProtocolarProjetoPage/></MemoryRouter>);
    expect((await screen.findAllByText("projeto-qa.pdf",{exact:true})).length).toBeGreaterThan(0);
    const category=screen.getByRole("button",{name:/Projetos e Alvarás/});
    expect(category).toBeEnabled();
    fireEvent.click(category);
    expect(category).toHaveAttribute("aria-pressed","true");
    const select=screen.getByRole("combobox",{name:"Serviço / atividade municipal *"});
    expect(select).toBeEnabled();
    fireEvent.keyDown(select,{key:"Enter"});
    const option=await screen.findByRole("option",{name:"Aprovação de Projeto Comercial"});
    fireEvent.click(option);
    await waitFor(()=>expect(readProtocolDraft(mocks.session.id,mocks.session.tenantId,undefined,draftNumber)?.form.tipo).toBe("Aprovação de Projeto Comercial"));
    expect(readProtocolDraft(mocks.session.id,mocks.session.tenantId,undefined,draftNumber)?.files["Projeto Arquitetônico"][0].storagePath).toBe(file.storagePath);
    expect(screen.getAllByText("projeto-qa.pdf",{exact:true}).some(item=>item.closest("[data-upload-file-card]"))).toBe(true);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("após corrigir o serviço, envia apenas uma vez os anexos preservados e abre a rota de pagamento",async()=>{
    const draftNumber="PRE-QA-PAYMENT", type="Aprovação de Projeto Comercial";
    const required=getChecklistTemplate(type,mocks.session.tenantId)!.items.filter(item=>item.required);
    const files=Object.fromEntries(required.map((item,index)=>[item.label,[{...file,id:`qa-${index}`,fileName:`doc-${index}.pdf`,storagePath:`qa/doc-${index}.pdf`}]]));
    saveProtocolDraft(mocks.session.id,mocks.session.tenantId,{draftNumber,entryMode:"projeto",form:{...valid,tipo:""},files,updatedAt:new Date().toISOString()});
    mocks.register.mockResolvedValue(undefined);
    mocks.create.mockResolvedValue({process_id:"QA-PROCESS",protocol_number:"PRE-QA-REMOTE",pre_protocol_number:"PRE-QA-REMOTE",guide_number:"DAM-QA",due_date:"2026-12-31",amount:35.24,guide_created_at:"2026-12-27T12:00:00Z",draft_updated:true,documents_confirmed:required.length});
    mocks.append.mockImplementation(async(_id,docs)=>({synced:docs.length}));
    mocks.refresh.mockResolvedValue(undefined);
    function PaymentRoute(){return <div>Pagamento simulado: {useLocation().search}</div>}
    render(<MemoryRouter initialEntries={[`/externo/protocolar?rascunho=${draftNumber}`]}><Routes><Route path="/externo/protocolar" element={<ProtocolarProjetoPage/>}/><Route path="/externo/pagamentos" element={<PaymentRoute/>}/></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole("button",{name:/Projetos e Alvarás/}));
    fireEvent.keyDown(screen.getByRole("combobox",{name:"Serviço / atividade municipal *"}),{key:"Enter"});
    fireEvent.click(await screen.findByRole("option",{name:type}));
    const submit=screen.getByRole("button",{name:"Gerar guia e pré-protocolo"});
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByText("Pagamento simulado: ?preprotocolo=PRE-QA-REMOTE")).toBeInTheDocument();
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.append).not.toHaveBeenCalled();
    expect(mocks.create.mock.calls[0][0].clientDraftNumber).toBe(draftNumber);
    expect(mocks.create.mock.calls[0][0].type).toBe(type);
    expect(mocks.create.mock.calls[0][0].documents.map((document:{filePath:string})=>document.filePath).sort()).toEqual(Object.values(files).flat().map(item=>item.storagePath).sort());
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(readProtocolDraft(mocks.session.id,mocks.session.tenantId,undefined,draftNumber)).toBeNull();
  });
  it("recupera o hash de rascunho antigo e repete a mesma chave após falha de comunicação", async()=>{
    const draftNumber="PRE-QA-RETRY", type="Aprovação de Projeto Comercial";
    const required=getChecklistTemplate(type,mocks.session.tenantId)!.items.filter(item=>item.required);
    const files=Object.fromEntries(required.map((item,index)=>[item.label,[{...file,id:`retry-${index}`,storagePath:`qa/retry-${index}.pdf`,fileHash:undefined}]]));
    saveProtocolDraft(mocks.session.id,mocks.session.tenantId,{draftNumber,entryMode:"projeto",form:{...valid,tipo:type},files,updatedAt:new Date().toISOString()});
    mocks.verify.mockResolvedValue({fileHash:"b".repeat(64),fileSizeBytes:20480});
    mocks.register.mockResolvedValue(undefined);
    mocks.create.mockRejectedValueOnce(new Error("Conexão interrompida")).mockResolvedValueOnce({process_id:"QA-PROCESS",protocol_number:"PRE-QA-REC",pre_protocol_number:"PRE-QA-REC",guide_number:"DAM-QA",due_date:"2026-12-31",amount:35.24,draft_updated:true,documents_confirmed:required.length});
    mocks.refresh.mockResolvedValue(undefined);
    render(<MemoryRouter initialEntries={[`/externo/protocolar?rascunho=${draftNumber}`]}><Routes><Route path="/externo/protocolar" element={<ProtocolarProjetoPage/>}/><Route path="/externo/pagamentos" element={<div>Pagamento recuperado</div>}/></Routes></MemoryRouter>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"Gerar guia e pré-protocolo"})).toBeEnabled());
    fireEvent.click(screen.getByRole("button",{name:"Gerar guia e pré-protocolo"}));
    await screen.findByText(/Conexão interrompida/);
    const stored=readProtocolDraft(mocks.session.id,mocks.session.tenantId,undefined,draftNumber);
    expect(Object.values(stored!.files).flat().every(item=>item.fileHash==="b".repeat(64))).toBe(true);
    fireEvent.click(screen.getByRole("button",{name:"Gerar guia e pré-protocolo"}));
    expect(await screen.findByText("Pagamento recuperado")).toBeInTheDocument();
    expect(mocks.create.mock.calls.map(c=>c[0].clientDraftNumber)).toEqual([draftNumber,draftNumber]);
    expect(mocks.verify).toHaveBeenCalledTimes(required.length);
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.append).not.toHaveBeenCalled();
  });
  it("V250 informa o processo existente e preserva o rascunho sem criar outra guia", async()=>{
    const draftNumber="PRE-QA-DUPLICATE",type="Aprovação de Projeto Comercial";
    const required=getChecklistTemplate(type,mocks.session.tenantId)!.items.filter(item=>item.required);
    const files=Object.fromEntries(required.map((item,index)=>[item.label,[{...file,id:`dup-${index}`,storagePath:`qa/dup-${index}.pdf`}]]));
    saveProtocolDraft(mocks.session.id,mocks.session.tenantId,{draftNumber,entryMode:"projeto",form:{...valid,tipo:type},files,updatedAt:new Date().toISOString()});
    mocks.register.mockResolvedValue(undefined);
    mocks.create.mockResolvedValueOnce({duplicate_in_progress:true,process_id:"QA-PROCESS",protocol_number:"PRE-QA-REMOTE",pre_protocol_number:"PRE-QA-REMOTE",draft_updated:false,documents_confirmed:0});
    render(<MemoryRouter initialEntries={[`/externo/protocolar?rascunho=${draftNumber}`]}><ProtocolarProjetoPage/></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button",{name:"Gerar guia e pré-protocolo"}));
    expect(await screen.findByText("Já existe um processo em andamento")).toBeInTheDocument();
    expect(screen.getByRole("link",{name:"Continuar processo existente"})).toHaveAttribute("href","/externo/protocolar?preprotocolo=PRE-QA-REMOTE");
    expect(screen.getByRole("link",{name:"Consultar guia existente"})).toHaveAttribute("href","/externo/pagamentos?preprotocolo=PRE-QA-REMOTE");
    expect(readProtocolDraft(mocks.session.id,mocks.session.tenantId,undefined,draftNumber)?.linkedPreProtocol).toBe("PRE-QA-REMOTE");
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.append).not.toHaveBeenCalled();
  });
  it("bloqueia troca de serviço somente quando existe uma guia oficial pendente",async()=>{
    mocks.remote.mockResolvedValue({preProtocolNumber:"PRE-OFICIAL-QA",guide:{number:"DAM-QA",status:"pending"},payload:{type:valid.tipo,draftForm:valid,documents:[{id:file.id,label:"Projeto Arquitetônico",fileName:file.fileName,filePath:file.storagePath}]}});
    render(<MemoryRouter initialEntries={["/externo/protocolar?preprotocolo=PRE-OFICIAL-QA"]}><ProtocolarProjetoPage/></MemoryRouter>);
    await screen.findByText(/Rascunho carregado. A guia DAM-QA/);
    expect(screen.getByRole("button",{name:/Projetos e Alvarás/})).toBeDisabled();
    expect(screen.getByRole("combobox",{name:"Serviço / atividade municipal *"})).toBeDisabled();
    expect(screen.getByRole("button",{name:"Substituir projeto-qa.pdf"})).toBeEnabled();
    expect(screen.queryByRole("button",{name:"Corrigir primeira pendência"})).not.toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Salvar alterações"})).toBeEnabled();
    const payment=screen.getByRole("button",{name:"Prosseguir para pagamento"});
    expect(payment).toBeEnabled();
    fireEvent.click(payment);
    expect(screen.getByText(/Faltam documentos obrigatórios:/)).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"Corrigir primeira pendência"})).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("mantém o arquivo anterior no rascunho quando a substituição falha",async()=>{
    const draftNumber="PRE-QA-FAIL";
    saveProtocolDraft(mocks.session.id,mocks.session.tenantId,{draftNumber,entryMode:"projeto",form:valid,files:{"Projeto Arquitetônico":[file]},updatedAt:new Date().toISOString()});
    mocks.upload.mockRejectedValueOnce(new Error("indisponível"));
    // jsdom does not implement blob URLs.
    const originalCreate=URL.createObjectURL, originalRevoke=URL.revokeObjectURL;
    URL.createObjectURL=vi.fn(()=>"blob:qa"); URL.revokeObjectURL=vi.fn();
    try{
      render(<MemoryRouter initialEntries={[`/externo/protocolar?rascunho=${draftNumber}`]}><ProtocolarProjetoPage/></MemoryRouter>);
      const button=await screen.findByRole("button",{name:"Substituir projeto-qa.pdf"});
      const uploader=button.closest("[data-upload-appearance]")!;
      fireEvent.click(button);
      fireEvent.change(uploader.querySelector('input[type="file"]')!,{target:{files:[new File(["QA"],"novo.pdf",{type:"application/pdf"})]}});
      await screen.findByText(/O arquivo anterior foi mantido/);
      expect(readProtocolDraft(mocks.session.id,mocks.session.tenantId,undefined,draftNumber)?.files["Projeto Arquitetônico"][0].storagePath).toBe(file.storagePath);
      expect(screen.getByRole("button",{name:"Substituir projeto-qa.pdf"})).toBeEnabled();
      expect(mocks.remove).not.toHaveBeenCalled();
    }finally{cleanup();URL.createObjectURL=originalCreate;URL.revokeObjectURL=originalRevoke;}
  });
  it("V268 só apresenta erros após tentar gerar a guia de um novo projeto",()=>{
    render(<MemoryRouter initialEntries={["/externo/protocolar"]}><ProtocolarProjetoPage/></MemoryRouter>);
    expect(screen.queryByRole("button",{name:"Corrigir primeira pendência"})).not.toBeInTheDocument();
    expect(screen.queryByText("Pendências atuais · clique para corrigir")).not.toBeInTheDocument();
    expect(screen.queryByText("Pendente",{exact:true})).not.toBeInTheDocument();
    expect(screen.getAllByText("Em preenchimento",{exact:true})).toHaveLength(2);
    const submit=screen.getByRole("button",{name:"Gerar guia e pré-protocolo"});
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(screen.getByRole("button",{name:"Corrigir primeira pendência"})).toBeInTheDocument();
    expect(screen.getByRole("button",{name:/Projetos e Alvarás/})).toHaveFocus();
    expect(screen.getByText("Pendências atuais · clique para corrigir")).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.register).not.toHaveBeenCalled();
  });
  it("V268 Habite-se exibe abertura neutra e destaca somente após tentativa",()=>{
    render(<MemoryRouter initialEntries={["/externo/habite-se"]}><ProtocolarProjetoPage mode="habite-se"/></MemoryRouter>);
    const origin=screen.getByLabelText("Processo de aprovação / regularização de origem *");
    expect(origin).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("button",{name:"Corrigir primeira pendência"})).not.toBeInTheDocument();
    expect(screen.queryByText("Pendente",{exact:true})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Gerar guia e pré-protocolo"}));
    expect(origin).toHaveAttribute("aria-invalid","true");
    expect(screen.getByText("Pendências atuais · clique para corrigir")).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("V268 permite tentar com campos completos, mas foca o primeiro documento que falta sem criar cobrança",()=>{
    const draftNumber="PRE-QA-DOC-MISSING";
    const required=getChecklistTemplate(valid.tipo,mocks.session.tenantId)!.items.filter(item=>item.required);
    const files=Object.fromEntries(required.slice(1).map((item,index)=>[item.label,[{...file,id:`qa-${index}`,fileName:`doc-${index}.pdf`,storagePath:`qa/doc-${index}.pdf`}]]));
    saveProtocolDraft(mocks.session.id,mocks.session.tenantId,{draftNumber,entryMode:"projeto",form:valid,files,updatedAt:new Date().toISOString()});
    render(<MemoryRouter initialEntries={[`/externo/protocolar?rascunho=${draftNumber}`]}><ProtocolarProjetoPage/></MemoryRouter>);
    expect(screen.queryByRole("button",{name:"Corrigir primeira pendência"})).not.toBeInTheDocument();
    const submit=screen.getByRole("button",{name:"Gerar guia e pré-protocolo"});
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(screen.getByText(/Faltam documentos obrigatórios:/)).toBeInTheDocument();
    expect(document.getElementById(protocolDocumentId(required[0].label))).toHaveFocus();
    expect(screen.getByRole("button",{name:`Anexo: ${required[0].label}`})).toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.register).not.toHaveBeenCalled();
  });
  it("V268 remove o alerta assim que o último campo obrigatório é corrigido",()=>{
    const draftNumber="PRE-QA-LAST-FIELD";
    const required=getChecklistTemplate(valid.tipo,mocks.session.tenantId)!.items.filter(item=>item.required);
    const files=Object.fromEntries(required.map((item,index)=>[item.label,[{...file,id:`qa-${index}`,storagePath:`qa/doc-${index}.pdf`}]]));
    saveProtocolDraft(mocks.session.id,mocks.session.tenantId,{draftNumber,entryMode:"projeto",form:{...valid,titulo:""},files,updatedAt:new Date().toISOString()});
    render(<MemoryRouter initialEntries={[`/externo/protocolar?rascunho=${draftNumber}`]}><ProtocolarProjetoPage/></MemoryRouter>);
    const title=screen.getByLabelText("Título do projeto *");
    fireEvent.click(screen.getByRole("button",{name:"Gerar guia e pré-protocolo"}));
    expect(title).toHaveAttribute("aria-invalid","true");
    fireEvent.change(title,{target:{value:"Projeto corrigido"}});
    expect(title).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("button",{name:"Corrigir primeira pendência"})).not.toBeInTheDocument();
    expect(screen.queryByText("Pendências atuais · clique para corrigir")).not.toBeInTheDocument();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("substitui somente o arquivo escolhido e mantém os demais",async()=>{
    const sibling={...file,id:"attachment-2",fileName:"memorial-qa.pdf",storagePath:"qa/memorial.pdf"};
    const onFilesSelected=vi.fn();
    const {container}=render(<FileDropZone title="Projetos" description="Anexos" files={[file,sibling]} multiple appendMode replaceIndividual onFilesSelected={onFilesSelected}/>);
    const firstCard=screen.getByText(file.fileName).closest("[data-upload-file-card]")!;
    fireEvent.click(within(firstCard as HTMLElement).getByRole("button",{name:`Substituir ${file.fileName}`}));
    fireEvent.change(container.querySelector('input[type="file"]')!,{target:{files:[new File(["QA"],"novo.pdf",{type:"application/pdf"})]}});
    await waitFor(()=>expect(onFilesSelected).toHaveBeenCalledOnce());
    expect(onFilesSelected.mock.calls[0][0]).toEqual([expect.objectContaining({fileName:"novo.pdf"}),sibling]);
  });
});
