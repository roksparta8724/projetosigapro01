import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { currentReleaseEntry, recoverStaleChunkOnce, withoutReleaseRecoveryParam, RELEASE_RECOVERY_PARAM } from "./lib/chunkRecovery";
import "./index.css";
import "./styles/surface-polarity.css";
import "./styles/premium-navigation-contrast.css";
import "./styles/institutional-premium-v3.css";
import "./styles/municipal-executive-v4.css";
import "./styles/dashboard-topbar-premium-v6.css";
import "./styles/sigapro-role-blue-contrast.css";
import "./styles/sigapro-premium-footer.css";
import "./styles/sigapro-operational-header-premium.css";
import "./styles/sigapro-finance-premium.css";
import "./styles/sigapro-inverse-workspace-premium.css";
import "./styles/sigapro-authenticated-dark-surface-audit.css";
import "./styles/municipal-users-premium-v7.css";
import "./styles/sigapro-mobile-legibility-20261121.css";
import "./styles/sigapro-mobile-cards-premium-20261124.css";
import "./styles/sigapro-adaptive-registries-20261124.css";
import "./styles/sigapro-shared-surface-contrast-20261124.css";
import "./styles/sigapro-navigation-continuity-20261127.css";
import "./styles/sigapro-premium-local-polarity-v22.css";
import "./styles/sigapro-municipal-surface-audit-20261202.css";
import "./styles/sigapro-stable-navigation-20261203.css";
import "./styles/sigapro-avatar-contrast-v58.css";
import "./styles/sigapro-operational-polish-v66.css";
import "./styles/sigapro-semantic-contrast-v95.css";
import "./styles/sigapro-external-payments-v96.css";
import "./styles/sigapro-mobile-identity-v98.css";
import "./styles/sigapro-responsive-workspace-v129.css";

// Remove only the internal recovery marker before persisting route continuity.
if(new URL(window.location.href).searchParams.has(RELEASE_RECOVERY_PARAM)){
  window.history.replaceState(window.history.state,"",withoutReleaseRecoveryParam(window.location.href));
}
if("serviceWorker" in navigator){
  navigator.serviceWorker.addEventListener("message",event=>{
    if(event.data?.type==="SIGAPRO_RELEASE_ENTRY_PROBE"&&event.ports[0]){
      event.ports[0].postMessage({entry:currentReleaseEntry()});
    }
  });
}

// Vite emits this event if a lazy screen points at a chunk removed by a
// newer deployment. Recover ONCE without exposing session data or showing
// the previous release's broken PortalFrame module error.
window.addEventListener("vite:preloadError", (event: Event) => {
  const payload = (event as Event & { payload?: unknown }).payload;
  // Keep the rejected lazy import visible to the boundary; swallowing it can
  // resolve React.lazy with an undefined module and cause a second error.
  recoverStaleChunkOnce(payload);
});

const CONTINUITY_KEY = "sigapro.refresh.continuity.v1";
const PLATFORM_SESSION_CACHE_KEY = "sigapro.platform.session.v1";
const LEGACY_REFRESH_KEYS = [
  "sigapro.navigation.state.v1",
  "sigapro.visual.snapshot.v4",
];

