import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const read=(name:string)=>readFileSync("src/pages/saas/"+name+".tsx","utf8");
describe("V63 continuidade das páginas externas",()=>{
 it.each(["ExternalPortalPage","ExternalProcessControlPage","ExternalDraftsPage","ExternalPaymentsPage","ExternalHistoryPage","ExternalMessagesPage","ProtocolarProjetoPage","MunicipalServicesPage"])("%s usa a rota como fonte das abas",name=>expect(read(name)).toContain("persistInUrl={false}"));
 it("não remove registros da caixa enquanto a próxima consulta está em curso",()=>{const page=read("ExternalMunicipalCommunicationsPage");expect(page).not.toContain("setLoading(true);setLoaded(false);setRows([])");expect(page).toContain("disabled={loading||!loaded}");expect(page).toContain("session.municipalityId??session.tenantId");});
 it("mantém o estado de rascunhos dentro da lista, sem inserir um card transitório",()=>{const page=read("ExternalDraftsPage");expect(page).not.toContain("Atualizando seus processos em andamento...");expect(page).toContain("Consultando processos em andamento");});
 it("não reinicia a consulta da conversa por alteração apenas de rótulo",()=>expect(read("MunicipalCommunicationThread")).toContain("},[municipalityId,documentId,offset]);"));
});
