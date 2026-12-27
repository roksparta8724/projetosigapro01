import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const services = readFileSync("src/pages/saas/MunicipalServicesPage.tsx", "utf8");
const reurb = readFileSync("src/pages/saas/MunicipalReurbPage.tsx", "utf8");
const app = readFileSync("src/App.tsx", "utf8");

describe("V234 — navegação municipal imediata e sem pulsação", () => {
  it("preserva o workspace entre Numeração, Fiscalização e Cadastro", () => {
    expect(services).not.toContain("session.department+\":\"+pathname");
    expect(services).toContain("const routeScope=externalRoute?");
    expect(services).toContain("JSON.stringify([routeScope,query,offset");
    expect(services).toContain("previousRouteScope.current===routeScope");
  });

  it("reutiliza apenas leituras REURB escopadas e revalida em segundo plano", () => {
    expect(reurb.match(/useScopedSilentResource\([^\n]+,30000,30000\)/g)).toHaveLength(3);
    expect(app).toContain('() => import("@/pages/saas/MunicipalReurbPage")');
  });
});
