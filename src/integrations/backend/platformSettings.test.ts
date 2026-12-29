import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantSettings } from "@/lib/platform";
import { buildTenantSettingsFromMunicipality, type Municipality, type MunicipalitySettings } from "@/lib/municipality";
import { saveRemoteInstitutionSettings, upsertRemoteInstitution } from "@/integrations/backend/platform";

const municipalityId = "49dac0b6-6352-4744-9aab-9ff91c59d970";
const db = vi.hoisted(() => ({
  calls: [] as Array<{ table: string; method: string; payload: Record<string, unknown>; options?: Record<string, unknown> }>,
  neon: false,
  rpcCalls: [] as Array<{ method: string; args: Record<string, unknown> }>,
  municipalityRow: { id: "49dac0b6-6352-4744-9aab-9ff91c59d970" } as { id: string } | null,
}));

vi.mock("@/integrations/backend/config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/integrations/backend/config")>()),
  get isNeonBackend() { return db.neon; },
}));
vi.mock("@/integrations/backend/databaseClient", () => ({
  databaseClient: {
    rpc: async (method: string, args: Record<string, unknown>) => {
      db.rpcCalls.push({ method, args });
      return { data: method === "upsert_municipality_master" ? { id: municipalityId } : { municipality_id: municipalityId }, error: null };
    },
    from: (table: string) => ({
      update: (payload: Record<string, unknown>) => {
        db.calls.push({ table, method: "update", payload });
        return {
          eq: () => ({
            select: () => ({
              maybeSingle: async () => ({ data: db.municipalityRow, error: null }),
            }),
          }),
        };
      },
      upsert: async (payload: Record<string, unknown>, options?: Record<string, unknown>) => {
        db.calls.push({ table, method: "upsert", payload, options });
        return { error: null };
      },
    }),
  },
  hasDatabaseEnv: true,
  hasBackendEnv: true,
}));

