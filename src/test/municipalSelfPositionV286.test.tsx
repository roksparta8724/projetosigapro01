import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MunicipalSelfPosition, MunicipalPositionReview } from "@/components/platform/MunicipalSelfPosition";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/backend/municipalPositionClient", () => ({
  municipalPositionCommand: async (action: string, municipality: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await rpc("municipal_self_position_v286", { action, municipality, ...args });
    if (error) throw error;
    return data;
  },
}));
const m = "municipality-test", p = "profile-test";
const empty = { municipalityId: m, profileId: p, officialTitle: null, request: null };
const pending = { ...empty, request: { id: "request-1", requestedTitle: "Assessor Técnico", status: "pending", requestedAt: "2027-01-01" } };
const migration = readFileSync("neon/migrations/20270101_zz_municipal_self_position_v286.sql", "utf8");

describe("V286 — cargo informado no próprio perfil", () => {
  beforeEach(() => rpc.mockReset());
  it("salva a declaração e sinaliza a conferência, sem transformar o cargo em oficial", async () => {
    rpc.mockResolvedValueOnce({ data: empty }).mockResolvedValueOnce({ data: pending });
    render(<MunicipalSelfPosition municipalityId={m} profileId={p} />);
    const field = await screen.findByLabelText("Cargo / função informado");
    await waitFor(() => expect(field).not.toBeDisabled());
    fireEvent.change(field, { target: { value: "Assessor Técnico" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar cargo / função" }));
    expect(await screen.findByText("Cargo informado e salvo. Aguarda conferência administrativa.")).toBeVisible();
    expect(screen.getByText("Ainda não cadastrado")).toBeVisible();
    expect(rpc).toHaveBeenCalledWith("municipal_self_position_v286", { action: "submit", municipality: m, requested: "Assessor Técnico" });
    expect(screen.getByRole("button", { name: "Salvar cargo / função" })).toBeDisabled();
  });
  it("não aceita um retorno de conta diferente", async () => {
    rpc.mockResolvedValueOnce({ data: { ...empty, profileId: "another-profile" } });
    render(<MunicipalSelfPosition municipalityId={m} profileId={p} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("não corresponde à sua conta");
    expect(screen.getByRole("button", { name: "Salvar cargo / função" })).toBeDisabled();
  });
  it("administrador confirma o cargo e atualiza a fila", async () => {
    rpc.mockResolvedValueOnce({ data: { municipalityId: m, total: 1, rows: [{ id: "request-1", profileId: p, name: "Servidor QA", officialTitle: null, requestedTitle: "Assessor Técnico" }] } })
      .mockResolvedValueOnce({ data: { id: "request-1", status: "approved" } })
      .mockResolvedValueOnce({ data: { municipalityId: m, total: 0, rows: [] } });
    const refresh = vi.fn();
    render(<MunicipalPositionReview municipalityId={m} onApproved={refresh} />);
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar cargo" }));
    expect(await screen.findByText("Cargo confirmado e salvo no cadastro oficial.")).toBeVisible();
    expect(await screen.findByText("Nenhuma solicitação pendente para conferir.")).toBeVisible();
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("protege escopo e revisão própria e altera exclusivamente o cargo", () => {
    expect(migration).toContain("id=public.current_profile_id()");
    expect(migration).toContain("item.profile_id=actor.id");
    expect(migration).toContain("actor.municipality_id=m");
    expect(migration).toContain("SET position_title=item.requested_title,updated_at=now()");
    expect(migration).not.toMatch(/UPDATE public\.profiles\s+SET/i);
    expect(migration).not.toMatch(/UPDATE public\.municipal_ti_documents/i);
  });
  it("mantém Meu perfil no menu de apoio, inclusive em TI", () => {
    const portal = readFileSync("src/components/platform/PortalFrame.tsx", "utf8");
    const profile = readFileSync("src/pages/saas/PerfilPage.tsx", "utf8");
    expect(portal).toContain('key: "profile", to: "/perfil", label: "Meu perfil"');
    expect(portal).toContain('item.to!=="/perfil"');
    expect(profile).toContain('value: "cargo-funcao", label: "Cargo / função"');
  });
});
