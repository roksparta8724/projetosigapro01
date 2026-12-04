import {describe,it,expect} from "vitest";
import {paginateHistoryRows,visibleHistorySelection} from "@/lib/historyQueuePagination";
import {readFileSync} from "node:fs";
describe("V83 — filas e seleção paginadas",()=>{
it("limita a renderização de milhares de movimentações e ajusta página após mudança dos dados",()=>{const rows=Array.from({length:10001},(_,i)=>({processId:String(i)}));expect(paginateHistoryRows(rows,0).rows).toHaveLength(20);expect(paginateHistoryRows(rows,500).rows).toEqual([{processId:"10000"}]);expect(paginateHistoryRows(rows.slice(0,3),500).page).toBe(0);expect(paginateHistoryRows([],2).rows).toEqual([]);});
it("nunca seleciona registros fora da página atual e remove duplicações",()=>{expect(visibleHistorySelection(["a","b","a","c"],[{processId:"a"},{processId:"c"}])).toEqual(["a","c"]);});
it("aplica paginação às três filas e ao histórico sem ampliar permissões",()=>{const ui=readFileSync("src/pages/saas/MovementHistoryPage.tsx","utf8");expect((ui.match(/renderDispatchList\(dispatchPage.rows/g)||[])).toHaveLength(3);expect(ui).toContain("historyPage.rows.map");expect(ui).toContain("visibleHistorySelection(selectedProcessIds,dispatchPage.rows).filter(mayOperate)");expect(ui).toContain("setQueuePage(page);clearSelection()");});
});
it("V84 limita seleção e operações de notificação à página, preservando ação global explícita",()=>{const ui=readFileSync("src/pages/saas/NotificationsPage.tsx","utf8");expect(ui).toContain("officialPage.rows.map");expect(ui).toContain("selectedVisibleIds.map((id) => markRead(id, true))");expect(ui).toContain("deleteNotifications(selectedVisibleIds)");expect(ui).toContain("inclusive as de outras páginas");expect(ui).toContain("Selecionar página");expect(ui).toContain("paginateHistoryRows(items,view");});
