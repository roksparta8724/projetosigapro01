import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {beforeEach,describe,expect,it,vi} from "vitest";
const stub=vi.hoisted(()=>({importLaw:vi.fn(),gazette:vi.fn()}));
vi.mock("@/integrations/backend/officialLegalSourcesClient",()=>({importOfficialLaw:stub.importLaw,getGazetteObservation:stub.gazette}));
import {OfficialLegalImportPanel,MunicipalGazettePanel} from "@/components/platform/OfficialLegalImportPanel";
import {CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as CLP} from "@/lib/urbanOfficialLegalSources";
describe("V290 — painel de importação e acompanhamento",()=>{
 beforeEach(()=>{vi.clearAllMocks();});
 it("keeps the panel compact, opens sources and reports failed and confirmed imports",async()=>{
  const refresh=vi.fn().mockResolvedValue(undefined);
  stub.importLaw.mockRejectedValueOnce(Error("PDF indisponível")).mockResolvedValueOnce({status:"imported",id:"law",revision:1,readyForAi:false});
  render(<OfficialLegalImportPanel municipalityId={CLP} records={[]} onRefresh={refresh}/>);
  expect(screen.queryByText(/LC 379\/2009 — Parcelamento/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Ver 18 fontes"}));
  const button=screen.getAllByRole("button",{name:"Importar PDF"})[0];
  fireEvent.click(button);await screen.findByText("PDF indisponível");
  await waitFor(()=>expect(button).not.toBeDisabled());fireEvent.click(button);
  await screen.findByText(/Importado · revisão 1/);
  await waitFor(()=>expect(refresh).toHaveBeenCalledTimes(2));
 });
 it("displays confirmed official edition, not a fabricated placeholder",async()=>{
  stub.gazette.mockResolvedValueOnce({observation:null,mode:"scheduled"}).mockResolvedValueOnce({observation:{edition:682,publishedOn:"2026-12-30",checkedAt:"2027-01-01T10:00:00Z",previousEdition:681,detectedAt:"2027-01-01T10:00:00Z"},mode:"live"});
  render(<MunicipalGazettePanel municipalityId={CLP}/>);
  await screen.findByText(/Aguardando a primeira verificação/);
  expect(await screen.findByText(/não é uma consulta ao vivo/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Consultar agora"}));
  await screen.findByText("Nº 682");expect(screen.queryByText(/não é uma consulta ao vivo/)).not.toBeInTheDocument();expect(screen.getByText("Publicação: 30/12/2026")).toBeInTheDocument();
 });
});
