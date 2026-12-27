import { useCallback, useEffect, useRef, useState } from "react";

type Snapshot<T> = { key: string; data?: T; error: string };
type Active = { key: string; refresh: (urgent?: boolean) => Promise<void> };
type ConfirmedCache = { data: unknown; expiresAt: number };

const confirmedCache = new Map<string, ConfirmedCache>();
const MAX_CONFIRMED_CACHE_ENTRIES = 32;

function cachedValue<T>(key: string, cacheMs: number): T | undefined {
  if (cacheMs <= 0) return undefined;
  const entry = confirmedCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) { confirmedCache.delete(key); return undefined; }
  confirmedCache.delete(key);
  confirmedCache.set(key, entry);
  return entry.data as T;
}

function cacheConfirmed<T>(key: string, data: T, cacheMs: number) {
  if (cacheMs <= 0) return;
  confirmedCache.delete(key);
  confirmedCache.set(key, { data, expiresAt: Date.now() + cacheMs });
  while (confirmedCache.size > MAX_CONFIRMED_CACHE_ENTRIES) {
    const oldest = confirmedCache.keys().next().value as string | undefined;
    if (!oldest) break;
    confirmedCache.delete(oldest);
  }
}

/** Keep the last confirmed read visible during revalidation, never across
 * account/municipality changes. An explicit refresh during a read is queued. */
export function useScopedSilentResource<T>(
  key: string | null,
  load: () => Promise<T>,
  intervalMs = 8000,
  cacheMs = 0,
) {
  const [snapshot, setSnapshot] = useState<Snapshot<T> | null>(() => {
    if (!key || cacheMs <= 0) return null;
    const entry = confirmedCache.get(key);
    return entry && entry.expiresAt > Date.now()
      ? { key, data: entry.data as T, error: "" } : null;
  });
  const active = useRef<Active | null>(null);
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    if (!key) { active.current = null; setSnapshot(null); return; }
    let disposed = false;
    let pending = false;
    let flight: Promise<void> | null = null;
    let lastCompleted = 0;
    const cached = cachedValue<T>(key, cacheMs);
    setSnapshot({ key, data: cached, error: "" });
    const run = (urgent = false): Promise<void> => {
      if (disposed) return Promise.resolve();
      if (flight) { if (urgent) pending = true; return flight; }
      if (!urgent && (document.visibilityState !== "visible" || Date.now() - lastCompleted < 1500)) return Promise.resolve();
      flight = (async () => {
        do {
          pending = false;
          try {
            const data = await loadRef.current();
            if (disposed) return;
            cacheConfirmed(key, data, cacheMs);
            if (!disposed) setSnapshot({ key, data, error: "" });
          } catch (cause) {
            if (!disposed) {
              if (cacheMs > 0) confirmedCache.delete(key);
              const error = cause instanceof Error ? cause.message : "Não foi possível atualizar os dados.";
              setSnapshot(previous => ({ key, data: previous?.key === key ? previous.data : undefined, error }));
            }
          }
          lastCompleted = Date.now();
        } while (pending && !disposed);
      })().finally(() => { flight = null; });
      return flight;
    };
    active.current = { key, refresh: run };
    const onVisible = () => { void run(); };
    const onMutation = () => { if (document.visibilityState === "visible") void run(true); };
    void run(true);
    const timer = window.setInterval(onVisible, intervalMs);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    window.addEventListener("sigapro:data-changed", onMutation);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      if (active.current?.refresh === run) active.current = null;
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      window.removeEventListener("sigapro:data-changed", onMutation);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [key, intervalMs, cacheMs]);

  const refresh = useCallback(() => {
    const current = active.current;
    return current && current.key === key ? current.refresh(true) : Promise.resolve();
  }, [key]);
  const current = key && snapshot?.key === key ? snapshot : null;
  return {
    data: current?.data,
    confirmed: current?.data !== undefined,
    loading: Boolean(key) && current?.data === undefined && !current?.error,
    error: current?.error ?? "",
    refresh,
  };
}
