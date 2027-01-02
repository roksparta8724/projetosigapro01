import { describe, expect, it } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { getMunicipalLegalCatalog, filterLegalReferences, getAdditionalMunicipalImportReferences } from "@/lib/municipalLegalCatalog";
import { MunicipalLegalCatalogPanel } from "@/components/platform/MunicipalLegalCatalogPanel";
import { CAMPO_LIMPO_PAULISTA_MUNICIPALITY_ID as clp } from "@/lib/urbanOfficialLegalSources";
import { summarizeUrbanLegalReadiness } from "../../server/urban-legal-readiness";

const other="22222222-2222-4222-8222-222222222222";
const evidence={municipality_id:clp,evidence_id:"44444444-4444-4444-8444-444444444444",document_title:"LC 379/2009",document_sha256:"a".repeat(64),page_number:36,metric:"front_setback_m",excerpt:"Recuo frontal mínimo de cinco metros.",zone_code:"AIU2",use_code:"R",effective_from:"2025-01-01",effective_until:null,verification_method:"text_layer_verified"};
const rule={municipality_id:clp,status:"active",effective_from:"2025-01-01",zone_code:"AIU2",use_code:"R",rules:[{metric:"front_setback_m",limit:5,reference:"LC 379/2009, página 36"}]};
describe("V289 — central legislativa",()=>{
  it("isolates municipal and state references and preserves common federal sources",()=>{
    const items=getMunicipalLegalCatalog(clp,"SP");
    expect(items.length).toBeGreaterThanOrEqual(40);
    expect(items.map(i=>i.id)).toHaveLength(new Set(items.map(i=>i.id)).size);
    expect(items.every(item=>item.url.startsWith("https://"))).toBe(true);
    expect(items.some(i=>i.id==="clp-583-2022")).toBe(true);
    expect(items.find(i=>i.id==="lc-473-2014")?.status).toBe("historical");
    expect(items.find(i=>i.id==="minuta-lpuos-2026")?.status).toBe("proposal");
    const outside=getMunicipalLegalCatalog(other,"RJ");
    expect(outside.some(i=>i.jurisdiction==="Municipal"||i.jurisdiction==="Estadual")).toBe(false);
    expect(outside.some(i=>i.id==="br-13709-2018")).toBe(true);
    expect(getMunicipalLegalCatalog(other,"SP").some(i=>i.id==="sp-69118-2024")).toBe(true);
    expect(getAdditionalMunicipalImportReferences(other)).toEqual([]);
  });
  it("finds accented and punctuated terms and respects AND filters",()=>{
    const items=getMunicipalLegalCatalog(clp);
    expect(filterLegalReferences(items,"2527/2022","Municipal","Fiscalização e licenças").map(i=>i.id)).toEqual(["clp-2527-2022"]);
    expect(filterLegalReferences(items,"PÓLUICAO sonora","Municipal","Todos").map(i=>i.id)).toContain("clp-2527-2022");
    expect(filterLegalReferences(items,"13.709/2018","Federal","Todos").map(i=>i.id)).toEqual(["br-13709-2018"]);
    expect(filterLegalReferences(items,"Câmara","Federal","Meio ambiente")).toEqual([]);
  });
  it("lets users search, paginate, reset filters and open directly verified public sources",()=>{
    render(<MemoryRouter><MunicipalLegalCatalogPanel municipalityId={clp} state="SP" role="prefeitura_admin"/></MemoryRouter>);
    expect(screen.getByRole("heading",{name:"Biblioteca de referências legais"})).toBeInTheDocument();
    expect(screen.getByRole("link",{name:"Gerenciar acervo"})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Próxima"}));
    expect(screen.getByText("2 / 5")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Ex.: 379/2009, ruído, REURB"),{target:{value:"2527/2022"}});
    const row=screen.getByRole("heading",{name:"Lei 2.527/2022 — Poluição sonora"}).closest("article")!;
    expect(within(row).getByRole("link",{name:"Fonte oficial"})).toHaveAttribute("rel","noopener noreferrer");
    expect(within(row).getByText("Conferir vigência")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Limpar filtros"}));
    expect(screen.getByRole("button",{name:"Anterior"})).toBeDisabled();
  });
  it("does not expose the management link to ordinary staff",()=>{
    render(<MemoryRouter><MunicipalLegalCatalogPanel municipalityId={clp} role="analista"/></MemoryRouter>);
    expect(screen.queryByRole("link",{name:"Gerenciar acervo"})).not.toBeInTheDocument();
  });
  it("ranks matched evidence outside the first six rows and retains source provenance",()=>{
    const prior=Array.from({length:8},(_,i)=>({...evidence,page_number:i+1,document_title:"Lei de cadastro",excerpt:"Cadastro de imóvel municipal.",metric:"lot_area_m2"}));
    const answer=summarizeUrbanLegalReadiness([rule],[...prior,evidence],clp,"2027-01-01","qual recuo frontal");
    expect(answer.search).toEqual({matchedEvidence:1,activeScopeMatches:1,returned:1});
    expect(answer.citedEvidence[0]).toMatchObject({title:"LC 379/2009",page:36,activeScope:true,documentSha256:evidence.document_sha256});
  });
  it("never returns another municipality, expired, synthetic or unverified evidence",()=>{
    const answer=summarizeUrbanLegalReadiness([rule],[
      {...evidence,municipality_id:other},{...evidence,effective_until:"2026-01-01"},
      {...evidence,zone_code:"QA-FAKE"},{...evidence,document_title:"Lei fictícia QA sem validade legal"},
      {...evidence,verification_method:"unconfirmed"},{...evidence,document_title:"Minuta da LPUOS 2026"},{...evidence,document_title:"LC 473/2014 revogada"},
    ],clp,"2027-01-01","recuo");
    expect(answer.search).toEqual({matchedEvidence:0,activeScopeMatches:0,returned:0});
    expect(answer.citedEvidence).toEqual([]);
  });
  it("separates verified references from matching active scopes and rejects ambiguous active rules",()=>{
    const reference=summarizeUrbanLegalReadiness([], [evidence],clp,"2027-01-01","recuo");
    expect(reference.search?.activeScopeMatches).toBe(0);
    expect(reference.citedEvidence[0]?.activeScope).toBe(false);
    const ambiguous=summarizeUrbanLegalReadiness([rule,rule], [evidence],clp,"2027-01-01","recuo");
    expect(ambiguous.search?.activeScopeMatches).toBe(0);
    expect(summarizeUrbanLegalReadiness([rule],[evidence],clp,"2027-01-01","energia").citedEvidence).toEqual([]);
  });
});
