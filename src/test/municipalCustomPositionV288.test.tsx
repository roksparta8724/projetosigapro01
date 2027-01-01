import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { readFileSync } from "node:fs";
import { MunicipalPositionInput } from "@/components/platform/MunicipalPositionInput";
import { MunicipalSelfPosition } from "@/components/platform/MunicipalSelfPosition";
import { municipalPositionTitles } from "@/lib/municipalPositionTitles";

const { command } = vi.hoisted(() => ({ command: vi.fn() }));
vi.mock("@/integrations/backend/municipalPositionClient", () => ({ municipalPositionCommand: command }));

describe("V288 — cargos e funções personalizados", () => {
  it("inclui os exemplos de Campo Limpo Paulista como sugestões, sem limitar os demais cargos", () => {
    expect(municipalPositionTitles).toContain("Assessor Governamental");
    expect(municipalPositionTitles).toContain("Assessor de Políticas Públicas");
    function Example() {
      const [title, setTitle] = useState("Assessor Governamental");
      return <><label htmlFor="cargo">Cargo</label><MunicipalPositionInput id="cargo" value={title} onChange={setTitle} /></>;
    }
    render(<Example />);
    const input = screen.getByLabelText("Cargo");
    expect(input).toHaveAttribute("list", "cargo-options");
    fireEvent.click(screen.getByRole("button", { name: "Escrever outro cargo ou função" }));
    expect(input).not.toHaveAttribute("list");
    expect(input).toHaveValue("Assessor Governamental");
    fireEvent.change(input, { target: { value: "Assessor de Gestão de Programas Municipais" } });
    fireEvent.click(screen.getByRole("button", { name: "Ver sugestões" }));
    expect(input).toHaveValue("Assessor de Gestão de Programas Municipais");
    expect(input).toHaveAttribute("list", "cargo-options");
  });
  it.each(["Assessor Governamental", "Assessor de Políticas Públicas", "Chefe de Unidade de Gestão Territorial"])("envia a nomenclatura completa %s para conferência oficial", async title => {
    command.mockReset();
    const identity = { municipalityId: "mun", profileId: "server", officialTitle: null };
    command.mockResolvedValueOnce({ ...identity, request: null }).mockResolvedValueOnce({
      ...identity, request: { id: "request", status: "pending", requestedTitle: title, requestedAt: "2027-01-01" },
    });
    render(<MunicipalSelfPosition municipalityId="mun" profileId="server" />);
    const field = await screen.findByLabelText("Cargo / função informado");
    await waitFor(() => expect(field).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Escrever outro cargo ou função" }));
    fireEvent.change(field, { target: { value: title } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar cargo / função" }));
    expect(await screen.findByText("Cargo informado e salvo. Aguarda conferência administrativa.")).toBeVisible();
    expect(command).toHaveBeenCalledWith("submit", "mun", { requested: title });
    expect(screen.getByText("Ainda não cadastrado")).toBeVisible();
  });
  it("usa a mesma opção livre nos quatro fluxos municipais", () => {
    for (const file of ["src/components/platform/MunicipalSelfPosition.tsx", "src/pages/saas/MunicipalStaffCreationPage.tsx", "src/pages/saas/TenantAdminPage.tsx", "src/pages/saas/MunicipalItPage.tsx"]) {
      expect(readFileSync(file, "utf8")).toContain("<MunicipalPositionInput");
    }
  });
});
