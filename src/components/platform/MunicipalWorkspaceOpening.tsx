import { useLayoutEffect, useRef } from "react";

/** The first visible page is the confirmed page, not its incomplete assembly.
 * Subsequent filters/refreshes leave the real workspace mounted. */
export function useMunicipalWorkspaceOpening(ready: boolean) {
  const revealed = useRef(false);
  useLayoutEffect(() => { if (ready) revealed.current = true; }, [ready]);
  return !revealed.current && !ready;
}

export function MunicipalWorkspaceOpening() {
  return (
    <section data-municipal-workspace-opening="true" role="status" aria-live="polite"
      className="flex min-h-[360px] items-start justify-center rounded-2xl px-4 pt-20"
      style={{animation:"none",transition:"none"}}>
      <span className="rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium text-muted-foreground shadow-sm">
        Consultando os registros autorizados…
      </span>
    </section>
  );
}
