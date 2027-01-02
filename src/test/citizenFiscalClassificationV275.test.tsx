import {clearMunicipalSessionCaches} from "@/lib/municipalSessionCache";
import {render,screen,within,fireEvent,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {vi,describe,it,expect,beforeEach} from "vitest";
import type {ReactNode} from "react";
import {readFileSync} from "node:fs";
const {rpc,loadActivity}=vi.hoisted(()=>({rpc:vi.fn(),loadActivity:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc}}));
vi.mock("@/lib/municipalRpcRecovery",()=>({callMunicipalRpc:(_name:string,_action:string,call:()=>Promise<unknown>)=>call(),municipalRpcMessage:()=> "Operação não confirmada."}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:{id:"fiscal-1",municipalityId:"municipality-1",role:mode==="fiscal"?"fiscal":"property_owner",department:"Fiscalização"}})}));
vi.mock("@/components/platform/PortalFrame",()=>({PortalFrame:({children}:{children:ReactNode})=><main>{children}</main>}));
vi.mock("@/components/platform/PageShell",()=>({PageShell:({children}:{children:ReactNode})=><>{children}</>}));
vi.mock("@/hooks/useRecordActivity",()=>({useRecordActivity:()=>({isUnread:()=>false}),markRecordActivity:loadActivity}));
import {CitizenFiscalChannelPage,FiscalAttachmentRegistry} from "@/pages/saas/CitizenFiscalChannelPage";
import {FISCAL_NATURES,FISCAL_CATEGORIES,validFiscalClassification,fiscalClassificationLabel} from "@/lib/fiscalClassification";
const id="11111111-1111-4111-8111-111111111111";
const ts="2026-12-29T11:00:00Z";
let mode="external",row:Record<string,unknown>|null=null,history:Record<string,unknown>[]=[];
const base={id,number:1,subject:"Ruído recorrente",address:"Rua fictícia",body:"Descrição original da ocorrência",author_name:"Pessoa fictícia",unit:"Fiscalização",created_at:ts,updated_at:ts,status:"recebida",workspace:{canManage:true,canStop:false,unitArchived:false,markers:[]},fiscal_markers:[]};
beforeEach(()=>{clearMunicipalSessionCaches();mode="external";row=null;history=[];rpc.mockReset();rpc.mockImplementation(async (_name:string,{a,payload}:{a:string;payload:Record<string,unknown>})=>{
 if(a==="context")return{data:{mode,ready:true}};
 if(a==="list")return{data:{rows:row?[row]:[]}};
 if(a==="summary")return{data:{total:row?1:0,recebida:row?1:0,em_analise:0,respondida:0,concluida:0}};
 if(a==="create"){row={...base,subject:payload.subject,address:payload.address,body:payload.body,nature_code:payload.natureCode,category_code:payload.categoryCode,reported_nature_code:payload.natureCode,reported_category_code:payload.categoryCode,occurrence_period:payload.occurrencePeriod};return{data:{id,number:1,created_at:ts}};}
 if(a==="detail")return{data:{case:row,events:[],classificationHistory:history}};
 if(a==="attachment_list")return{data:{rows:[]}};
 if(a==="classification_set"){row={...row,nature_code:payload.natureCode,category_code:payload.categoryCode};history=[{id:"audit",nature_code:payload.natureCode,category_code:payload.categoryCode,reason:payload.reason,actor:"Fiscal",created_at:ts}];return{data:{ok:true,nature_code:payload.natureCode,category_code:payload.categoryCode}};}
 throw Error("Unexpected action "+a);
});});
describe("V275 classificação das manifestações",()=>{
 it("mantém catálogo, códigos válidos e orientação em português",()=>{
 const sql=readFileSync("neon/migrations/20261229_zzzzz_fiscal_classification_v275.sql","utf8");
 for(const nature of FISCAL_NATURES)for(const cat of FISCAL_CATEGORIES){expect(validFiscalClassification(nature.code,cat.code)).toBe(true);expect(sql).toContain("'"+cat.code+"'");expect(cat.hint.length).toBeGreaterThan(25);}
 expect(validFiscalClassification("erro","ruido")).toBe(false);expect(fiscalClassificationLabel(null,null)).toBe("Sem classificação");
 });
 it("permite selecionar denúncia de som alto, orienta e registra os dados do cidadão",async()=>{
 render(<MemoryRouter initialEntries={["/externo/fiscalizacao"]}><CitizenFiscalChannelPage/></MemoryRouter>);
 const open=await screen.findByRole("button",{name:"Nova manifestação"});await waitFor(()=>expect(open).toBeEnabled());fireEvent.click(open);
 fireEvent.change(screen.getByLabelText(/Tipo de manifestação/),{target:{value:"denuncia"}});
 fireEvent.change(screen.getByLabelText(/Assunto da fiscalização/),{target:{value:"ruido"}});
 expect(screen.getByText(/Informe a origem do ruído/)).toBeVisible();
 fireEvent.change(screen.getByLabelText(/Resumo da ocorrência/),{target:{value:"Ruído recorrente"}});
 fireEvent.change(screen.getByLabelText(/Local da ocorrência/),{target:{value:"Rua fictícia"}});
 fireEvent.change(screen.getByLabelText(/Data, horário ou frequência/),{target:{value:"Sexta à noite"}});
 fireEvent.change(screen.getByLabelText(/Descrição da ocorrência/),{target:{value:"Descrição original da ocorrência"}});
 fireEvent.click(screen.getByRole("button",{name:"Enviar à Fiscalização"}));
 await waitFor(()=>expect(rpc.mock.calls.find(([,x])=>x.a==="create")?.[1].payload).toMatchObject({natureCode:"denuncia",categoryCode:"ruido",occurrencePeriod:"Sexta à noite",body:"Descrição original da ocorrência"}));
 expect(await screen.findByText(/Atendimento registrado e encaminhado à unidade/)).toBeVisible();
 expect(screen.getByText("Sexta à noite")).toBeVisible();
 expect(screen.queryByRole("button",{name:"Classificar atendimento"})).not.toBeInTheDocument();
 });
 it("filtra a fila e reclassifica com justificativa sem alterar o relato",async()=>{
 mode="fiscal";row={...base,nature_code:"reclamacao",category_code:"ruido",reported_nature_code:"reclamacao",reported_category_code:"ruido"};
 render(<MemoryRouter initialEntries={["/prefeitura/fiscalizacao/atendimentos"]}><CitizenFiscalChannelPage/></MemoryRouter>);
 const item=await screen.findByRole("button",{name:"FISC-000001/2026"});
 fireEvent.change(screen.getByLabelText("Filtrar assunto da fiscalização"),{target:{value:"ruido"}});
 await waitFor(()=>{for(const a of ["list","summary"])expect(rpc.mock.calls.some(([,x])=>x.a===a&&x.payload.categoryFilter==="ruido")).toBe(true);});
 await waitFor(()=>expect(item).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"FISC-000001/2026"}));
 fireEvent.click(await screen.findByRole("button",{name:"Classificar atendimento"}));
 fireEvent.change(screen.getByLabelText(/Tipo de manifestação/),{target:{value:"denuncia"}});
 fireEvent.change(screen.getByLabelText(/Assunto da fiscalização/),{target:{value:"comercio"}});
 expect(screen.getByRole("button",{name:"Salvar classificação"})).toBeDisabled();
 fireEvent.change(screen.getByLabelText(/Justificativa da alteração/),{target:{value:"Triagem confirma necessidade de apuração"}});
 fireEvent.click(screen.getByRole("button",{name:"Salvar classificação"}));
 expect(await screen.findByText("Classificação atualizada, com o relato original preservado.")).toBeVisible();
 expect(screen.getByText(/Classificação originalmente informada: Reclamação/)).toBeVisible();
 expect(screen.getByText("Descrição original da ocorrência")).toBeVisible();
 expect(screen.getByText("Histórico da classificação (1)")).toBeVisible();
 expect(rpc.mock.calls.find(([,x])=>x.a==="classification_set")?.[1].payload).toMatchObject({id,natureCode:"denuncia",categoryCode:"comercio",reason:"Triagem confirma necessidade de apuração"});
 });
});
