import { useEffect, useLayoutEffect, useState } from "react";

export type AccountMenuViewport = "desktop" | "mobile";
type Opening<T> =
  | { scope: string; viewport: AccountMenuViewport; phase: "pending" }
  | { scope: string; viewport: AccountMenuViewport; phase: "open"; signature: string; content: T };

/** Publish the entire panel once both authorization reads and the real dock
 * are ready. A changed authoritative result closes the old snapshot instead
 * of appending/removing sections inside an already open menu. */
export function useAtomicAccountMenu<T>(
  scope: string,
  viewport: AccountMenuViewport,
  ready: boolean,
  content: T,
  signature: string,
) {
  const [opening,setOpening] = useState<Opening<T>|null>(null);
  const current = opening?.scope === scope && opening.viewport === viewport ? opening : null;
  const pending = current?.phase === "pending";
  const visible = current?.phase === "open" && current.signature === signature && ready ? current : null;

  useLayoutEffect(() => {
    setOpening(previous => {
      if (!previous) return previous;
      if (previous.scope !== scope || previous.viewport !== viewport) return null;
      if (previous.phase === "pending") {
        return ready ? {scope,viewport,phase:"open",signature,content} : previous;
      }
      return previous.signature === signature && ready ? previous : null;
    });
  }, [scope,viewport,ready,signature,content]);

  useEffect(() => {
    if (!pending) return;
    const cancelOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("[data-account-menu-trigger]")) setOpening(null);
    };
    const cancelEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpening(null);
    };
    document.addEventListener("pointerdown",cancelOutside,true);
    document.addEventListener("keydown",cancelEscape,true);
    return () => {
      document.removeEventListener("pointerdown",cancelOutside,true);
      document.removeEventListener("keydown",cancelEscape,true);
    };
  }, [pending]);

  function change(target: AccountMenuViewport, next: boolean) {
    if (target !== viewport) return;
    setOpening(previous => {
      const same = previous?.scope === scope && previous.viewport === target;
      if (!next) return same ? null : previous;
      if (same && previous?.phase === "pending") return null;
      return ready ? {scope,viewport:target,phase:"open",signature,content} : {scope,viewport:target,phase:"pending"};
    });
  }
  return {
    open: (target: AccountMenuViewport) => visible?.viewport === target,
    pending: (target: AccountMenuViewport) => pending && current?.viewport === target,
    content: visible?.content,
    change,
  };
}
