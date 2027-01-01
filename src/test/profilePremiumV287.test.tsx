import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { municipalPositionCommand } from "@/integrations/backend/municipalPositionClient";
import { resolveProfileAvatarEditorUrl } from "@/lib/profileAvatarDisplay";
import { InternalTabs } from "@/components/platform/InternalTabs";
const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/integrations/backend/databaseClient", () => ({
  backendClient: { auth: { getSession } }, neonDataApiUrl: "https://qa.invalid/rest/v1",
}));
vi.mock("@/integrations/backend/config", () => ({ isNeonBackend: true }));
const fetchMock = vi.fn();
const profilePage = readFileSync("src/pages/saas/PerfilPage.tsx", "utf8");
describe("V287 — perfil institucional compacto", () => {
  beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset(); getSession.mockResolvedValue({ data: { session: { access_token: "qa-token" } } }); });
  afterEach(() => vi.unstubAllGlobals());
  it("envia os seis parâmetros JSON ao REST, tanto consulta como declaração", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ profileId: "qa" }) });
    await municipalPositionCommand("get", "qa-m");
    await municipalPositionCommand("submit", "qa-m", { requested: "Assessor Técnico" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://qa.invalid/rest/v1/rpc/municipal_self_position_v286");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer qa-token");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: "get", municipality: "qa-m", requested: null, request_id: null, note: null, page_number: 1 });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ action: "submit", municipality: "qa-m", requested: "Assessor Técnico" });
  });
  it("repete somente quando o servidor não encontrou a função; não repete uma gravação ambígua", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ code: "PGRST202", message: "Could not find the function" }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ profileId: "qa" }) });
    await expect(municipalPositionCommand("get", "qa-m")).resolves.toEqual({ profileId: "qa" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockReset().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(municipalPositionCommand("submit", "qa-m", { requested: "Fiscal" })).rejects.toThrow("Atualize a situação");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("não chama a API sem sessão e não apresenta mensagens técnicas brutas", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(municipalPositionCommand("get", "qa-m")).rejects.toThrow("Sessão segura indisponível");
    expect(fetchMock).not.toHaveBeenCalled();
    getSession.mockResolvedValue({ data: { session: { access_token: "qa-token" } } });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({ code: "other", message: "technical raw error" }) });
    await expect(municipalPositionCommand("get", "qa-m")).rejects.toThrow("Não foi possível confirmar");
  });
  it("abre a foto legada pela mesma rota segura, sem interpretar o tamanho inicial como edição", () => {
    const legacy = "https://project.supabase.co/storage/v1/object/public/avatars/photo.png";
    expect(resolveProfileAvatarEditorUrl(legacy)).toBe("/api/profile-avatar-open?source=" + encodeURIComponent(legacy));
    expect(resolveProfileAvatarEditorUrl("blob:some-image")).toBe("blob:some-image");
    expect(resolveProfileAvatarEditorUrl("https://supabase.co.evil.invalid/storage/v1/object/public/avatars/photo.png")).toBe("https://supabase.co.evil.invalid/storage/v1/object/public/avatars/photo.png");
    expect(profilePage).toContain("notifyOnAutoClamp={false}");
    const editor = readFileSync("src/components/platform/ImageFrameEditor.tsx", "utf8");
    expect(editor).toContain("!notifyOnAutoClamp || !bitmapReady");
    expect(editor).toContain('aria-label="Aumentar zoom" disabled={!bitmapReady}');
  });
  it("seleciona as seções compactas sem rolagem horizontal ou links fictícios", () => {
    const onChange = vi.fn();
    render(<MemoryRouter><InternalTabs items={[{ value: "dados-pessoais", label: "Dados pessoais" }, { value: "foto-identidade", label: "Foto do perfil" }]} value="dados-pessoais" onChange={onChange} wrap /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "Dados pessoais" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Foto do perfil" }));
    expect(onChange).toHaveBeenCalledWith("foto-identidade");
    expect(profilePage).not.toContain("Histórico da conta");
    expect(profilePage).not.toContain("Solicitar exclusão da conta");
    expect(profilePage).not.toContain("menuPreferencesCatalog");
    expect(profilePage).toContain('activeSection === "marca-plataforma" && isMasterRole');
    expect(profilePage).toContain('activeSection === "dados-profissionais" && showProfessionalData');
    expect(profilePage).toContain('imageUrl={avatarPreviewUrl}');
    expect(profilePage).not.toContain('imageUrl={avatarFiles[0].previewUrl}');
    expect(profilePage).toContain("do not replace the official profile email in advance");
  });
});
