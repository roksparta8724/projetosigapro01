// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { InternalSectionNav } from "@/components/platform/PageLayout";
import { usePortalPageScroll } from "@/hooks/usePortalPageScroll";

const tabs = [
  { value: "/dashboard", label: "Visão geral" },
  { value: "/dashboard/processos", label: "Processos" },
  { value: "/dashboard/financeiro", label: "Financeiro" },
  { value: "/dashboard/operacional", label: "Operacional" },
  { value: "/dashboard/usuarios", label: "Usuários" },
];

function TestPage() {
  usePortalPageScroll();
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output data-testid="current-path">{location.pathname}{location.search}</output>
    <InternalSectionNav items={tabs} value={location.pathname} onChange={navigate} summaryFirst staticSelection />
    <button onClick={() => navigate("/prefeitura/processos")}>Abrir processos da prefeitura</button>
    <button onClick={() => navigate("/prefeitura/processos?pagina=2")}>Trocar filtro</button>
    <button onClick={() => navigate("/dashboard")}>Entrar no dashboard</button>
    <button onClick={() => navigate("/dashboard/usuarios", { replace: true })}>Substituir aba</button>
    <button onClick={() => navigate(-1)}>Voltar</button>
    <button onClick={() => navigate(1)}>Avançar</button>
  </>;
}

function setup(initial = "/dashboard") {
  let scrollY = 415;
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => { scrollY = 0; });
  render(<MemoryRouter initialEntries={[initial]}><TestPage /></MemoryRouter>);
  return { scrollTo, position: () => scrollY, setPosition: (value: number) => { scrollY = value; } };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("V280 — continuidade da rolagem entre as abas do dashboard", () => {
  it("permanece na posição clicada em todas as abas, incluindo Financeiro", () => {
    const { scrollTo, position } = setup();
    for (const tab of [...tabs.slice(1), tabs[0]]) {
      const button = screen.getByRole("button", { name: new RegExp(`^${tab.label}$`, "i") });
      fireEvent.click(button);
      expect(screen.getByTestId("current-path").textContent).toBe(tab.value);
      expect(button.getAttribute("aria-current")).toBe("page");
      expect(position()).toBe(415);
    }
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("preserva a posição em uma substituição de aba e na volta/avanço", () => {
    const { scrollTo, position } = setup("/dashboard/processos");
    fireEvent.click(screen.getByRole("button", { name: "Operacional" }));
    fireEvent.click(screen.getByRole("button", { name: "Substituir aba" }));
    expect(screen.getByTestId("current-path").textContent).toBe("/dashboard/usuarios");
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByTestId("current-path").textContent).toBe("/dashboard/processos");
    fireEvent.click(screen.getByRole("button", { name: "Avançar" }));
    expect(screen.getByTestId("current-path").textContent).toBe("/dashboard/usuarios");
    expect(position()).toBe(415);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("continua abrindo uma página diferente no topo, sem reiniciar ao filtrar", () => {
    const { scrollTo, position, setPosition } = setup("/dashboard/operacional");
    fireEvent.click(screen.getByRole("button", { name: "Abrir processos da prefeitura" }));
    expect(position()).toBe(0);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: "instant" });
    setPosition(220);
    fireEvent.click(screen.getByRole("button", { name: "Trocar filtro" }));
    expect(position()).toBe(220);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Entrar no dashboard" }));
    expect(position()).toBe(0);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    setPosition(155);
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByTestId("current-path").textContent).toBe("/prefeitura/processos?pagina=2");
    expect(position()).toBe(155);
  });

  it("não reinicia a posição na abertura direta ou recarga de uma aba", () => {
    const { scrollTo, position } = setup("/dashboard/financeiro");
    expect(position()).toBe(415);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
