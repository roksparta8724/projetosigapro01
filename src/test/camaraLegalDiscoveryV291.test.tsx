import {describe,it,expect,vi,beforeEach} from "vitest";
import {render,screen,fireEvent,within} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {fetchCamaraLawPage,parseCamaraLawPage,camaraLawImportSource} from "../../server/camara-legal-discovery";
import {camaraDataUrl,parseCamaraSourceId,readCamaraLocalIndex,searchCamaraLaws} from "@/lib/camaraLegalDiscovery";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP} from "@/lib/urbanOfficialLegalSources";
const publicLaw={id:6282,categoria:"Leis Municipais",situacao:"Ativa (Não consta revogação expressa)",numero:2673,ano:2026,descricao:"Ementa de exemplo para teste de zoneamento&nbsp;.",data:"2026-01-27T00:00:00",private_field:"do not expose"};
const personnel={...publicLaw,id:6227,categoria:"Portarias",descricao:"Não incluir o ato de pessoal"};
const envelope={modulo:"legislacao",ano:2026,total:2,start_index:0,retornados:2,proximo:null,dados:[publicLaw,personnel]};
const data=()=>parseCamaraLawPage(envelope,2026,0,"2027-01-02T13:00:00Z");
const stub=vi.hoisted(()=>({consult:vi.fn(),import:vi.fn()}));
vi.mock("@/integrations/backend/officialLegalSourcesClient",()=>({getCamaraLegalIndex:stub.consult,importOfficialLaw:stub.import}));
import {CamaraLegalDiscoveryPanel} from "@/components/platform/CamaraLegalDiscoveryPanel";
describe("V291 - consulta de dados abertos",()=>{
 beforeEach(()=>vi.clearAllMocks());
 it("validates official schema, keeps only legal categories, does not expose personnel or mark as legally valid",()=>{
  const page=data();
  expect(page.laws).toHaveLength(1);
  expect(page.laws[0]).toMatchObject({sourceId:"camara-2026-0-6282",number:"2673",kind:"lei_ordinaria",date:"2026-01-27"});
  expect(JSON.stringify(page)).not.toMatch(/private_field|Não incluir/);
  expect(camaraLawImportSource(page.laws[0])).toMatchObject({id:"camara-law-6282",scope:"historico",number:"2673"});
  expect(searchCamaraLaws(page.laws,"ZONEAMENTO 2673/2026","todos")).toHaveLength(1);
  expect(searchCamaraLaws(page.laws,"2673","decreto")).toHaveLength(0);
 });
 it("rejects malformed dates as unknown and mismatches of requested year, duplicates or pagination",()=>{
  const d=parseCamaraLawPage({...envelope,dados:[{...publicLaw,data:"2026-02-31"},personnel]},2026,0,"2027-01-02T13:00:00Z");
  expect(d.laws[0].date).toBeNull();
  expect(()=>parseCamaraLawPage({...envelope,ano:2025},2026,0,"now")).toThrow();
  expect(()=>parseCamaraLawPage({...envelope,dados:[publicLaw,publicLaw]},2026,0,"now")).toThrow();
  expect(()=>parseCamaraLawPage({...envelope,total:300},2026,0,"now")).toThrow();
  expect(parseCamaraSourceId("camara-2026-0-6282")).toEqual({year:2026,offset:0,id:6282});
  expect(parseCamaraSourceId("camara-2026-2-6282")).toBeNull();
  expect(parseCamaraSourceId("camara-2026-0-https://foo")).toBeNull();
 });
 it("preserves known reviewed source and catches conflicting metadata",()=>{
  const law={...data().laws[0],id:1830,kind:"lei_complementar" as const,year:2009,number:"379",pdfUrl:"https://www.camaracampolimpo.sp.gov.br/legislacao/download-lei/1830/"};
  expect(camaraLawImportSource(law).id).toBe("lc-379-2009");
  expect(()=>camaraLawImportSource({...law,number:"123"})).toThrow("CAMARA_IDENTITY_CONFLICT");
 });
 it("restricts API to exact host and query; never retries on access denial",async()=>{
  const make=()=>new Response(JSON.stringify(envelope),{headers:{"content-type":"application/json"}});
  const url=camaraDataUrl(2026,0);
  const redirect=vi.fn().mockResolvedValueOnce(new Response(null,{status:301,headers:{location:url.replace("www.","")}})).mockResolvedValueOnce(make());
  expect((await fetchCamaraLawPage(2026,0,redirect)).laws).toHaveLength(1);
  const deny=vi.fn().mockResolvedValue(new Response(null,{status:403}));
  await expect(fetchCamaraLawPage(2026,0,deny)).rejects.toThrow("CAMARA_HTTP_403");
  expect(deny).toHaveBeenCalledTimes(1);
  for(const destination of [url.replace("2026","2025"),"https://evil.example/api",url+"&extra=1"]){
   const evil=vi.fn().mockResolvedValue(new Response(null,{status:302,headers:{location:destination}}));
   await expect(fetchCamaraLawPage(2026,0,evil)).rejects.toThrow("CAMARA_REDIRECT_INVALID");
   expect(evil).toHaveBeenCalledTimes(1);
  }
 });
 it("uses an explicit query, reveals only scoped data and gives the administrator a confirmed import result",async()=>{
  stub.consult.mockResolvedValue(data());
  stub.import.mockResolvedValue({status:"imported",revision:1,readyForAi:false});
  render(<MemoryRouter><CamaraLegalDiscoveryPanel municipalityId={CLP} role="prefeitura_admin"/></MemoryRouter>);
  expect(stub.consult).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Pesquisar acervo"}));
  fireEvent.change(screen.getByLabelText("Ano da norma"),{target:{value:"2026"}});
  fireEvent.click(screen.getByRole("button",{name:"Consultar Câmara"}));
  const title=await screen.findByRole("heading",{name:"Leis Municipais · 2673/2026"});
  const row=title.closest("article")!;
  expect(within(row).getByText("Conferir vigência")).toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button",{name:"Importar para conferência"}));
  await screen.findByText("Registrada para conferência · revisão 1");
  expect(stub.import).toHaveBeenCalledWith("camara-2026-0-6282");
 });
 it("has no import control for ordinary users and no local index for other tenants",async()=>{
  stub.consult.mockResolvedValue(data());
  const v=render(<MemoryRouter><CamaraLegalDiscoveryPanel municipalityId={CLP} role="analista"/></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:"Pesquisar acervo"}));
  fireEvent.change(screen.getByLabelText("Ano da norma"),{target:{value:"2026"}});
  fireEvent.click(screen.getByRole("button",{name:"Consultar Câmara"}));
  await screen.findByRole("heading",{name:"Leis Municipais · 2673/2026"});
  expect(screen.queryByRole("button",{name:"Importar para conferência"})).not.toBeInTheDocument();
  v.rerender(<MemoryRouter><CamaraLegalDiscoveryPanel municipalityId="other" role="prefeitura_admin"/></MemoryRouter>);
  expect(screen.queryByRole("heading",{name:"Acervo da Câmara Municipal"})).not.toBeInTheDocument();
 });
 it("reads a local JSON without transmitting, rejects wrong year and preserves source separation",async()=>{
  const file={size:100,text:async()=>JSON.stringify(envelope)};
  expect((await readCamaraLocalIndex(file,2026)).laws).toHaveLength(1);
  await expect(readCamaraLocalIndex(file,2025)).rejects.toThrow();
  await expect(readCamaraLocalIndex({size:9*1024*1024,text:vi.fn()},2026)).rejects.toThrow();
 });
 it("shows a helpful failure and dated verified references without claiming live results",async()=>{
  stub.consult.mockRejectedValue(Error("API indisponível"));
  render(<MemoryRouter><CamaraLegalDiscoveryPanel municipalityId={CLP} role="analista"/></MemoryRouter>);
  fireEvent.click(screen.getByRole("button",{name:"Pesquisar acervo"}));
  fireEvent.change(screen.getByLabelText("Ano da norma"),{target:{value:"2026"}});
  fireEvent.click(screen.getByRole("button",{name:"Consultar Câmara"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("API indisponível");
  await screen.findByText(/Referências da Câmara verificadas em 02\/01\/2027/);
  expect(screen.getByRole("heading",{name:"Leis Municipais · 2673/2026"})).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Importar para conferência"})).not.toBeInTheDocument();
 });
});
