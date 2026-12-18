import {describe,it,expect,vi} from "vitest";
import {render,screen,cleanup} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {MunicipalIntegrationCenter} from "@/pages/saas/MunicipalIntegrationCenter";
import {afterEach} from "vitest";
const state=vi.hoisted(()=>({role:"prefeitura_admin",accessLevel:3,municipalityId:"municipality-a"}));
vi.mock("@/hooks/usePlatformSession",()=>({usePlatformSession:()=>({session:state})}));
vi.mock("@/hooks/useMunicipality",()=>({useMunicipality:()=>({name:"Prefeitura QA"})}));
vi.mock("@/lib/platform",()=>({can:()=>state.role==="prefeitura_admin"}));
vi.mock("@/components/platform/MunicipalCollectionSettings",()=>({MunicipalCollectionSettings:({municipalityId}:{municipalityId:string})=><div>Arrecadação real: {municipalityId}</div>}));
vi.mock("@/components/platform/MunicipalStorageSettings",()=>({MunicipalStorageSettings:({municipalityId}:{municipalityId:string})=><div>Armazenamento real: {municipalityId}</div>}));
vi.mock("@/components/platform/MunicipalCertificateReadiness",()=>({MunicipalCertificateReadiness:()=> <div>Política real</div>}));
vi.mock("@/pages/saas/MunicipalRegistrySources",()=>({MunicipalRegistrySources:()=> <div>Fontes reais</div>}));
afterEach(()=>{cleanup();Object.assign(state,{role:"prefeitura_admin",accessLevel:3,municipalityId:"municipality-a"});});
function open(section="",municipalityId="municipality-a"){return render(<MemoryRouter initialEntries={["/configuracoes?secao=ti-diagnostico"+(section?"&integracao="+section:"")]}><MunicipalIntegrationCenter municipalityId={municipalityId} canReadContacts canReadIncidents/></MemoryRouter>);}
describe("Central de integrações V44",()=>{
 it("mostra configuração mesmo sem conexão registrada",()=>{open();expect(screen.getAllByRole("link",{name:"Configurar e testar"})).toHaveLength(2);expect(screen.getByRole("link",{name:"Configurar fontes"}).getAttribute("href")).toContain("integracao=cadastro");});
 it.each([["arrecadacao","Arrecadação real: municipality-a"],["armazenamento","Armazenamento real: municipality-a"],["cadastro","Fontes reais"],["assinaturas","Política real"]])("reabre a configuração real de %s pelo URL",(id,expected)=>{open(id);expect(screen.getByText(expected)).toBeTruthy();expect(screen.getByRole("link",{name:"Todas as integrações"})).toBeTruthy();});
 it("não monta formulário bancário ao acessar diretamente como TI",()=>{state.role="setor_intersetorial";open("arrecadacao");expect(screen.queryByText(/Arrecadação real:/)).toBeNull();expect(screen.getByRole("alert")).toBeTruthy();});
 it("não monta formulário de outra prefeitura",()=>{open("armazenamento","municipality-b");expect(screen.queryByText(/Armazenamento real:/)).toBeNull();expect(screen.getByRole("alert")).toBeTruthy();});
 it("respeita nível de acesso financeiro",()=>{state.accessLevel=2;open("arrecadacao");expect(screen.queryByText(/Arrecadação real:/)).toBeNull();});
});
