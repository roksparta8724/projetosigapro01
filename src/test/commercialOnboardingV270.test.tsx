import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
const tenant=vi.hoisted(()=>({isReserved:false,inactive:false,subdomain:"qa"}));
vi.mock("@/hooks/useTenant",()=>({useTenant:()=>tenant}));
import { TenantNotFoundPage } from "@/pages/saas/TenantNotFoundPage";
import { NotFoundPage } from "@/pages/saas/NotFoundPage";

beforeEach(()=>{cleanup();tenant.isReserved=false;tenant.inactive=false;});

describe("V270 public navigation and commercial provisioning",()=>{
  it("provides a stable municipal not-found state without internal diagnostics or permanent skeletons",()=>{
    const {container}=render(<TenantNotFoundPage/>);
    expect(screen.getByRole("heading",{name:"Prefeitura não encontrada"})).toBeInTheDocument();
    expect(screen.getByRole("link",{name:"Página principal"})).toHaveAttribute("href",expect.stringMatching(/\/apresentacao$/));
    expect(screen.getByRole("button",{name:"Tentar novamente"})).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/TenantResolver|MunicipalityQuery|TenantMatch|Checklist|Tenant não localizado/);
    expect(container.querySelector(".animate-pulse")).toBeNull();
  });
  it("distinguishes inactive municipality and reserved address",()=>{
    tenant.inactive=true;
    const {rerender}=render(<TenantNotFoundPage/>);
    expect(screen.getByRole("heading",{name:"Portal municipal indisponível"})).toBeInTheDocument();
    tenant.isReserved=true;rerender(<TenantNotFoundPage/>);
    expect(screen.getByRole("heading",{name:"Endereço reservado"})).toBeInTheDocument();
  });
  it("404 page provides user guidance, not routing internals",()=>{
    render(<MemoryRouter><NotFoundPage/></MemoryRouter>);
    expect(screen.getByRole("heading",{name:"Página não encontrada"})).toBeInTheDocument();
    expect(screen.queryByText(/\/master/)).toBeNull();
    expect(screen.getByRole("link",{name:"Voltar para o início"})).toHaveAttribute("href","/");
  });
  it("new municipality uses an implantation status, stable UUID and commercial-only write path",()=>{
    const page=readFileSync("src/pages/saas/MasterAdminPage.tsx","utf8");
    const sql=readFileSync("neon/migrations/20261229_v270_commercial_onboarding.sql","utf8");
    expect(page).toContain('isCreatingNewInstitution && form.status !== "implantacao"');
    expect(page).toContain('newInstitutionIdRef.current = crypto.randomUUID()');
    expect(page).toContain('tenantId: isCreatingNewInstitution ? newInstitutionIdRef.current');
    expect(page).toContain('saveRemoteInstitutionSettings(nextSettings, { masterCommercialOnly: true })');
    expect(sql).toContain("public.is_master() IS DISTINCT FROM TRUE");
    expect(sql).toContain("Cadastre a Prefeitura em Implantação");
    expect(sql).toContain("general_settings=coalesce(general_settings,'{}'::jsonb)||_commercial");
    expect(sql).toContain("FROM PUBLIC,anonymous");
  });
});
