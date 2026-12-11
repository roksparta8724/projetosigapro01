import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const panel = readFileSync("src/components/platform/UrbanAnalysisChecklistPanel.tsx", "utf8");
const client = readFileSync("src/integrations/backend/analysisSheetClient.ts", "utf8");
describe("autoria técnica na ficha de análise", () => {
  it("separa colaboração da autorização para assinar", () => {
    const gate = panel.slice(panel.indexOf("const canSignTechnical"), panel.indexOf("const isDirectorProfile"));
    expect(gate).toContain("technicalAuthority?.key === technicalAuthorityKey && technicalAuthority.allowed");
    expect(gate).not.toContain("master_admin");
    expect(client).toContain('rpc("can_sign_assigned_analysis_v1"');
    expect(client).toContain("!error && data === true");
    expect(panel).toContain("if (!canSignTechnical)");
  });
});