function currentLocationKey() {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

function currentIdentity() {
  try {
    const raw = window.localStorage.getItem(PLATFORM_SESSION_CACHE_KEY);
    const session = raw
      ? (JSON.parse(raw) as { id?: string; accountStatus?: string })
      : null;

    return session?.id &&
      session.accountStatus !== "blocked" &&
      session.accountStatus !== "inactive"
      ? String(session.id)
      : "";
  } catch {
    return "";
  }
}

function isInternalPath(pathname: string) {
  const publicPaths = ["/", "/inicio", "/apresentacao", "/planos-publicos"];
  const authPaths = ["/acesso", "/criar-conta", "/recuperar-senha"];

  return (
    !publicPaths.includes(pathname) &&
    !authPaths.includes(pathname) &&
    !pathname.startsWith("/cliente/")
  );
}

function persistRefreshContinuity() {
  if (!isInternalPath(window.location.pathname)) return;

  const userId = currentIdentity();
  if (!userId) return;

  try {
    window.sessionStorage.setItem(
      CONTINUITY_KEY,
      JSON.stringify({
        host: window.location.host,
        location: currentLocationKey(),
        userId,
        savedAt: Date.now(),
      }),
    );
  } catch {
    // Metadados de continuidade nunca podem interferir no carregamento da UI.
  }
}

function clearLegacyRefreshArtifacts() {
  try {
    for (const key of LEGACY_REFRESH_KEYS) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Storage pode estar indisponivel em navegacao privada.
  }

  document.documentElement.removeAttribute("data-sigapro-booting");
  document.documentElement.removeAttribute("data-sigapro-internal");

  const legacyOverlay = document.getElementById("sigapro-refresh-snapshot");
  legacyOverlay?.remove();
}

async function clearLocalDevelopmentCaches() {
  if (import.meta.env.PROD) return;

  try {
    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
  } catch (error) {
    console.warn("[SIGAPRO][DevBootstrap] Nao foi possivel remover Service Workers antigos.", error);
  }

  try {
    if ("caches" in window) {
      const cacheNames = await window.caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith("sigapro-enterprise-"))
          .map((name) => window.caches.delete(name)),
      );
    }
  } catch (error) {
    console.warn("[SIGAPRO][DevBootstrap] Nao foi possivel limpar caches antigos.", error);
  }
}

function renderBootstrapFailure(error: unknown) {
  console.error("[SIGAPRO][Bootstrap] Falha ao carregar a aplicacao.", error);
  // O aviso HTML anterior ao React não deve esconder o diagnóstico de erro real.
  document.documentElement.removeAttribute("data-sigapro-initial-render");
  document.getElementById("sigapro-preboot-recovery")?.remove();

  const root = document.getElementById("root");
  if (!root) return;

  const message =
    import.meta.env.DEV && error instanceof Error && error.message
      ? error.message
      : "O navegador nao conseguiu iniciar a aplicacao. Atualize a pagina para tentar novamente.";

  root.innerHTML = `
    <main style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--sig-initial-bg,#f5f7fb);font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a">
      <section style="width:min(620px,100%);border:1px solid #e2e8f0;border-radius:24px;background:#fff;padding:28px;box-shadow:0 24px 60px rgba(15,23,42,.10)">
        <div style="font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#b91c1c">Inicializacao protegida</div>
        <h1 style="margin:10px 0 0;font-size:22px;line-height:1.25">O SIGAPRO encontrou uma falha ao iniciar</h1>
        <p style="margin:12px 0 0;font-size:14px;line-height:1.65;color:#475569">A interface real nao foi substituida por um shell artificial. O erro tecnico abaixo fica disponivel apenas para diagnostico.</p>
        <pre style="margin:18px 0 0;max-height:240px;overflow:auto;white-space:pre-wrap;word-break:break-word;border-radius:16px;background:#0f172a;color:#f8fafc;padding:16px;font-size:12px;line-height:1.55">${String(message).replace(/</g, "&lt;").replace(/>/g, "&gt;")}</pre>
        <button type="button" onclick="window.location.reload()" style="margin-top:18px;border:0;border-radius:999px;background:#123f32;color:#fff;padding:11px 18px;font-size:13px;font-weight:700;cursor:pointer">Atualizar tela</button>
      </section>
    </main>
  `;
}

function scheduleLocalCacheMaintenance() {
  if (import.meta.env.PROD) return;

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      void clearLocalDevelopmentCaches();
    });
  });
}

