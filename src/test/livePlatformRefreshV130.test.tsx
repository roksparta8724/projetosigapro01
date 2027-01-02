import {renderHook,act,cleanup} from "@testing-library/react";
import {describe,it,expect,vi,afterEach} from "vitest";
import {useLivePlatformRefresh} from "@/hooks/useLivePlatformRefresh";
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe("V130 — revalidação sem tempestade de consultas",()=>{
 it("agrupa foco e retorno à aba mas mantém atualização explícita",async()=>{vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");const fetch=vi.fn(async()=>{});renderHook(()=>useLivePlatformRefresh(fetch,{refreshOnMount:false}));await act(async()=>{window.dispatchEvent(new Event("focus"));});await act(async()=>{window.dispatchEvent(new Event("pageshow"));document.dispatchEvent(new Event("visibilitychange"));});expect(fetch).toHaveBeenCalledTimes(1);await act(async()=>{window.dispatchEvent(new Event("sigapro:data-changed"));});expect(fetch).toHaveBeenCalledTimes(2);});
 it("não perde uma mutação durante leitura em andamento",async()=>{vi.spyOn(document,"visibilityState","get").mockReturnValue("visible");let done:()=>void=()=>{};const fetch=vi.fn<()=>Promise<void>>().mockImplementationOnce(()=>new Promise<void>(r=>{done=r;})).mockResolvedValue(undefined);renderHook(()=>useLivePlatformRefresh(fetch,{refreshOnMount:false}));await act(async()=>{window.dispatchEvent(new Event("focus"));window.dispatchEvent(new Event("sigapro:data-changed"));window.dispatchEvent(new Event("sigapro:data-changed"));});expect(fetch).toHaveBeenCalledTimes(1);await act(async()=>{done();});expect(fetch).toHaveBeenCalledTimes(2);});
});
