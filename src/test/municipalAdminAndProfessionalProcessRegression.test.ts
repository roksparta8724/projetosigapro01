import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  can,
  canAccessMunicipalArea,
  getRoleLandingPath,
  formatProfessionalProcessType,
  isProcessOwnedBySessionDepartment,
  processRecords,
  type SessionUser,
} from "@/lib/platform";

const admin: SessionUser = {
  id: "admin-readonly",
  name: "Administrador Prefeitura",
  role: "prefeitura_admin",
  accessLevel: 3,
  tenantId: "tenant-campo",
  municipalityId: "tenant-campo",
  title: "Administrador da Prefeitura",
  email: "admin@prefeitura.test",
  accountStatus: "active",
  userType: "Administrador",
  department: "Administracao Municipal",
};

describe("municipal admin operational boundary", () => {
  it("keeps municipal administration out of service workflow mutations", () => {
    expect(can(admin, "manage_tenant_users")).toBe(true);
    expect(can(admin, "manage_tenant_branding")).toBe(true);
    expect(can(admin, "manage_protocols")).toBe(false);
    expect(can(admin, "review_processes")).toBe(false);
    expect(can(admin, "dispatch_interdepartmental")).toBe(false);
    expect(can(admin, "manage_financial")).toBe(false);
    expect(can(admin, "manage_fiscal_financial")).toBe(false);
    expect(canAccessMunicipalArea(admin, "protocolos")).toBe(false);
    expect(canAccessMunicipalArea(admin, "analise")).toBe(false);
    expect(canAccessMunicipalArea(admin, "financeiro")).toBe(false);

    const sample = processRecords[0];
    if (sample) {
      expect(isProcessOwnedBySessionDepartment(admin, sample)).toBe(false);
    }
  });

  it("keeps a database guard versioned for the final deployment", () => {
    const migration = readFileSync(
      resolve(process.cwd(), "neon/migrations/20261014_prefeitura_admin_readonly_operational_guard.sql"),
      "utf8",
    );
    expect(migration).toContain("guard_prefeitura_admin_operational_write_v1");
    expect(migration).toContain("'processes'");
    expect(migration).toContain("'payment_guides'");
    expect(migration).toContain("'interdepartmental_dispatches'");
  });
});

describe("professional process workspace", () => {
  it("lands the professional directly on the process list", () => {
    expect(getRoleLandingPath("profissional_externo")).toBe("/dashboard");

    const tabs = readFileSync(resolve(process.cwd(), "src/lib/externalTabs.ts"), "utf8");
    expect(tabs).toContain('{ value: "controle", label: "Processos"');
    expect(tabs.indexOf('value: "controle"')).toBeLessThan(tabs.indexOf('value: "protocolar"'));
  });

  it("shows full cadastral data only to the linked professional and Urbanism analysis", () => {
    const detail = readFileSync(resolve(process.cwd(), "src/pages/saas/ProcessDetailPage.tsx"), "utf8");
    expect(detail).toContain("processBelongsToExternalProfessional(session, process)");
    expect(detail).toContain("isUrbanAnalysisViewer");
    expect(detail).toContain("canViewFullIdentity={canViewCompleteCadastro}");
    expect(detail).toContain("Governança administrativa da Prefeitura");
  });

  it("shows released finance information inside the professional process", () => {
    const detail = readFileSync(resolve(process.cwd(), "src/pages/saas/ProcessDetailPage.tsx"), "utf8");
    expect(detail).toContain('session.role === "profissional_externo" ||');
    expect(detail).toContain("Financeiro do processo");
    expect(detail).toContain("somente as guias liberadas oficialmente");
    expect(detail).toContain('isFinancialTestGuide(guide)');
    expect(detail).toContain('"Simulação QA — não paga em banco"');
    expect(detail).toContain('"Compensada no sistema"');
    expect(detail).not.toContain('guide.status === "compensada" ? "Pago / compensado" : "Em aberto"');
  });
});


describe("safe process exit routing", () => {
  it("never exits a process into another department's forbidden route", () => {
    const detail = readFileSync(
      resolve(process.cwd(), "src/pages/saas/ProcessDetailPage.tsx"),
      "utf8",
    );
    const start = detail.indexOf("const processExitPath =");
    const end = detail.indexOf("const protocolStartedAt", start);
    const block = detail.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(block).toContain('session.role === "prefeitura_admin"');
    expect(block).toContain('canAccessMunicipalArea(session, "analise")');
    expect(block).toContain('canAccessMunicipalArea(session, "financeiro")');
    expect(block).toContain('canAccessMunicipalArea(session, "protocolos")');
    expect(block).not.toContain("normalizedCurrentFolder");
  });
});

describe("Portuguese process type labels", () => {
  it("preserves accented words when capitalizing legacy process types", () => {
    expect(formatProfessionalProcessType("Aprovação de Projeto Comercial")).toBe("Aprovação De Projeto Comercial");
    expect(formatProfessionalProcessType("licença_ambiental")).toBe("Licença Ambiental");
    expect(formatProfessionalProcessType("área de construção")).toBe("Área De Construção");
    expect(formatProfessionalProcessType("aprovacao")).toBe("Aprovação de Projeto");
    expect(formatProfessionalProcessType("habitese")).toBe("Habite-se");
  });
});
