// @vitest-environment jsdom
import {readFileSync} from "node:fs";
import {fireEvent,render,screen,cleanup} from "@testing-library/react";
import {MemoryRouter,Routes,Route} from "react-router-dom";
import {InstitutionalPage} from "@/pages/saas/InstitutionalPage";
import {commercialSolutions} from "@/lib/commercialSolutions";
import {afterEach,describe,expect,it,vi} from "vitest";
import {LandingHeader} from "@/components/landing/LandingHeader";
import {CommercialPage} from "@/pages/saas/CommercialPage";
import {CommercialProductTour,LandingCommercialShowcase} from "@/components/landing/LandingCommercialShowcase";
import {municipalPortalUrl} from "@/lib/municipalPortalUrl";
const {save}=vi.hoisted(()=>({save:vi.fn()}));
vi.mock("@/integrations/backend/platform",()=>({saveDemoContactRequest:save}));
afterEach(()=>{cleanup();save.mockReset();});
const read=(path:string)=>readFileSync(path,"utf8");
describe("SIGAPRO — central comercial e portais",()=>{
 it("exibe vendas, orçamento e soluções sem acesso operacional público",()=>{
 const click=vi.fn();render(<MemoryRouter><LandingHeader navItems={[]} onOpenDemo={click}/></MemoryRouter>);
 expect(screen.getByRole("link",{name:"SIGAPRO Municipal"})).toBeTruthy();expect(screen.getByText("Sistema Integrado de Gestão e Aprovação de Projetos")).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"Fale com Vendas"}));expect(click).toHaveBeenCalledTimes(1);
 expect(screen.getByRole("link",{name:/Orçamento/})).toHaveAttribute("href","/orcamento");
 expect(screen.getByRole("link",{name:"Soluções"})).toHaveAttribute("href","/solucoes");expect(screen.queryByRole("link",{name:/Portal da sua prefeitura|Acessar prefeitura/})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Abrir menu"}));expect(screen.getByRole("navigation",{name:"Menu móvel"})).toBeTruthy();
 });
 it("restringe redirecionamento ao domínio municipal e preserva o acesso administrativo",()=>{
 expect(municipalPortalUrl("campo-limpo")).toBe("https://campo-limpo.sigapromunicipal.com.br/acesso");
 expect(municipalPortalUrl("https://campo-limpo.sigapromunicipal.com.br/acesso")).toBe("https://campo-limpo.sigapromunicipal.com.br/acesso");
 for(const value of ["www","admin","https://evil.example","javascript:alert(1)","x.sigapromunicipal.com.br.evil.example","x.sigapromunicipal.com.br@evil.example","sigapromunicipal.com.br","https://foo"])expect(municipalPortalUrl(value)).toBeNull();
 const app=read("src/App.tsx");expect(app).toContain('path="/acesso" element={<AcessoPage />}');expect(app).toContain('explicitCommercialPreview');expect(app).toContain('path="/portais"');
 });
 it("registra orçamento com município, quantidade e interesse pelo formulário",async()=>{
 vi.spyOn(window,"scrollTo").mockImplementation(()=>{});
 save.mockResolvedValue("11111111-1111-4111-8111-111111111111");
 render(<MemoryRouter initialEntries={["/orcamento?plano=Institucional"]}><CommercialPage mode="quote"/></MemoryRouter>);
 const fill=(label:RegExp,value:string)=>fireEvent.change(screen.getByLabelText(label),{target:{value}});
 fill(/Nome completo/,"Pessoa de Teste");fill(/^E-mail/,"qa@example.invalid");fill(/Telefone/,"11999999999");fill(/Prefeitura \/ instituição/,"Prefeitura de Teste");fill(/Cargo ou função/,"Gestor");fill(/^Município/,"Município de Teste");fill(/^UF/,"SP");fill(/Usuários estimados/,"50");
 fireEvent.click(screen.getByLabelText(/Autorizo o uso/));fireEvent.click(screen.getByRole("button",{name:"Solicitar orçamento"}));
 await screen.findByText("Solicitação registrada");
 expect(save).toHaveBeenCalledTimes(1);expect(save.mock.calls[0][0]).toMatchObject({interest:"orcamento_sigapro",origin:"solicitacao_demonstracao",email:"qa@example.invalid"});
 expect(save.mock.calls[0][0].message).toContain("Usuários estimados: 50");expect(save.mock.calls[0][0].message).toContain("Plano de interesse: Institucional");
 });
 it("permite explorar módulos e setores e encaminha interesse ao orçamento",()=>{
 render(<MemoryRouter><CommercialProductTour/><LandingCommercialShowcase/></MemoryRouter>);
 fireEvent.click(screen.getByRole("button",{name:"Comunicações"}));expect(screen.getByRole("heading",{name:"Comunicações oficiais"})).toBeTruthy();expect(screen.getByText("Memorando — vistoria")).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"Gestão e Administração"}));expect(screen.getByRole("link",{name:"Solicitar proposta para esta área"})).toHaveAttribute("href","/orcamento?interesse="+encodeURIComponent("Comunicações oficiais"));
 expect(screen.getByRole("heading",{name:"Da primeira conversa à operação municipal."})).toBeTruthy();
 });
 it("pré-seleciona área de interesse no orçamento",()=>{vi.spyOn(window,"scrollTo").mockImplementation(()=>{});render(<MemoryRouter initialEntries={["/orcamento?interesse="+encodeURIComponent("Comunicações oficiais")]}><CommercialPage mode="quote"/></MemoryRouter>);expect(screen.getByRole("checkbox",{name:"Comunicações oficiais"})).toBeChecked();});
 it("renderiza catálogo e oito páginas específicas sem expor login",()=>{vi.spyOn(window,"scrollTo").mockImplementation(()=>{});expect(new Set(commercialSolutions.map(item=>item.slug)).size).toBe(8);for(const item of commercialSolutions){const view=render(<MemoryRouter initialEntries={["/solucoes/"+item.slug]}><Routes><Route path="/solucoes/:module" element={<InstitutionalPage/>}/></Routes></MemoryRouter>);expect(screen.getByRole("heading",{level:1,name:item.headline})).toBeTruthy();expect(screen.getByRole("link",{name:"Solicitar proposta"})).toHaveAttribute("href","/orcamento?interesse="+encodeURIComponent(item.interest));expect(view.container.querySelector('a[href="/acesso"]')).toBeNull();expect(view.container.querySelector('a[href="/portais"]')).toBeNull();view.unmount();}});
 it("usa RPC existente sem permitir leitura pública de contatos e remove dados simulados da home",()=>{
 const backend=read("src/integrations/backend/platformImpl.ts");const action=backend.split("export async function saveDemoContactRequest")[1].split("export async function loadPublicPlansCatalog")[0];
 expect(action).toContain('db.rpc("submit_demo_contact_request"');expect(action).not.toContain('.from("demo_contact_requests")');
 const home=read("src/pages/saas/LandingPage.tsx");expect(read("src/components/landing/LandingCommercialShowcase.tsx")).toContain("Prévia ilustrativa dos recursos · sem dados reais");expect(home).not.toContain("92%");expect(home).not.toContain("94%");expect(home).toContain("Comunicações oficiais");
 expect(read("src/pages/saas/PublicPlansPage.tsx")).not.toContain("planCatalog");
 });
});
