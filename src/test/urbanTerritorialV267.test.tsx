import {readFileSync} from "node:fs";
import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {describe,expect,it,vi} from "vitest";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as city} from "@/lib/urbanOfficialLegalSources";
import {getTerritorialSources} from "@/lib/urbanTerritorialSources";
import {prepareTerritorialDrawing,validateTerritorialView,type TerritorialView} from "@/lib/urbanTerritorialView";
import {UrbanTerritorialPanel} from "@/components/platform/UrbanTerritorialPanel";
const mock=vi.hoisted(()=>({read:vi.fn()}));
vi.mock("@/integrations/backend/urbanTerritorialClient",()=>({readTerritorialView:mock.read}));
const base={municipalityId:city,asOf:"2026-12-29",purpose:"visualization_only" as const};
const result:TerritorialView={...base,status:"verified_map_available",version:"Versão 1",legalReference:"Norma municipal",sourceSha256:"a".repeat(64),featureCount:1,features:[{zoneCode:"Z1",geometry:{type:"Polygon",coordinates:[[[-47,-24],[-46,-24],[-46,-23],[-47,-23],[-47,-24]]]}}]};
describe("V267 cartografia municipal",()=>{
 it("utiliza fontes oficiais isoladas, separa as minutas e preserva a prévia real",()=>{
  const s=getTerritorialSources(city)!;expect(s.map.sha256).toHaveLength(64);expect(s.documents).toHaveLength(8);expect(s.proposals).toHaveLength(8);expect(s.proposals.every(p=>p.id.startsWith("proposta")||p.id==="minuta")).toBe(true);
  expect(getTerritorialSources("outra-prefeitura")).toBeNull();
  const image=readFileSync("public"+s.preview);expect(image.subarray(8,12).toString()).toBe("WEBP");expect(image.byteLength).toBeGreaterThan(10000);
 });
 it("recusa mapa de outro município, não conferido e coordenadas inválidas",()=>{
  expect(()=>validateTerritorialView(result,"outro")).toThrow();
  expect(()=>validateTerritorialView({...result,status:"awaiting_verified_map"},city)).toThrow();
  expect(()=>validateTerritorialView({...result,features:[{zoneCode:"Z1",geometry:{type:"Polygon",coordinates:[[[0,0],[1,0],[1,1],[0,0]]]}}]},city)).toThrow();
  expect(validateTerritorialView({...base,status:"awaiting_verified_map"},city).status).toBe("awaiting_verified_map");
 });
 it("converte geometria válida em desenho sem alterar fonte legal",()=>{
  const r=validateTerritorialView(result,city);const draw=prepareTerritorialDrawing(r.features!);expect(draw[0].path).toMatch(/^M.* Z$/);expect(draw[0].path).not.toMatch(/NaN|Infinity/);expect(draw[0].zoneCode).toBe("Z1");expect(r.features).toEqual(result.features);
 });
 it("mostra a prancha oficial e as minutas sem alegar georreferenciamento",async()=>{
  mock.read.mockResolvedValue({...base,status:"awaiting_verified_map"});render(<UrbanTerritorialPanel municipalityId={city}/>);
  fireEvent.click(screen.getByRole("button",{name:"Abrir mapa e fontes"}));expect(screen.getByAltText(/Anexo I do mapa/)).toBeTruthy();expect(screen.getByText(/Não é uma camada georreferenciada/)).toBeTruthy();
  expect(mock.read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Camada digital verificada"}));await waitFor(()=>expect(screen.getByText("Aguardando mapa vetorial oficial conferido")).toBeTruthy());
 });
 it("exibe polígonos e seletor somente quando a camada é verificada",async()=>{
  mock.read.mockResolvedValue(result);render(<UrbanTerritorialPanel municipalityId={city}/>);
  fireEvent.click(screen.getByRole("button",{name:"Abrir mapa e fontes"}));fireEvent.click(screen.getByRole("button",{name:"Camada digital verificada"}));
  await waitFor(()=>expect(screen.getByRole("img",{name:"Mapa esquemático de zonas verificadas"})).toBeTruthy());expect(screen.getByRole("button",{name:"Z1"})).toBeTruthy();
 });
});