describe("municipal settings persistence", () => {
  beforeEach(() => {
    db.calls.length = 0;
    db.rpcCalls.length = 0;
    db.neon = false;
    db.municipalityRow = { id: municipalityId };
  });

  it("updates an existing municipality without an incomplete insert or logo rewrite", async () => {
    await saveRemoteInstitutionSettings({
      tenantId: municipalityId,
      cep: "13230-000",
      endereco: "Rua do Centro, 10 - Centro",
      telefone: "11999999999",
      resumoPlanoDiretor: "Plano diretor vigente",
      resumoUsoSolo: "Regras de ocupacao",
      leisComplementares: "Normas municipais",
    } as TenantSettings, {
      municipalityCity: "Campo Limpo Paulista",
      municipalityState: "sp",
      municipalityFields: ["phone", "address", "secretariat"],
      skipMunicipalityBranding: true,
    });

    const municipalityCall = db.calls.find((call) => call.table === "municipalities");
    expect(municipalityCall?.method).toBe("update");
    expect(municipalityCall?.payload).toMatchObject({
      address: "Rua do Centro, 10 - Centro",
      city: "Campo Limpo Paulista",
      state: "SP",
    });
    expect(municipalityCall?.payload).not.toHaveProperty("name");
    expect(municipalityCall?.payload).not.toHaveProperty("email");
    expect(municipalityCall?.payload).not.toHaveProperty("custom_domain");
    expect(db.calls.find((call) => call.table === "municipality_settings")?.payload.general_settings).toMatchObject({
      postal_code: "13230-000",
      resumo_plano_diretor: "Plano diretor vigente",
      resumo_uso_solo: "Regras de ocupacao",
      leis_complementares: "Normas municipais",
    });
    expect(db.calls.some((call) => call.table === "municipality_branding")).toBe(false);
  });

  it("persists PIX and bank collection configuration inside municipality general settings", async () => {
    await saveRemoteInstitutionSettings({
      tenantId: municipalityId,
      chavePix: "financeiro@campolimpopaulista.sp.gov.br",
      beneficiarioArrecadacao: "Prefeitura de Campo Limpo Paulista",
      pixEnabled: true,
      pixKeyType: "email",
      pixMerchantCity: "Campo Limpo Paulista",
      bankCode: "001",
      bankName: "Banco do Brasil",
      bankAgency: "1234",
      bankAgencyDigit: "5",
      bankAccount: "67890",
      bankAccountDigit: "1",
      bankBeneficiaryDocument: "45.780.095/0001-41",
      bankCollectionMode: "agreement",
      bankAgreementCode: "1234567",
      bankWallet: "17",
      bankInstructions: "Pagamento pelos canais oficiais.",
    } as TenantSettings, {
      skipMunicipalityUpdate: true,
      skipMunicipalityBranding: true,
    });

    const settingsCall = db.calls.find((call) => call.table === "municipality_settings");
    expect(settingsCall?.payload.general_settings).toMatchObject({
      pix_enabled: true,
      pix_key_type: "email",
      pix_merchant_city: "Campo Limpo Paulista",
      pix_key: "financeiro@campolimpopaulista.sp.gov.br",
      settlement_beneficiary: "Prefeitura de Campo Limpo Paulista",
      bank_code: "001",
      bank_name: "Banco do Brasil",
      bank_agency: "1234",
      bank_agency_digit: "5",
      bank_account: "67890",
      bank_account_digit: "1",
      bank_beneficiary_document: "45.780.095/0001-41",
      bank_collection_mode: "agreement",
      bank_agreement_code: "1234567",
      bank_wallet: "17",
      bank_instructions: "Pagamento pelos canais oficiais.",
    });
  });

  it("does not write settings when the municipality is not found", async () => {
    db.municipalityRow = null;

    await expect(saveRemoteInstitutionSettings({ tenantId: municipalityId } as TenantSettings, {
      skipMunicipalityBranding: true,
    })).rejects.toThrow("Prefeitura não encontrada");

    expect(db.calls.map((call) => call.table)).toEqual(["municipalities"]);
  });

  it("does not touch municipality contact fields when saving another settings section", async () => {
    await saveRemoteInstitutionSettings({ tenantId: municipalityId } as TenantSettings, {
      skipMunicipalityUpdate: true,
      skipMunicipalityBranding: true,
    });

    expect(db.calls.map((call) => call.table)).toEqual(["municipality_settings"]);
  });

  it("does not erase address or configured prefixes during an institution edit", async () => {
    await upsertRemoteInstitution({
      institutionId: municipalityId,
      name: "Prefeitura de Campo Limpo Paulista",
      city: "Campo Limpo Paulista",
      state: "SP",
      status: "ativo",
      subdomain: "campolimpopaulista",
      cnpj: "",
      primaryColor: "#123456",
      accentColor: "#abcdef",
      secretariat: "",
    });

    const municipalityCall = db.calls.find((call) => call.table === "municipalities");
    expect(municipalityCall?.payload).not.toHaveProperty("address");
    expect(municipalityCall?.payload).not.toHaveProperty("phone");
    expect(municipalityCall?.payload).not.toHaveProperty("email");
    expect(db.calls.find((call) => call.table === "municipality_settings")?.options?.ignoreDuplicates).toBe(true);
  });

  it("restores postal code and legal descriptions from persisted municipal settings", () => {
    const settings = buildTenantSettingsFromMunicipality(
      { id: municipalityId, address: "Rua do Centro, 10" } as Municipality,
      null,
      { generalSettings: {
        postal_code: "13230-000",
        resumo_plano_diretor: "Plano diretor vigente",
        resumo_uso_solo: "Regras de ocupacao",
        leis_complementares: "Normas municipais",
      } } as unknown as MunicipalitySettings,
      null,
    );

    expect(settings).toMatchObject({
      cep: "13230-000",
      endereco: "Rua do Centro, 10",
      resumoPlanoDiretor: "Plano diretor vigente",
      resumoUsoSolo: "Regras de ocupacao",
      leisComplementares: "Normas municipais",
    });
  });
});

