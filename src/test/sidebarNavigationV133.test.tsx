import {describe,it,expect} from "vitest";
import {render} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {FileText} from "lucide-react";
import {AppSidebar,type AppSidebarGroup} from "@/components/platform/AppSidebar";
import {normalizeSidebarGroups,sidebarDestinationKey,compactSidebarLabel} from "@/lib/sidebarNavigation";
const groups:AppSidebarGroup[]=[{title:"Operação",items:[{to:"/externo/alvaras",label:"Alvarás e Licenças",icon:FileText},{to:"/externo/controle",label:"Processos",icon:FileText,children:[{to:"/externo/controle",label:"Meus processos"},{to:"/externo/alvaras",label:"Alvarás e licenças"}]}]},{title:"Apoio",items:[{to:"/externo/alvaras/",label:"Alvarás",icon:FileText},{to:"/prefeitura/cadastro-imobiliario",label:"Cadastro Imobiliário / IPTU",icon:FileText,children:[{to:"/prefeitura/cadastro-imobiliario?secao=inscricoes",label:"Inscrições municipais"},{to:"/prefeitura/cadastro-imobiliario?secao=solicitacoes",label:"Solicitações"}]}]}];
describe("V133 — menu institucional sem destinos duplicados",()=>{
 it("mantém um destino único e todas as seções com query distintas",()=>{const out=normalizeSidebarGroups(groups);expect(out[0].items).toHaveLength(1);expect(out[0].items[0].children).toHaveLength(2);expect(out[1].items[0].children).toHaveLength(2);expect(sidebarDestinationKey("/a/?b=2&a=1")).toBe("/a?a=1&b=2");});
 it("mantém nome institucional completo e usa texto compacto",()=>{expect(compactSidebarLabel("Cadastro Imobiliário / IPTU")).toBe("Cadastro / IPTU");const {container}=render(<MemoryRouter><AppSidebar pathname="/externo/controle" groups={groups}/></MemoryRouter>);const aside=container.querySelector("aside.sig-sidebar-shell")!;expect(aside.querySelectorAll('a[href="/externo/alvaras"]')).toHaveLength(1);expect(aside.querySelector('[aria-label="Cadastro Imobiliário / IPTU"]')).toHaveTextContent("Cadastro / IPTU");});
 it("não remove entrada distinta apenas porque o nome se repete",()=>{const out=normalizeSidebarGroups([{title:"A",items:[{to:"/x",label:"Histórico",icon:FileText},{to:"/y",label:"Histórico",icon:FileText}]}]);expect(out[0].items).toHaveLength(2);});
});
