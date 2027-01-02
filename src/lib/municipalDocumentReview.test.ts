import {describe, expect, it} from "vitest";
import {documentMatches, licenseDateToday, validityError} from "./municipalDocumentReview";

describe("Conferência documental municipal", () => {
  it("respeita a virada do dia em São Paulo", () => {
    expect(licenseDateToday(new Date("2027-01-21T02:59:59Z"))).toBe("2027-01-20");
    expect(licenseDateToday(new Date("2027-01-21T03:00:00Z"))).toBe("2027-01-21");
  });
  it("aceita os dois limites e sinaliza períodos encerrados", () => {
    const today = "2027-01-01", end = "2027-01-20";
    expect(validityError(today, end, today)).toBe("");
    expect(validityError(end, end, today)).toBe("");
    expect(validityError("2026-12-31", null, today)).toBeTruthy();
    expect(validityError("2027-01-21", end, today)).toContain("20/01/2027");
    expect(validityError("", end, "2027-01-21")).toBeTruthy();
  });
  it("procura palavras por nome e tipo sem depender de acentos ou ordem", () => {
    expect(documentMatches("  licenca   ART ", "ART_03.pdf", "Licença assinada")).toBe(true);
    expect(documentMatches("ART 04", "ART_03.pdf", "Licença")).toBe(false);
    expect(documentMatches("", "Arquivo.pdf", "Outro")).toBe(true);
  });
});
