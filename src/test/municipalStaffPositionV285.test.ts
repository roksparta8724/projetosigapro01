import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { municipalPositionTitles, isConfirmedMunicipalPosition } from "@/lib/municipalPositionTitles";
const sql = readFileSync("neon/migrations/20270101_municipal_staff_position_v285.sql", "utf8");
const paper = readFileSync("src/pages/saas/MunicipalCommunicationPaper.tsx", "utf8");
const creation = readFileSync("src/pages/saas/MunicipalStaffCreationPage.tsx", "utf8");

describe("V285 — identidade do cargo institucional", () => {
  it("aceita cargos efetivos, comissionados, designados e qualquer nomenclatura municipal", () => {
    expect(municipalPositionTitles).toContain("Assessor de Gabinete");
    expect(municipalPositionTitles).toContain("Fiscal de Obras");
    expect(municipalPositionTitles).toContain("Engenheiro Eletricista");
    for (const title of ["Assessor Legislativo", "Agente de Trânsito", "Diretor de Gestão de Serviços Públicos"]) expect(isConfirmedMunicipalPosition(title)).toBe(true);
  });
  it("não trata um rótulo genérico como cargo", () => {
    for (const title of [null, "", " Servidor municipal ", "EQUIPE MUNICIPAL", "Cargo / função não cadastrado"]) expect(isConfirmedMunicipalPosition(title)).toBe(false);
  });
  it("preserva cargo ativo durante mudança de papel sem inferir cargo antigo", () => {
    expect(sql).toContain("v_position_title:=private.municipal_staff_position_v285(_municipality_id,_profile_id)");
    expect(sql).toContain("position_title=v_position_title");
    expect(sql).toContain("position_title_now:=private.municipal_staff_position_v285(m,p)");
    expect(sql).toContain("t.is_active AND t.deleted_at IS NULL");
  });
  it("assinaturas novas requerem cargo cadastrado, sem reescrever documentos emitidos", () => {
    expect(sql).toContain("private.municipal_staff_position_v285(m,p.id) IS NULL");
    expect(sql).toContain("'titleRegistered'");
    expect(sql).not.toMatch(/UPDATE public\.municipal_ti_documents/i);
    expect(paper).toContain("!signedAt && (signer||author)?.titleRegistered===false");
  });
  it("não preenche cargo implicitamente por papel operacional", () => {
    expect(creation).toContain('role: "analista", title: ""');
    expect(creation).toContain("isConfirmedMunicipalPosition(normalizedTitle)");
  });
});