function bootApplication() {
  clearLegacyRefreshArtifacts();

  if ("scrollRestoration" in window.history) {
    window.history.scrollRestoration = "auto";
  }

  const rootElement = document.getElementById("root");
  if (!rootElement) {
    renderBootstrapFailure(new Error("Elemento #root nao encontrado."));
    return;
  }

  try {
    const root = createRoot(rootElement);
    flushSync(() => {
      root.render(<App />);
    });

    // A camada HTML permanece sempre oculta no carregamento normal.
    // Desativar o fallback assim que o React realmente confirmar seu primeiro
    // nó (inclusive o status não visual de autorização), não por um RAF vazio.
    // Isso evita duas telas concorrentes quando a autenticação é demorada.
    let mountedObserver: MutationObserver | null = null;
    const finishBootstrap = () => {
      if (!document.documentElement.hasAttribute("data-sigapro-initial-render")) {
        mountedObserver?.disconnect();
        return;
      }
      // A screen-reader-only route pending status is technically a DOM child,
      // but it is not the page: clearing first-paint styling at that moment
      // created a visible white/colour jump before the actual workspace loaded.
      // Wait for genuine route content while leaving all permission gates intact.
      // Standalone public/error pages render a div containing a semantic
      // heading rather than PortalFrame or <main>. Count the real heading,
      // never the screen-reader-only Pending sentinel, as the first paint.
      if (!rootElement.querySelector(".sig-app-frame, main, form, h1, h2, [role='main'], [data-ui='page-shell']")) return;
      document.documentElement.removeAttribute("data-sigapro-initial-render");
      document.documentElement.removeAttribute("data-sigapro-boot-slow");
      mountedObserver?.disconnect();
    };
    mountedObserver = new MutationObserver(finishBootstrap);
    mountedObserver.observe(rootElement, { childList: true, subtree: true });
    window.requestAnimationFrame(finishBootstrap);

    scheduleLocalCacheMaintenance();
  } catch (error) {
    renderBootstrapFailure(error);
  }
}

window.addEventListener("beforeunload", persistRefreshContinuity, { capture: true });
window.addEventListener("pagehide", persistRefreshContinuity, { capture: true });
window.addEventListener("pageswap", persistRefreshContinuity as EventListener, { capture: true });

window.addEventListener("sigapro-platform-session-updated", () => {
  try {
    const raw = window.sessionStorage.getItem(CONTINUITY_KEY);
    const snapshot = raw
      ? (JSON.parse(raw) as { userId?: string })
      : null;

    if (snapshot?.userId && snapshot.userId !== currentIdentity()) {
      window.sessionStorage.removeItem(CONTINUITY_KEY);
    }
  } catch {
    window.sessionStorage.removeItem(CONTINUITY_KEY);
  }
});

// Registra também a rota corrente ANTES do primeiro render.
// Isso remove a dependência exclusiva de beforeunload/pagehide no F5:
// em navegadores que atrasam ou suprimem esses eventos, PermissionRoute e
// PlanModuleRoute já reconhecem imediatamente a mesma conta + mesma rota.
// O cache só é criado quando existe uma identidade local ativa e válida.
persistRefreshContinuity();

bootApplication();

// Uma primeira visita carrega JS/CSS ANTES do Service Worker ser instalado.
// Ao assumir a página, ele deve guardar também os bundles reais já carregados
// (inclusive a rota atual) para que a PRÓXIMA atualização não dependa da rede.
// É enviada apenas a lista de URLs estáticas em /assets/, nunca conteúdo,
// cookies, histórico, documentos nem dados autenticados.
function precacheLoadedPublicBundles() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker || typeof performance === "undefined") return;

  const urls: string[] = [];
  for (const entry of performance.getEntriesByType("resource")) {
    try {
      const url = new URL(entry.name, window.location.href);
      if (
        url.origin === window.location.origin &&
        url.pathname.startsWith("/assets/") &&
        /\.(?:m?js|css)$/i.test(url.pathname)
      ) {
        urls.push(url.href);
      }
    } catch {
      // Ignorar entradas de performance inválidas, sem bloquear a aplicação.
    }
  }

  if (urls.length > 0) {
    worker.postMessage({
      type: "SIGAPRO_PRECACHE_USED_ASSETS",
      urls: [...new Set(urls)].slice(-64),
    });
  }
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  // Register just after React's initial paint, not after ALL logo/avatar/chart
  // images finish loading. A slow image used to postpone SW installation until
  // after a user's first F5, forcing an uncached network document.
  const prepareWorkerAfterFirstPaint = () => {
    window.requestAnimationFrame(() => {
      navigator.serviceWorker.addEventListener("controllerchange", precacheLoadedPublicBundles, { once: true });
      navigator.serviceWorker
        .register("/sigapro-sw.js", { updateViaCache: "none" })
        .then((registration) => registration.update())
        .catch(() => {});
      precacheLoadedPublicBundles();
    });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", prepareWorkerAfterFirstPaint, { once: true });
  } else {
    prepareWorkerAfterFirstPaint();
  }
}
