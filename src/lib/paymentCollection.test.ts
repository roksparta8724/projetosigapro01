import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildGuidePixPayload,
  hasMunicipalBankAgreementConfigured,
  isBankBarcodeIntegrationReady,
  normalizeBankBarcode,
  normalizeDigitableLine,
  validateMunicipalPixKey,
} from "@/lib/paymentCollection";
import { buildPixPayload } from "@/lib/pix";
import type { PaymentGuideEntry, TenantSettings } from "@/lib/platform";

const settings = {
  tenantId: "municipio",
  chavePix: "financeiro@prefeitura.gov.br",
  beneficiarioArrecadacao: "Prefeitura Municipal",
  pixEnabled: true,
  pixKeyType: "email",
  pixMerchantCity: "Campo Limpo Paulista",
  bankCode: "001",
  bankName: "Banco do Brasil",
  bankCollectionMode: "agreement",
  bankAgreementCode: "1234567",
} as TenantSettings;

const guide = {
  kind: "protocolo",
  label: "Guia de protocolo",
  code: "DAM-PROT-2026-000123",
  amount: 35.24,
  status: "pendente",
  dueDate: "20/10/2026",
} as PaymentGuideEntry;

describe("municipal payment collection", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("does not expose an existing real PIX payment from copied municipality data on isolated QA", () => {
    vi.stubEnv("VITE_SIGAPRO_NEON_ISOLATED", "true");
    expect(buildGuidePixPayload({ settings, guide })).toBe("");
    expect(buildGuidePixPayload({
      settings, guide: { ...guide, pixPayload: "000201TEST-ALREADY-EXISTS" },
    })).toBe("");
  });

  it("preserves the original bank-registered Pix when municipal settings change", () => {
    const pixPayload=buildPixPayload({key:"synthetic@example.invalid",merchantName:"TESTE",merchantCity:"TESTE",amount:guide.amount,txid:"SYNTHETIC"})!;
    const registered={...guide,paymentProvider:"mercado_pago" as const,providerEnvironment:"production" as const,bankReference:"ORD_SYNTHETIC",bankPaymentId:"PAY_SYNTHETIC",pixPayload};
    expect(buildGuidePixPayload({settings,guide:registered})).toBe(pixPayload);
    expect(buildGuidePixPayload({settings:{...settings,chavePix:"changed@example.test"},guide:registered})).toBe(pixPayload);
  });
  it("never turns a saved municipal PIX key into a payable guide", () => {
    expect(buildGuidePixPayload({settings,guide})).toBe("");
  });

  it("validates the PIX key according to the type selected by the administrator", () => {
    expect(validateMunicipalPixKey("12.345.678/0001-90", "cnpj")).toMatchObject({
      valid: true,
      normalized: "12345678000190",
    });
    expect(validateMunicipalPixKey("financeiro@prefeitura.gov.br", "email").valid).toBe(true);
    expect(validateMunicipalPixKey("(11) 98765-4321", "phone")).toMatchObject({
      valid: true,
      normalized: "+5511987654321",
    });
    expect(validateMunicipalPixKey("chave-invalida", "random").valid).toBe(false);
  });

  it("refuses invalid legacy pix_code rather than constructing a second instrument", () => {
    const payload = buildGuidePixPayload({
      settings,
      guide: { ...guide, pixPayload: "PIX|LEGADO|INVALIDO" },
      municipalityName: "Prefeitura Municipal",
      municipalityCity: "Campo Limpo Paulista",
    });

    expect(payload).toBe("");
  });

  it("never accepts an invented or malformed bank barcode", () => {
    expect(normalizeBankBarcode("123")).toBe("");
    expect(normalizeBankBarcode("1".repeat(44))).toBe("1".repeat(44));
    expect(normalizeBankBarcode("2".repeat(48))).toBe("");
    expect(normalizeBankBarcode("3".repeat(47))).toBe("");
    expect(normalizeDigitableLine("2".repeat(47))).toBe("2".repeat(47));
    expect(normalizeDigitableLine("3".repeat(48))).toBe("3".repeat(48));
    expect(normalizeDigitableLine("4".repeat(44))).toBe("");
  });

  it("distinguishes bank agreement registration from verified boleto issuing", () => {
    expect(hasMunicipalBankAgreementConfigured(settings)).toBe(true);
    expect(hasMunicipalBankAgreementConfigured({ ...settings, bankAgreementCode: "" })).toBe(false);
    expect(hasMunicipalBankAgreementConfigured({ ...settings, bankCollectionMode: "manual" })).toBe(false);
    expect(isBankBarcodeIntegrationReady(settings)).toBe(false);
    expect(isBankBarcodeIntegrationReady({ ...settings, bankCollectionMode: "api" })).toBe(false);
  });
});
