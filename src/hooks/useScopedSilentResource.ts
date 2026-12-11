import { useCallback, useEffect, useRef, useState } from "react";

type Snapshot<T> = { key: string; data?: T; error: string };
type Active = { key: string; refresh: (urgent?: boolean) => Promise<void> };

/** Keep the last confirmed read visible during revalidation, never across
 * account/municipality changes. An explicit refresh during a read is queued. */
export function useScopedSilentResource<T>(
  key: string | null,
  load: () => Promise<T>,
  intervalMs = 8000,
) {
  const [snapshot, setSnapshot] = useState<Snapshot<T> | null>(null);
  const active = useRef<Active | null>(null);
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; }, [load]);

  useEffect(() => {
    if (!key) { active.current = null; setSnapshot(null); return; }
    let disposed = false;
    let pending = false;
    let flight: Promise<void> | null = null;
    let lastCompleted = 0;
    setSnapshot({ key, error: "" });
    const run = (urgent = false): Promise<void> => {
      if (disposed) return Promise.resolve();
      if (flight) { if (urgent) pending = true; return flight; }
      if (!urgent && (document.visibilityState !== "visible" || Date.now() - lastCompleted < 1500)) return Promise.resolve();
      flight = (async () => {
        do {
          pending = false;
          try {
            const data = await loadRef.current();
            if (!disposed) setSnapshot({ key, data, error: "" });
          } catch (cause) {
            if (!disposed) {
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
  }, [key, intervalMs]);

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
