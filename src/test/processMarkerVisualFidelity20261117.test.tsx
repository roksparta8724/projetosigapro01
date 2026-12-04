// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PremiumProcessRegistry } from "@/components/platform/PremiumProcessRegistry";
import { CompactProcessRegistry } from "@/components/platform/CompactProcessRegistry";
import type { ProcessRecord } from "@/lib/platform";

const item = (id: string, options: Record<string, unknown> = {}) => ({
  id, protocol: "PM-2026-" + id.padStart(5, "0"), municipalityId: "municipality-1",
  title: "Licenciamento Urbanístico", status: "analise_tecnica", ownerName: "Proprietário",
  analysis: { assignedTo: "Analista" }, tags: [], requirements: [], dispatches: [], timeline: [],
  payment: { status: "confirmado", guides: [] },
  sla: { currentStage: "Análise Urbanística", dueDate: "24/11/2026", hoursRemaining: 60, breached: false },
  ...options,
}) as unknown as ProcessRecord;
const source = (name: string) => readFileSync(name, "utf8");

describe("SIGAPRO — marcadores com cores semânticas e layout real do controle", () => {
  it("não inventa marcadores de situação, mesmo com pendências",()=>{
    const record=item("2",{sla:{breached:true,currentStage:"Análise Urbanística"},payment:{status:"pendente",guides:[{status:"pendente"}]},requirements:[{status:"aberta",visibility:"interno"}]});
    const {container}=render(<MemoryRouter><CompactProcessRegistry processes={[record]}/></MemoryRouter>);
    expect(container.querySelectorAll('[data-marker-origin]')).toHaveLength(0);
    expect(screen.getByText("1 exig.")).toBeInTheDocument();
    expect(screen.getByText("1 guia(s)")).toBeInTheDocument();
    expect(container.querySelector(".sig-process-status")).toBeInTheDocument();
  });
  it("preserva os três marcadores pessoais, cores e símbolos",()=>{
    const record=item("3",{tags:["Retorno::gold","⭐ Favorito::cyan","📍 Vistoria::violet"]});
    const {container}=render(<MemoryRouter><CompactProcessRegistry processes={[record]}/></MemoryRouter>);
    const saved=Array.from(container.querySelectorAll<HTMLElement>('[data-marker-origin="saved"]'));
    expect(saved).toHaveLength(3);
    expect(saved.map(el=>el.title)).toEqual(["Retorno","Favorito","Vistoria"]);
    expect(saved[0]).toHaveStyle({color:"#ca8a04"});
    expect(saved[1].querySelector(".sig-reference-custom-emoji")).toHaveTextContent("⭐");
    expect(saved[2].querySelector(".sig-reference-custom-emoji")).toHaveTextContent("📍");
    expect(container.querySelector('[data-marker-origin="automatic"]')).toBeNull();
    expect(record.tags).toHaveLength(3);
  });
  it("preserva marcadores antigos adicionais no menu, sem apagar dados",()=>{
    const record=item("8",{tags:["Prioridade::red","Retorno::blue","Favorito::cyan","Concluído::green"]});
    const {container}=render(<MemoryRouter><CompactProcessRegistry processes={[record]}/></MemoryRouter>);
    expect(container.querySelectorAll('[data-marker-origin="saved"]')).toHaveLength(3);
    expect(container.querySelectorAll('[aria-label^="Ver "][aria-label$=" do processo"]')).toHaveLength(2);
    expect(record.tags).toHaveLength(4);
  });

  it("os filtros da referência trabalham com status, guias e etapas reais", () => {
    const records = [
      item("10", { payment: { status: "pendente", guides: [{ status: "pending" }] } }),
      item("11", { requirements: [{ status: "aberta" }] }),
      item("12", { status: "triagem", sla: { currentStage: "Vistoria", hoursRemaining: 40, breached: false } }),
      item("13", { status: "distribuicao", sla: { currentStage: "Aguardando decisão do Diretor", hoursRemaining: 40, breached: false } }),
    ];
    const { container } = render(<MemoryRouter><PremiumProcessRegistry processes={records} operatorName="Analista" /></MemoryRouter>);
    for (const [filter, count] of [["guias", 1], ["exigencias", 1], ["vistoria", 1], ["decisao", 1], ["analise", 2]] as const) {
      const button = container.querySelector<HTMLButtonElement>('[data-filter="' + filter + '"]');
      expect(button, filter).not.toBeNull();
      fireEvent.click(button!);
      expect(container.querySelectorAll('[data-sei-process-row="true"]'), filter).toHaveLength(count);
    }
    for (const label of ["Meus processos", "SLA crítico", "Guia pendente", "Exigência", "Análise", "Vistoria", "Em decisão", "Todos"]) {
      expect(container.querySelector(".sig-workspace-filters")?.textContent).toContain(label);
    }
  });

  it("mantém os filtros cromáticos funcionais e a tabela com uma linha por processo", () => {
    const { container } = render(<MemoryRouter><PremiumProcessRegistry processes={[item("5", {
      sla: { breached: true, currentStage: "Análise Urbanística" },
    }), item("6")]} /></MemoryRouter>);
    expect(container.querySelector('[data-filter="criticos"]')).toBeInTheDocument();
    expect(container.querySelector('[data-filter="decisao"]')).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "SLA crítico" }));
    expect(container.querySelectorAll('[data-sei-process-row="true"]')).toHaveLength(1);
    const css = source("src/styles/sigapro-reference-layout.css");
    expect(css).toContain('.sig-workspace-chip[data-filter="criticos"]');
    expect(css).toContain('.sig-workspace-chip[data-filter="decisao"]');
    expect(css).toContain("border: 1px solid;");
    expect(css).toContain('grid-template-areas: "marker number subject stage owner deadline pending actions"');
  });
});
