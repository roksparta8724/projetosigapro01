// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {MunicipalSignatureInbox} from "@/pages/saas/MunicipalSignatureInbox";
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc}}));
afterEach(()=>{cleanup();rpc.mockReset();});
describe("V40 — fila real de assinaturas",()=>{
 it("consulta fila pessoal e abre documento sem assinar pela seleção",async()=>{
 const id="11111111-1111-4111-8111-111111111111";
 rpc.mockResolvedValue({data:{total:1,rows:[{id,number:42,kind:"memorando",subject:"Expediente de teste",author_name:"Servidor QA"}]},error:null});
 render(<MemoryRouter><MunicipalSignatureInbox municipalityId="municipio-qa"/></MemoryRouter>);
 await screen.findByText("Expediente de teste");
 expect(rpc).toHaveBeenCalledWith("sigapro_signature_inbox_v40",{m:"municipio-qa",_filter:"mine",_offset:0});
 fireEvent.click(screen.getByRole("checkbox",{name:"Selecionar Expediente de teste"}));
 expect(screen.getByRole("link",{name:/Revisar selecionado/}).getAttribute("href")).toBe("/prefeitura/comunicacoes?caixa=sign&documento="+id);
 expect(rpc).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole("button",{name:"Solicitadas por mim"}));
 await waitFor(()=>expect(rpc).toHaveBeenLastCalledWith("sigapro_signature_inbox_v40",{m:"municipio-qa",_filter:"requested",_offset:0}));
 });
 it("não simula resultado em caso de erro",async()=>{
 rpc.mockResolvedValue({data:null,error:{message:"denied"}});
 render(<MemoryRouter><MunicipalSignatureInbox municipalityId="municipio-qa"/></MemoryRouter>);
 expect(await screen.findByRole("alert")).toBeTruthy();
 expect(screen.queryByRole("link",{name:/Revisar e assinar/})).toBeNull();
 });
});
