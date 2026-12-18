import {describe,it,expect,vi,afterEach} from "vitest";
import {permitsSpeculativePreload,scheduleIdleWorkspacePreload} from "@/lib/idleWorkspacePreload";
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
describe("V130 — prefetch sem disputar a primeira página",()=>{
 it("não pré-carrega em rede lenta ou economia de dados",()=>{for(const effectiveType of ["slow-2g","2g","3g"])expect(permitsSpeculativePreload({effectiveType})).toBe(false);expect(permitsSpeculativePreload({saveData:true,effectiveType:"4g"})).toBe(false);expect(permitsSpeculativePreload({effectiveType:"4g"})).toBe(true);});
 it("espera a página real e não dispara imports em paralelo",async()=>{vi.useFakeTimers();vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");let ready=false;let resolve:()=>void=()=>{};const first=vi.fn(()=>new Promise<void>(r=>{resolve=r;})),second=vi.fn(async()=>{});const stop=scheduleIdleWorkspacePreload([first,second],()=>ready);await vi.advanceTimersByTimeAsync(3500);expect(first).not.toHaveBeenCalled();ready=true;await vi.advanceTimersByTimeAsync(3500);expect(first).toHaveBeenCalledOnce();await vi.advanceTimersByTimeAsync(5000);expect(second).not.toHaveBeenCalled();resolve();await vi.advanceTimersByTimeAsync(1200);expect(second).toHaveBeenCalledOnce();stop();});
 it("cancela agendamento ao desmontar",async()=>{vi.useFakeTimers();const load=vi.fn(async()=>{});const stop=scheduleIdleWorkspacePreload([load],()=>true);stop();await vi.advanceTimersByTimeAsync(10000);expect(load).not.toHaveBeenCalled();});
});
