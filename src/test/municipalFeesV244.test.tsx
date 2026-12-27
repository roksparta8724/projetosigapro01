import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { canManageMunicipalFees } from "@/lib/municipalTiSections";
import { parseMunicipalAmount } from "@/lib/municipalAmount";
import MunicipalFeesPage from "@/pages/saas/MunicipalFeesPage";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/backend/databaseClient", () => ({
  databaseClient: { rpc },
}));
vi.mock("@/components/platform/PortalFrame", () => ({
  PortalFrame: ({ children }) => children,
}));
vi.mock("@/components/platform/PageShell", () => ({
  PageShell: ({ children }) => children,
}));
vi.mock("@/hooks/usePlatformSession", () => ({
  usePlatformSession: () => ({
    session: { municipalityId: "city", role: "prefeitura_admin", id: "admin" },
  }),
}));
vi.mock("@/hooks/usePlatformData", () => ({
  usePlatformData: () => ({ refreshRemoteStore: async () => {} }),
}));
describe("Financeiro administrativo", () => {
  it("exige administrador municipal ou delegação ativa na TI Geral", () => {
    expect(canManageMunicipalFees("prefeitura_admin", false)).toBe(true);
    expect(
      canManageMunicipalFees("setor_intersetorial", true, {
        support: true,
        sectorCode: "TI",
      }),
    ).toBe(true);
    for (const role of [
      "financeiro",
      "prefeitura_supervisor",
      "analista",
      "fiscal",
      "setor_intersetorial",
    ]) {
      expect(
        canManageMunicipalFees(role, false, {
          support: true,
          sectorCode: "TI",
        }),
      ).toBe(false);
      expect(
        canManageMunicipalFees(role, true, {
          support: false,
          sectorCode: "TI",
        }),
      ).toBe(false);
      expect(
        canManageMunicipalFees(role, true, {
          support: true,
          sectorCode: "TI-INF",
        }),
      ).toBe(false);
    }
  });
  it("aceita centavos em português e rejeita campos vazios e valores inválidos", () => {
    expect(parseMunicipalAmount("35,24")).toBe(35.24);
    for (const v of ["", "-1", "1,005", "1e4", "NaN", "100000001"])
      expect(() => parseMunicipalAmount(v)).toThrow();
    expect(() => parseMunicipalAmount("100,01", 100)).toThrow();
  });
  it("grava só na prefeitura ativa e preserva a distinção entre taxa geral e zero", async () => {
    const data = {
      taxaProtocolo: 10,
      protocolLedger: 10,
      taxaIssPorMetroQuadrado: 1,
      taxaAprovacaoFinal: 25,
      approvalAliquotPercent: 5,
      issRateProfiles: [{ id: "a", label: "A", rate: 1 }],
      approvalRateProfiles: [{ id: "b", label: "B", rate: 2 }],
    };
    rpc
      .mockResolvedValueOnce({ data })
      .mockResolvedValueOnce({
        data: { ...data, taxaProtocolo: 12.34, protocolLedger: 12.34 },
      });
    render(<MunicipalFeesPage />);
    fireEvent.change(await screen.findByLabelText(/Protocolo único/), {
      target: { value: "12,34" },
    });
    fireEvent.click(screen.getByText("Salvar valores"));
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
    expect(rpc.mock.calls[0]).toEqual(["municipal_fee_settings_v244",{m:"city"}]);
    expect(rpc.mock.calls[1][1]).toMatchObject({
      m: "city",
      payload: { expected: data, values: { taxaProtocolo: 12.34 } },
    });
    expect(
      rpc.mock.calls[1][1].payload.values.approvalRateProfiles[0],
    ).not.toHaveProperty("permitFee");
    expect(await screen.findByText(/Tabela atualizada/)).toBeTruthy();
  });
  it("recupera uma API que ainda exige o segundo argumento sem enviar valores",async()=>{
    rpc.mockClear();
    rpc.mockResolvedValueOnce({data:null,error:{code:"PGRST202"}})
      .mockResolvedValueOnce({data:{taxaProtocolo:35.24,protocolLedger:35.24,taxaIssPorMetroQuadrado:1,taxaAprovacaoFinal:0,approvalAliquotPercent:5}});
    render(<MunicipalFeesPage/>);
    expect(await screen.findByDisplayValue("35,24")).toBeTruthy();
    expect(rpc.mock.calls.map(call=>call[1])).toEqual([{m:"city"},{m:"city",payload:null}]);
  });
});
