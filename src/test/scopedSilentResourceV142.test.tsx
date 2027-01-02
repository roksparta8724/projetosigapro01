// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useScopedSilentResource } from "@/hooks/useScopedSilentResource";
import { readFileSync } from "node:fs";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
describe("V142 — leitura de guias sem pulsação e isolada por sessão", () => {
  it("preserva valor confirmado durante revalidação e atualiza somente no retorno", async () => {
    let resolve!: (value: number[]) => void;
    const load = vi.fn<() => Promise<number[]>>().mockResolvedValueOnce([1, 2]).mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const { result } = renderHook(() => useScopedSilentResource("a", load));
    await act(async () => {});
    expect(result.current.data).toEqual([1, 2]);
    act(() => { void result.current.refresh(); });
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual([1, 2]);
    await act(async () => resolve([1]));
    expect(result.current.data).toEqual([1]);
  });
  it("não inventa zero antes da primeira consulta e mantém zero confirmado após erro", async () => {
    const load = vi.fn<() => Promise<number[]>>().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useScopedSilentResource("a", load));
    expect(result.current.confirmed).toBe(false);
    await act(async () => {});
    expect(result.current.confirmed).toBe(true);
    await act(async () => { await result.current.refresh(); });
    expect(result.current.data).toEqual([]);
    expect(result.current.error).toBe("offline");
    expect(result.current.loading).toBe(false);
  });
  it("ignora resposta de uma sessão anterior, mesmo quando chega por último", async () => {
    let resolveOld!: (value: number[]) => void;
    const old = () => new Promise<number[]>(r => { resolveOld = r; });
    const fresh = async () => [3];
    const { result, rerender } = renderHook(({ key, load }) => useScopedSilentResource(key, load), { initialProps: { key: "a", load: old } });
    rerender({ key: "b", load: fresh });
    await act(async () => {});
    expect(result.current.data).toEqual([3]);
    await act(async () => resolveOld([99]));
    expect(result.current.data).toEqual([3]);
  });
  it("serializa leituras e mantém atualização explícita posterior", async () => {
    let finish!: (value: number[]) => void;
    const load = vi.fn<() => Promise<number[]>>().mockImplementationOnce(() => new Promise(r => { finish = r; })).mockResolvedValueOnce([2]);
    const { result } = renderHook(() => useScopedSilentResource("a", load));
    act(() => { void result.current.refresh(); void result.current.refresh(); });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => finish([1]));
    expect(load).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual([2]);
  });
  it("restaura somente o cache confirmado e escopado enquanto revalida em silêncio", async () => {
    const key = "municipio:usuario:habitação:contexto-cache";
    const first = renderHook(() => useScopedSilentResource(key, async () => [7], 30000, 30000));
    await act(async () => {});
    expect(first.result.current.data).toEqual([7]);
    first.unmount();
    let finish!: (value: number[]) => void;
    const second = renderHook(() => useScopedSilentResource(key, () => new Promise(r => { finish = r; }), 30000, 30000));
    expect(second.result.current.data).toEqual([7]);
    expect(second.result.current.loading).toBe(false);
    await act(async () => finish([8]));
    expect(second.result.current.data).toEqual([8]);
  });
  it("usa leitura confirmada no indicador e não mostra sucesso vazio antes da consulta", () => {
    const page = readFileSync("src/pages/saas/ProtocolDeskPage.tsx", "utf8");
    expect(page).toContain("paymentSummaryConfirmed ? pendingProtocolPayments.length + pendingPreprotocolPayments.length");
    expect(page).toContain("paymentSummaryConfirmed && !preprotocolPaymentsError");
    expect(page).not.toContain("setPreprotocolPaymentsLoading(true)");
  });
});

it("V242 descarta o histórico da sessão inclusive se a mesma conta voltar",async()=>{
 const {clearMunicipalSessionCaches}=await import("@/lib/municipalSessionCache");
 let late!:(value:number[])=>void;
 let fresh!:(value:number[])=>void;
 const read=vi.fn<()=>Promise<number[]>>()
  .mockResolvedValueOnce([1])
  .mockImplementationOnce(()=>new Promise(resolve=>{late=resolve;}))
  .mockImplementationOnce(()=>new Promise(resolve=>{fresh=resolve;}));
 const {result}=renderHook(()=>useScopedSilentResource("scope-242",read,30000,30000));
 await act(async()=>{});
 expect(result.current.data).toEqual([1]);
 act(()=>{void result.current.refresh();});
 act(()=>clearMunicipalSessionCaches());
 expect(result.current.data).toBeUndefined();
 await act(async()=>fresh([2]));
 await act(async()=>late([3]));
 expect(result.current.data).toEqual([2]);
 const next=renderHook(()=>useScopedSilentResource("scope-242",()=>new Promise(()=>{}),30000,30000));
 expect(next.result.current.data).toEqual([2]);
});

it.each(["permission denied for function municipal_reurb_v157","JWT expired","Acesso não autorizado","HTTP 403","Consulta não confirmada"])("V242 remove imediatamente o dado após %s",async message=>{
 const read=vi.fn().mockResolvedValueOnce([1]).mockRejectedValueOnce(Error(message));
 const {result}=renderHook(()=>useScopedSilentResource("permission-242",read,30000,30000));
 await act(async()=>{});
 expect(result.current.confirmed).toBe(true);
 await act(async()=>{await result.current.refresh();});
 expect(result.current.confirmed).toBe(false);
 expect(result.current.error).not.toMatch(/municipal_reurb_v157|JWT/);
 expect(read).toHaveBeenCalledTimes(2);
});
