import { useEffect, useRef } from "react";

type RefreshFunction = () => Promise<void>;

export function useLivePlatformRefresh(
  refreshRemoteStore: RefreshFunction,
  options?: {
    enabled?: boolean;
    intervalMs?: number;
    refreshOnMount?: boolean;
  },
) {
  const enabled = options?.enabled !== false;
  // Loading the operational store reads dozens of tables. Never poll it
  // every 1-4 seconds: live actions/focus/data-changed remain immediate.
  const intervalMs = Math.max(10000, options?.intervalMs ?? 30000);
  const refreshOnMount = options?.refreshOnMount !== false;
  const refreshRef = useRef(refreshRemoteStore);
  const inFlightRef = useRef(false);

  useEffect(() => {
    refreshRef.current = refreshRemoteStore;
  }, [refreshRemoteStore]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let disposed = false;
    let lastCompletedAt = 0;
    let mutationPending = false;

    const refresh = async (urgent = false) => {
      if (
        disposed ||
        (typeof document !== "undefined" && document.visibilityState !== "visible")
      ) {
        return;
      }

      if (inFlightRef.current) { if (urgent) mutationPending = true; return; }
      if (!urgent && Date.now() - lastCompletedAt < 2500) return;
      inFlightRef.current = true;
      try {
        await refreshRef.current();
      } catch (error) {
        console.warn("[SIGAPRO][LiveRefresh] Revalidação silenciosa indisponível.", error);
      } finally {
        inFlightRef.current = false;
        lastCompletedAt = Date.now();
        if (mutationPending && !disposed) { mutationPending = false; void refresh(true); }
      }
    };

    const refreshWhenVisible = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void refresh();
      }
    };

    const refreshAfterMutation = () => { void refresh(true); };
    if (refreshOnMount) void refresh();

    const timer = window.setInterval(refreshWhenVisible, intervalMs);
    window.addEventListener("focus", refreshWhenVisible);
    window.addEventListener("pageshow", refreshWhenVisible);
    window.addEventListener("online", refreshWhenVisible);
    window.addEventListener("sigapro:data-changed", refreshAfterMutation);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshWhenVisible);
      window.removeEventListener("pageshow", refreshWhenVisible);
      window.removeEventListener("online", refreshWhenVisible);
      window.removeEventListener("sigapro:data-changed", refreshAfterMutation);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [enabled, intervalMs, refreshOnMount]);
}
