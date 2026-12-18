import {describe,it,expect} from "vitest";
import {paginateHistoryRows,visibleHistorySelection,summarizeHistoryUnits} from "@/lib/historyQueuePagination";
import {readFileSync} from "node:fs";
describe("V83 — filas e seleção paginadas",()=>{
it("limita a renderização de milhares de movimentações e ajusta página após mudança dos dados",()=>{const rows=Array.from({length:10001},(_,i)=>({processId:String(i)}));expect(paginateHistoryRows(rows,0).rows).toHaveLength(20);expect(paginateHistoryRows(rows,500).rows).toEqual([{processId:"10000"}]);expect(paginateHistoryRows(rows.slice(0,3),500).page).toBe(0);expect(paginateHistoryRows([],2).rows).toEqual([]);});
it("nunca seleciona registros fora da página atual e remove duplicações",()=>{expect(visibleHistorySelection(["a","b","a","c"],[{processId:"a"},{processId:"c"}])).toEqual(["a","c"]);});
it("aplica paginação às três filas e ao histórico sem ampliar permissões",()=>{const ui=readFileSync("src/pages/saas/MovementHistoryPage.tsx","utf8");expect((ui.match(/renderDispatchList\(dispatchPage.rows/g)||[])).toHaveLength(3);expect(ui).toContain("historyPage.rows.map");expect(ui).toContain("visibleHistorySelection(selectedProcessIds,dispatchPage.rows).filter(mayOperate)");expect(ui).toContain("setQueuePage(page);clearSelection()");});
});
it("V84 limita seleção e operações de notificação à página, preservando ação global explícita",()=>{const ui=readFileSync("src/pages/saas/NotificationsPage.tsx","utf8");expect(ui).toContain("officialPage.rows.map");expect(ui).toContain("selectedVisibleIds.map((id) => markRead(id, true))");expect(ui).toContain("deleteNotifications(selectedVisibleIds)");expect(ui).toContain("inclusive as de outras páginas");expect(ui).toContain("Selecionar página");expect(ui).toContain("paginateHistoryRows(items,view");});

it("V85 pagina a busca e o histórico externo sem duplicar o protocolo exato",()=>{const history=readFileSync("src/pages/saas/ExternalHistoryPage.tsx","utf8");expect(history).toContain("historyPage.rows.map");expect(history).toContain("isExternallyVisibleHistoryEvent(entry)");expect(history).not.toContain('title="Aba atual"');const search=readFileSync("src/pages/saas/GlobalSearchPage.tsx","utf8");expect(search).toContain("filteredProcesses.filter(p=>p.id!==exactProcess?.id)");expect(search).toContain("protocolPage.rows.map");expect(search).toContain("institutionPage.rows.map");expect(search).toContain("userPage.rows.map");});

it("V86 mantém o laboratório fictício fora das dependências estáticas do detalhe de processo",()=>{const ui=readFileSync("src/pages/saas/ProcessDetailPage.tsx","utf8");const access=readFileSync("src/lib/qa04ArchitecturalAccess.ts","utf8");expect(ui).toContain('from "@/lib/qa04ArchitecturalAccess"');expect(ui).not.toContain('from "@/lib/qa04ArchitecturalFixture"');expect((ui.match(/await import\("@\/lib\/qa04ArchitecturalFixture"\)/g)||[])).toHaveLength(2);expect(access).not.toContain("jspdf");expect(access).toContain("input.isolatedQa === true");expect(readFileSync("vite.config.ts","utf8")).toContain("SIGAPRO_ENTRY_FOOTPRINT");});

it("V87 contabiliza 50000 movimentações sem repetir varreduras por unidade",()=>{const sectors=["Protocolo","Análise","Fiscalização"];const rows=Array.from({length:50000},(_,i)=>({to:sectors[i%3],from:sectors[(i+1)%3],currentFolder:sectors[(i+2)%3],dispatchStatus:i%2===0?"aguardando":"recebido"}));expect(summarizeHistoryUnits(sectors,rows)).toEqual(sectors.map(sector=>({sector,received:rows.filter(r=>r.to===sector).length,generated:rows.filter(r=>r.from===sector).length,awaiting:rows.filter(r=>r.currentFolder===sector&&r.dispatchStatus==="aguardando").length})));});
it("V87 mantém os controles de seleção somente na fila de notificações",()=>{const ui=readFileSync("src/pages/saas/NotificationsPage.tsx","utf8");expect(ui).toContain('action: visibleActions.has(notification.id)?');expect(ui).toContain('{view==="notificacoes"&&<label');const history=readFileSync("src/pages/saas/MovementHistoryPage.tsx","utf8");expect(history).toContain("operableIds.has(processId)");expect(history).toContain("summarizeHistoryUnits(sectorOptions,dispatchRows)");});

it("V88 restringe a pesquisa ao vínculo e à competência confirmados",async()=>{const {searchProcessVisible,searchDirectoryVisible,searchInstitutionVisible}=await import("@/lib/globalSearchAccess");const actor={id:"a",name:"A",email:"a@example.test",role:"profissional_externo",accountStatus:"active",accessLevel:1,municipalityId:"m",title:"Profissional"} as const;const p={id:"p",tenantId:"m",professionalProfileId:"a"} as import("@/lib/platform").ProcessRecord;expect(searchProcessVisible(actor,"m",p,[])).toBe(true);expect(searchProcessVisible(actor,"m",{...p,professionalProfileId:"b"},[])).toBe(false);expect(searchProcessVisible(actor,"m",{...p,tenantId:"other"},[])).toBe(false);expect(searchDirectoryVisible(actor,"m",actor)).toBe(false);expect(searchInstitutionVisible(actor,"m","m")).toBe(false);const internal={...actor,role:"prefeitura_admin" as const,accessLevel:3 as const};expect(searchProcessVisible(internal,"m",p,[])).toBe(true);expect(searchDirectoryVisible(internal,"m",actor)).toBe(true);expect(searchDirectoryVisible(internal,"m",{...actor,municipalityId:"other"})).toBe(false);expect(searchInstitutionVisible(internal,"m","other")).toBe(false);expect(searchProcessVisible({...internal,accountStatus:"blocked"},"m",p,[])).toBe(false);const owner={...actor,role:"property_owner" as const};expect(searchProcessVisible(owner,"m",p,[])).toBe(false);expect(searchProcessVisible(owner,"m",{...p,ownerProfileId:"a"},[])).toBe(true);});
it("V88 indexa marcadores e invalida a seleção de outra competência",()=>{const ui=readFileSync("src/pages/saas/MovementHistoryPage.tsx","utf8");expect(ui).toContain("markerIndex.get(item.processId)?.has(markerFilter)");expect(ui).toContain("selection.scope===selectionScope?selection.ids:[]");expect(readFileSync("src/pages/saas/GlobalSearchPage.tsx","utf8")).toContain("storeIdentityConfirmed?processes.filter");});

it("V91 mantém os componentes compartilhados compactos e os atalhos internos sem recarga de página",()=>{
 const empty=readFileSync("src/components/platform/EmptyState.tsx","utf8");
 const table=readFileSync("src/components/platform/TableCard.tsx","utf8");
 const quick=readFileSync("src/components/platform/QuickActionsCard.tsx","utf8");
 const stat=readFileSync("src/components/platform/StatCard.tsx","utf8");
 const metric=readFileSync("src/components/platform/MetricCard.tsx","utf8");
 const users=readFileSync("src/components/platform/CompactUserRegistry.tsx","utf8");
 expect(empty).toContain("bg-muted/30");
 expect(empty).toContain("whitespace-normal");
 expect(table).toContain("lg:max-w-[55%]");
 expect(table).toContain('<h2 className="sig-section-title');
 expect(quick).toContain("<Link to={action.href}>");
 expect(quick).toContain('!action.href.startsWith("//")');
 expect(quick).toContain("whitespace-normal");
 expect(stat).not.toContain("hover:-translate-y");
 expect(stat).toContain("min-h-[108px]");
 expect(metric).not.toContain("line-clamp-2");
 expect(metric).toContain("min-h-[120px]");
 expect(users).toContain('data-user-registry-name="true"');
 expect(users).toContain('truncate font-semibold leading-5 text-foreground');
 expect(users).toContain('title={user.name || "Usuário"}');
 expect(users).toContain('data-sigapro-user-details-row="true"');
});

it("V93 reduz a poluição administrativa e preserva a folha oficial",()=>{
 const master=readFileSync("src/pages/saas/MasterAdminPage.tsx","utf8");
 const tenant=readFileSync("src/pages/saas/TenantAdminPage.tsx","utf8");
 const ti=readFileSync("src/pages/saas/MunicipalTiAdministration.tsx","utf8");
 const thread=readFileSync("src/pages/saas/MunicipalCommunicationThread.tsx","utf8");
 const service=readFileSync("src/pages/saas/MunicipalServicesPage.tsx","utf8");
 const css=readFileSync("src/pages/saas/municipal-communications-premium.css","utf8");
 expect(master).toContain("Gerencie prefeituras, contratos e acessos da plataforma.");
 expect(tenant).toContain('overviewSubpage === "resumo" && session.role === "prefeitura_admin" && effectiveScopeId && <MunicipalExitPanel');
 expect(ti).toContain("Como funcionam as competências");
 expect(thread).toContain("communicationDate(item.createdAt)");
 expect(thread).toContain("MunicipalCommunicationPaper");
 expect(service).toContain('predialRoute&&mode==="admin"&&!create&&!detail');
 expect(service).toContain("Salvar checklist municipal");
 expect(css).toContain("V93 — consultation chrome only");
});

it("V95 mantém o contrato de contraste na validação da homologação",()=>{const gate=readFileSync("scripts/qa-preview-build-gate.mjs","utf8");expect(gate).toContain("src/test/semanticContrastV95.test.ts");expect(readFileSync("src/components/platform/SectionPanel.tsx","utf8")).toContain('data-section-panel-title="true"');});
