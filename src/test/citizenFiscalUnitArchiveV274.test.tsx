import {clearMunicipalSessionCaches} from "@/lib/municipalSessionCache";
import {render,screen,within,fireEvent,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {vi,describe,it,expect,beforeEach} from "vitest";
import type {ReactNode} from "react";
import {readFileSync} from "node:fs";
const {rpc,loadActivity}=vi.hoisted(()=>({rpc:vi.fn(),loadActivity:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc}}));
vi.mock("@/lib/municipalRpcRecovery",()=>({callMunicipalRpc:(_name:string,_action:string,call:()=>Promise<unknown>)=>call(),municipalRpcMessage:()=> "Operação não confirmada."}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:{id:"fiscal-1",municipalityId:"municipality-1",role:"fiscal",department:"Fiscalização"}})}));
vi.mock("@/components/platform/PortalFrame",()=>({PortalFrame:({children}:{children:ReactNode})=><main>{children}</main>}));
vi.mock("@/components/platform/PageShell",()=>({PageShell:({children}:{children:ReactNode})=><>{children}</>}));
vi.mock("@/hooks/useRecordActivity",()=>({useRecordActivity:()=>({isUnread:()=>false}),markRecordActivity:loadActivity}));
import {CitizenFiscalChannelPage,FiscalAttachmentRegistry} from "@/pages/saas/CitizenFiscalChannelPage";
const id="11111111-1111-4111-8111-111111111111";
const base={id,number:1,subject:"Ocorrência de teste",address:"Rua fictícia",body:"Descrição preservada",author_name:"Pessoa fictícia",unit:"Fiscalização",created_at:"2026-12-29T11:00:00Z",updated_at:"2026-12-29T11:00:00Z",fiscal_markers:[]};
const file={id:"doc",filename:"Foto original.webp",content_type:"image/webp",size_bytes:50000,sha256:"a".repeat(64),actor:"Solicitante",created_at:base.created_at};
const workspace=(canStop:boolean,unitArchived=false)=>({canManage:true,canStop,unitArchived,markers:[]});
let archived=false,completed=false;
beforeEach(()=>{clearMunicipalSessionCaches();archived=false;completed=false;rpc.mockReset();rpc.mockImplementation(async (_name:string,{a,payload}:{a:string;payload:Record<string,unknown>})=>{
 const row={...base,status:completed?"concluida":"recebida",workspace:workspace(completed,archived)};
 if(a==="context")return{data:{mode:"fiscal",ready:true}};
 if(a==="list")return{data:{rows:Boolean(payload.unitArchived)===archived?[row]:[]}};
 if(a==="summary")return{data:{total:Boolean(payload.unitArchived)===archived?1:0,recebida:completed?0:1,em_analise:0,respondida:0,concluida:completed?1:0}};
 if(a==="detail")return{data:{case:row,events:[{id:"e",action:"recebida",actor:"Solicitante",body:"Registro preservado",created_at:base.created_at}]}};
 if(a==="attachment_list")return{data:{rows:[file]}};
 if(a==="workspace_follow_set"){archived=Boolean(payload.stopped);return{data:{ok:true,workspace:workspace(completed,archived)}};}
 throw Error("Unexpected action "+a);
});});
describe("V274 lista, marcadores e arquivo compartilhado da Fiscalização",()=>{
 it("exibe fotos em tabela, preserva autor e permite visualizar e baixar o mesmo arquivo",()=>{
  const open=vi.fn(),download=vi.fn();const {rerender}=render(<FiscalAttachmentRegistry attachments={[file]} disabled={false} onPreview={open} onDownload={download}/>);
  const table=screen.getByRole("table",{name:"Fotos e documentos do atendimento"});
  expect(within(table).getByText(file.filename)).toBeVisible();expect(within(table).getByText("Solicitante")).toBeVisible();
  fireEvent.click(within(table).getByRole("button",{name:"Visualizar "+file.filename}));expect(open).toHaveBeenCalledWith(file);
  fireEvent.click(within(table).getByRole("button",{name:"Baixar "+file.filename}));expect(download).toHaveBeenCalledWith(file);
  rerender(<FiscalAttachmentRegistry attachments={[file]} disabled onPreview={open} onDownload={download}/>);expect(within(table).getByRole("button",{name:"Visualizar "+file.filename})).toBeDisabled();
 });
 it("bloqueia o arquivo compartilhado de expediente recebido e mantém marcadores e histórico",async()=>{
  render(<MemoryRouter initialEntries={["/prefeitura/fiscalizacao/atendimentos"]}><CitizenFiscalChannelPage/></MemoryRouter>);
  const number=await screen.findByRole("button",{name:"FISC-000001/2026"});
  expect(screen.getByRole("button",{name:"Arquivar nesta unidade FISC-000001/2026"})).toBeDisabled();
  fireEvent.click(number);
  expect(await screen.findByText("Manifestação registrada")).toBeVisible();
  expect(screen.getByRole("button",{name:"Arquivar nesta unidade FISC-000001/2026"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Editar marcadores do atendimento"})).toBeEnabled();
  expect(screen.getByText("Registro preservado")).toBeVisible();
  expect(await screen.findByText(file.filename)).toBeVisible();
  expect(rpc.mock.calls.some(([,x])=>x.a==="workspace_follow_set")).toBe(false);
 });
 it("arquiva um concluído, mostra a fila compartilhada e restaura sem mudar número",async()=>{
  completed=true;
  render(<MemoryRouter initialEntries={["/prefeitura/fiscalizacao/atendimentos"]}><CitizenFiscalChannelPage/></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button",{name:"FISC-000001/2026"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"Arquivar nesta unidade FISC-000001/2026"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Arquivar nesta unidade FISC-000001/2026"}));
  expect(await screen.findByText("Atendimento arquivado nesta unidade. O protocolo e o histórico foram preservados.")).toBeVisible();
  await waitFor(()=>expect(screen.getByRole("button",{name:"Restaurar nesta unidade FISC-000001/2026"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Voltar à fila"}));
  fireEvent.click(screen.getByRole("button",{name:"Arquivados nesta unidade"}));
  expect(await screen.findByRole("button",{name:"FISC-000001/2026"})).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Restaurar nesta unidade FISC-000001/2026"}));
  await waitFor(()=>expect(screen.getByText("Nenhum atendimento arquivado nesta unidade.")).toBeVisible());
  fireEvent.click(screen.getByRole("button",{name:"Em acompanhamento"}));
  expect(await screen.findByRole("button",{name:"FISC-000001/2026"})).toBeVisible();
  expect(rpc.mock.calls.filter(([,x])=>x.a==="workspace_follow_set").map(([,x])=>x.payload)).toEqual([{id,stopped:true},{id,stopped:false}]);
 });
 it("migração somente acrescenta estado por unidade, bloqueia pendências e registra auditoria",()=>{
  const sql=readFileSync("neon/migrations/20261229_zzzz_fiscal_unit_archive_v274.sql","utf8");
  expect(sql).toContain("PRIMARY KEY(municipality_id,case_id,department_id)");
  expect(sql).toContain("real_phase<>'concluida'");expect(sql).toContain("case_unit_follow_audit_v217");
  expect(sql).toContain("WHERE c.id=rid AND c.municipality_id=m AND c.unit_id=dep FOR UPDATE OF c");
  expect(sql).toContain("IF NOT fiscal THEN");expect(sql).toContain("private.fiscal_archived_v74");
  expect(sql).not.toMatch(/UPDATE private\.citizen_fiscal_cases_v46|DELETE FROM|DROP TABLE|TRUNCATE/i);
 });
});
