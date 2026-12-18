import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync("src/pages/saas/MunicipalLicensesPage.tsx", "utf8");
const app = readFileSync("src/App.tsx", "utf8");

describe("V235 — Alvarás abre com o workspace definitivo", () => {
  it("antecipa a consulta combinada sem alterar a autorização original", () => {
    expect(page).toContain("export function preloadMunicipalLicenseWorkspace");
    expect(page).toContain('municipalLicense<{context:Context;list:');
    expect(page).toContain('m,"workspace_bootstrap"');
    expect(page).toContain("confirmedLicenseContext(context)");
    expect(page).not.toContain("localStorage.setItem");
  });

  it("restaura somente o snapshot da mesma conta, prefeitura e unidade", () => {
    expect(page).toContain('scope=[m,session.id,session.role,session.department].join(":")');
    expect(page).toContain("initialWorkspace?.context??null");
    expect(page).toContain("initialWorkspace?.listKey??\"\"");
    expect(page).toContain("licenseWorkspaceCache.delete(scope)");
  });

  it("aquece Alvarás logo após a área autenticada ficar disponível", () => {
    expect(app).toContain("module.preloadMunicipalLicenseWorkspace(municipalityId, scope)");
    expect(app).toContain("session.id === \"unknown\"");
  });
});