describe("Neon municipal settings RPC contract", () => {
  beforeEach(() => { db.neon = true; db.calls.length = 0; db.rpcCalls.length = 0; db.municipalityRow = { id: municipalityId }; });
  it("uses the scoped configuration RPC and never directly writes protected settings tables", async () => {
    await saveRemoteInstitutionSettings({ tenantId: municipalityId, logoScale: 2 } as TenantSettings, {
      skipMunicipalityUpdate: true, skipMunicipalityBranding: true,
    });
    expect(db.calls).toEqual([]);
    expect(db.rpcCalls).toEqual([{ method: "save_municipality_configuration", args: {
      _municipality_id: municipalityId, _settings: expect.objectContaining({ general_settings: expect.objectContaining({ logo_scale: 2 }) }), _branding: {},
    }}]);
  });
  it("sends the Master commercial form through an allowlisted RPC without replaying operational settings", async () => {
    await saveRemoteInstitutionSettings({
      tenantId: municipalityId, cnpj:"123", email:"qa@example.invalid", contractNumber:"QA-1",
      monthlyFee:100, chavePix:"qa-pix", bankCode:"104", bankAccount:"123",
      paymentProviderEnvironment:"production", taxaProtocolo:77, logoUrl:"qa-logo",
      zoneamentoArquivoNome:"qa-map.pdf", protocoloPrefixo:"CUSTOM",
      issStageEnabled:false, constructionGuideIssuerMode:"financeiro",
    } as TenantSettings, { masterCommercialOnly:true });
    expect(db.calls).toEqual([]);
    expect(db.rpcCalls).toHaveLength(1);
    expect(db.rpcCalls[0].method).toBe("save_municipality_commercial_settings_v270");
    expect(db.rpcCalls[0].args).toMatchObject({
      _municipality_id:municipalityId,
      _contact:{email:"qa@example.invalid"},
      _commercial:{contract_number:"QA-1", monthly_fee:100},
    });
    for (const forbidden of ["pix_key","bank_code","bank_account","payment_provider_environment","taxa_protocolo","logo_url","zoneamento_arquivo_nome","protocol_prefix","iss_stage_enabled","construction_guide_issuer_mode"]) {
      expect(db.rpcCalls[0].args._commercial).not.toHaveProperty(forbidden);
      expect(db.rpcCalls[0].args._contact).not.toHaveProperty(forbidden);
    }
  });
  it("refuses the commercial-only operation on a legacy backend", async () => {
    db.neon=false;
    await expect(saveRemoteInstitutionSettings({tenantId:municipalityId} as TenantSettings,{masterCommercialOnly:true})).rejects.toThrow("banco oficial");
    expect(db.calls).toEqual([]);
    expect(db.rpcCalls).toEqual([]);
  });
  it("preserves an explicit new municipality UUID for retry safety", async () => {
    await upsertRemoteInstitution({ tenantId: municipalityId, name:"QA", city:"QA", state:"SP", status:"implantacao", subdomain:"qa", cnpj:"", primaryColor:"", accentColor:"", secretariat:"" });
    expect(db.rpcCalls[0]).toMatchObject({method:"upsert_municipality_master",args:{_id:municipalityId,_status:"implementation"}});
  });
  it("uses the master RPC for the institution and returns its confirmed id", async () => {
    const result = await upsertRemoteInstitution({ institutionId: municipalityId, name: "Prefeitura de teste", city: "Teste", state: "SP", status: "ativo", subdomain: "teste", cnpj: "", primaryColor: "#123456", accentColor: "#abcdef", secretariat: "" });
    expect(result).toEqual({ id: municipalityId });
    expect(db.calls).toEqual([]);
    expect(db.rpcCalls).toEqual([{ method: "upsert_municipality_master", args: expect.objectContaining({ _id: municipalityId, _name: "Prefeitura de teste" }) }]);
  });
});
