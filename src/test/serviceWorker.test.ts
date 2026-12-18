import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

type WorkerEvent = { waitUntil: (work: Promise<unknown>) => void };
type FetchEvent = { request: { method: string; mode: string; url: string }; respondWith: (work: Promise<unknown>) => void };

function loadWorker() {
  const listeners = new Map<string, (event: WorkerEvent & FetchEvent) => void>();
  const deleteCache = vi.fn(async () => true);
  const openCache = vi.fn(async () => ({ match: vi.fn(), put: vi.fn() }));
  const fetch = vi.fn(async () => "fresh-html");
  const self = {
    location: { origin: "https://municipio.sigapromunicipal.com.br" },
    addEventListener: (name: string, listener: (event: WorkerEvent & FetchEvent) => void) => listeners.set(name, listener),
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
  };

  runInNewContext(readFileSync(resolve(process.cwd(), "public/sigapro-sw.js"), "utf8"), {
    self,
    caches: {
      keys: async () => ["sigapro-enterprise-v1:app", "sigapro-enterprise-v2:assets", "sigapro-enterprise-v3:assets", "sigapro-enterprise-v4:assets", "sigapro-enterprise-v5:assets", "sigapro-enterprise-v5:avatars", "sigapro-enterprise-v7:assets", "sigapro-enterprise-v8:assets", "sigapro-enterprise-v9:assets", "sigapro-enterprise-v10:assets", "sigapro-enterprise-v10:public-html"],
      delete: deleteCache,
      open: openCache,
    },
    fetch,
    URL,
  });

  return { listeners, deleteCache, openCache, fetch };
}

describe("service worker do SIGAPRO", () => {
  it("usa cache apenas da versão pública validada; sem cache ainda consulta a rede", async () => {
    const worker = loadWorker();
    let response: Promise<unknown> | undefined;
    worker.listeners.get("fetch")?.({
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://municipio.sigapromunicipal.com.br/criar-conta",
      },
      respondWith: (work) => { response = work; },
    } as FetchEvent & WorkerEvent);

    expect(await response).toBe("fresh-html");
    expect(worker.fetch).toHaveBeenCalledWith(expect.objectContaining({ mode: "navigate" }), { cache: "no-store", credentials: "same-origin" });
    // Invalid or unverified responses must not trigger CacheStorage on the critical navigation path.
    expect(worker.openCache).not.toHaveBeenCalled();
  });

  it("remove o cache de HTML da versao anterior na ativacao", async () => {
    const worker = loadWorker();
    let activation: Promise<unknown> | undefined;
    worker.listeners.get("activate")?.({ waitUntil: (work) => { activation = work; } } as WorkerEvent & FetchEvent);

    await activation;
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v1:app");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v2:assets");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v3:assets");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v4:assets");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v5:assets");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v5:avatars");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v7:assets");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v8:assets");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v9:assets");
    expect(worker.deleteCache).toHaveBeenCalledWith("sigapro-enterprise-v10:public-html");
    expect(worker.deleteCache).not.toHaveBeenCalledWith("sigapro-enterprise-v10:assets");
    expect(worker.deleteCache).not.toHaveBeenCalledWith("sigapro-enterprise-v11:assets");
  });
});
