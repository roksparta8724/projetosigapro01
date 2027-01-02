import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { normalizeRoutePreloadPath } from "@/lib/routePreloadPath";

describe("Estabilidade de entrada e navegação em rotas SIGAPRO", () => {
  it.each([
    ["/", "/"],
    ["/prefeitura/financeiro/iptu/", "/prefeitura/financeiro/iptu"],
    ["/PREFEITURA/FISCALIZACAO/ATENDIMENTOS/", "/prefeitura/fiscalizacao/atendimentos"],
    ["/externo/controle/rascunhos/", "/externo/controle/rascunhos"],
    ["/processos/abc/documentos/xyz/visualizar/", "/processos/abc/documentos/xyz/visualizar"],
    ["/cliente/Municipio/", "/cliente/municipio"],
  ])("normaliza somente a seleção do chunk %s", (input, expected) => {
    expect(normalizeRoutePreloadPath(input)).toBe(expected);
  });
  it("usa o mesmo contrato no F5 e nas duas famílias de prefetch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app.match(/pathname = normalizeRoutePreloadPath\(pathname\);/g)).toHaveLength(2);
    expect(app).toContain("const initialPath = normalizeRoutePreloadPath(window.location.pathname);");
    expect(app).toContain('return import("@/pages/saas/ClientePortalPage");');
    expect(app).toContain('path="/cliente/:tenantSlug"');
  });
});
