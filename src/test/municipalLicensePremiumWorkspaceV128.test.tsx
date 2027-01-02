import {describe,it,expect,vi} from "vitest";
import {render,screen,fireEvent} from "@testing-library/react";
import {LicenseServiceCatalog,groupLicenseServices,searchLicenseServices} from "@/components/platform/LicenseServiceCatalog";
import {licenseCatalogTemplates} from "@/lib/municipalLicenses";
const items=licenseCatalogTemplates.map((item,i)=>({...item,active:i===0}));
describe("V128 catálogo operacional",()=>{
 it("preserva todas as modalidades e contabiliza apenas as habilitadas",()=>{const groups=groupLicenseServices(items);expect(groups.flatMap(x=>x.services)).toHaveLength(22);expect(groups.reduce((n,x)=>n+x.active,0)).toBe(1);});
 it("pesquisa sem acentos, por categoria e por palavras",()=>{expect(searchLicenseServices(items,"comercio ambulante","").map(x=>x.id)).toContain("ambulante");expect(searchLicenseServices(items,"","Eventos e reuniões").every(x=>x.category==="Eventos e reuniões")).toBe(true);});
 it("abre categorias em vez de mostrar 22 botões repetidos",()=>{const onCategory=vi.fn(),onOpen=vi.fn();const {rerender}=render(<LicenseServiceCatalog items={items} query="" category="" onCategory={onCategory} onQuery={()=>{}} onOpen={onOpen} canCreate/>);expect(screen.queryByText("Eventos temporários")).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:/Eventos e reuniões/}));expect(onCategory).toHaveBeenCalledWith("Eventos e reuniões");rerender(<LicenseServiceCatalog items={items} query="" category="Eventos e reuniões" onCategory={onCategory} onQuery={()=>{}} onOpen={onOpen} canCreate/>);fireEvent.click(screen.getByRole("button",{name:/Eventos temporários/}));expect(onOpen).toHaveBeenCalledWith(items[0]);expect(screen.getAllByText("Aguardando habilitação municipal").length).toBeGreaterThan(0);});
});
