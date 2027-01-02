import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("municipal bank and payment guide flow", () => {
  const settingsPage = read("src/pages/saas/ConfiguracoesPage.tsx");
  const collectionAdminPage = read("src/components/platform/MunicipalCollectionSettings.tsx");
  const bankAdminEditor = read("src/components/platform/MunicipalBankDetailsSettings.tsx");
  const backend = read("src/integrations/backend/platformImpl.ts");
  const municipality = read("src/lib/municipality.ts");
  const finance = read("src/pages/saas/FinanceProtocolsPage.tsx");
  const processDetail = read("src/pages/saas/ProcessDetailPage.tsx");
  const guide = read("src/components/GuiaRecolhimentoOficial.tsx");
  const collection = read("src/lib/paymentCollection.ts");
  const neonBankingMigration = read("neon/migrations/20261017_payment_guide_banking_fields.sql");
  const guideAssets = read("src/lib/guideAssets.ts");
  const mercadoPagoGuide = read("src/lib/mercadoPagoGuide.ts");
  const mercadoPagoClient = mercadoPagoGuide;
  const mercadoPagoServer = read("server/mercadopago.ts");

  it("provides a dedicated admin collection and banking section", () => {
    // The legacy collection form is retained as compatibility code, but
    // users reach ONE operational page in Administração da Prefeitura.
    expect(settingsPage).toContain('navigate("/prefeitura/arrecadacao", { replace: true })');
    expect(collectionAdminPage).toContain("<MunicipalBankDetailsSettings municipalityId={municipalityId}");
    expect(collectionAdminPage).toContain("Guia personalizada SIGAPRO");
    expect(collectionAdminPage).toContain("Sistema próprio da Prefeitura");
    expect(bankAdminEditor).toContain("Salvar banco e PIX");
    expect(settingsPage).toContain('setSettingsField("chavePix"');
    expect(settingsPage).toContain('setSettingsField("bankCode"');
    expect(settingsPage).toContain('setSettingsField("bankAgreementCode"');
    expect(settingsPage).toContain('setSettingsField("paymentProvider"');
    expect(settingsPage).toContain('setSettingsField("paymentAuthenticationMode"');
    expect(settingsPage).toContain("validateMunicipalPixKey");
    expect(settingsPage).toContain("Credenciais, tokens e certificados de API nunca devem ser gravados nesta tela");
    expect(settingsPage).not.toContain("Teste de boleto Mercado Pago");
    expect(settingsPage).not.toContain("Abrir boleto do Mercado Pago");
  });

  it("persists and restores banking settings through municipality general_settings", () => {
    for (const key of [
      "pix_enabled",
      "pix_key_type",
      "pix_merchant_city",
      "bank_code",
      "bank_name",
      "bank_agency",
      "bank_account",
      "bank_collection_mode",
      "bank_agreement_code",
      "bank_wallet",
    ]) {
      expect(backend).toContain(key);
      expect(municipality).toContain(key);
    }
  });

  it("uses real PIX generation and never fabricates bank barcodes", () => {
    expect(collection).toContain("isBankPixPayloadForAmount");
    expect(finance).toContain("resolveGuideBankingData");
    expect(processDetail).toContain("resolveGuideBankingData");
    expect(finance).not.toContain("ensureMercadoPagoGuideCharge");
    expect(processDetail).not.toContain("await ensureMercadoPagoGuideCharge(");
    const externalPage=read("src/pages/saas/ExternalPaymentsPage.tsx");
    expect(externalPage).toContain("const issueRealBoleto = async");
    expect(externalPage).toContain('data-prod-issue-boleto="true"');
    expect(mercadoPagoGuide).toContain('/api/mercadopago/guide-boleto');
    expect(mercadoPagoServer).toContain("createMercadoPagoGuideBoleto");
    expect(mercadoPagoServer).toContain("external_reference: externalReference");
    expect(finance).not.toContain('padEnd(44, "7")');
    expect(processDetail).not.toContain("000201|");
    expect(processDetail).not.toContain("function buildProtocolGuideHtml");
    expect(finance).toContain("bankStatus: original.bank_status");
    expect(processDetail).toContain("bankStatus: providerCharge?.status");
    expect(finance).not.toContain("PIX|");
  });

  it("uses resolved municipal branding and opens only the final DAM document", () => {
    expect(finance).toContain("useInstitutionBranding");
    expect(finance).toContain("guideHeaderBranding.logoUrl");
    expect(processDetail).toContain("useInstitutionBranding");
    expect(processDetail).toContain("guideHeaderBranding.logoUrl");
    expect(processDetail).toContain("preparedGuideCharges");
    expect(processDetail).toContain("preparedGuideLogoUrl");
    expect(finance).not.toContain("reserveGuiaRecolhimentoWindow");
    expect(processDetail).not.toContain("reserveGuiaRecolhimentoWindow");
    expect(finance).not.toContain("showGuiaRecolhimentoError");
    expect(processDetail).not.toContain("showGuiaRecolhimentoError");
    expect(guide).toContain("resolvedMunicipalityLogo");
    expect(guide).toContain("logoUrl: toAbsoluteGuideAssetUrl(props.prefeitura.logoUrl)");
    expect(guide).not.toContain("showGuiaRecolhimentoError");
    expect(guide).toContain("toAbsoluteGuideAssetUrl");
    expect(guide).toContain("Promise.all(pending)");
    expect(guide).toContain("URL.createObjectURL");
    expect(guide).toContain('window.open(previewUrl, "_blank")');
  });

  it("does not open a payable guide before Mercado Pago returns complete bank data", () => {
    expect(finance).toContain("!productionPixBound && (!barcode || !digitableLine)");
    expect(processDetail).toContain("const providerCharge = preparedGuideCharges[selectedGuide.code] || null");
    expect(processDetail).toContain("if (!paidGuide && !protocolPreview && !productionPixBound && (!barcode || !digitableLine))");
    expect(mercadoPagoGuide).toContain("!banking.digitableLine");
    expect(mercadoPagoGuide).toContain("!banking.barcode");
  });

  it("embeds the municipal crest and blocks an incomplete payable guide", () => {
    expect(guideAssets).toContain("prepareGuideImageSource");
    expect(guideAssets).toContain("readAsDataURL");
    expect(finance).toContain("embeddedGuideLogoUrl");
    expect(processDetail).toContain("embeddedGuideLogoUrl");
    expect(finance).toContain("!productionPixBound && (!barcode || !digitableLine)");
    expect(processDetail).toContain("if (!paidGuide && !protocolPreview && !productionPixBound && (!barcode || !digitableLine))");
    expect(mercadoPagoGuide).toContain("!banking.barcode || !banking.digitableLine");
    expect(finance).toContain("A DAM foi bloqueada para não emitir uma guia inválida");
    expect(processDetail).toContain("É necessário registrar o Pix ou boleto oficial antes de visualizar a guia.");
  });

  it("marks sandbox guides and never exposes copied live PIX as a payable QR", () => {
    expect(guide).toContain('bankEnvironment?: "test" | "production"');
    expect(guide).toContain('guia.bankEnvironment !== "test"');
    expect(guide).toContain("Homologação Mercado Pago");
    expect(guide).toContain("verifiedPixPayload");
    expect(guide).toContain("data-dam-payment-mode=\"boleto-only\"");
    // Administrative financial screens retain municipal PIX for official
    // configurations, but sandbox DAM rendering never creates a payable QR.
    expect(finance).toContain('pixPayload: (productionPixBound||caixaPixBound) ? original.pix_code || "" : ""');
    expect(processDetail).toContain("banking.pixPayload");
  });

  it("keeps the official guide premium and print-safe", () => {
    expect(guide).toContain("toAbsoluteGuideAssetUrl");
    expect(guide).toContain("border-top: 4px solid #0f3557");
    expect(guide).toContain("background: #0f3557");
    expect(guide).toContain("height: 19mm");
    expect(guide).toContain("window.setTimeout(function () { window.print(); }, 180)");
  });

  it("embeds the institutional logo and binds the static print/PDF button", () => {
    expect(guideAssets).toContain("prepareGuideInstitutionalLogo");
    expect(guideAssets).toContain('[data-logo-context="municipality"][data-logo-variant="header"] img');
    expect(finance).toContain("prepareGuideInstitutionalLogo");
    expect(processDetail).toContain("prepareGuideInstitutionalLogo");
    expect(guide).toContain('data-dam-print-button="true"');
    expect(guide).toContain("bindDamPrint");
    expect(guide).toContain("window.print()");
    expect(guide).not.toContain("onClick={() => window.print()}");
  });

  it("never opens a payable pending DAM without both official banking fields", () => {
    expect(finance).toContain("(!barcode || !digitableLine)");
    expect(processDetail).toContain("(!barcode || !digitableLine)");
    expect(finance).toContain("A DAM foi bloqueada para não emitir uma guia inválida");
    expect(processDetail).toContain("É necessário registrar o Pix ou boleto oficial antes de visualizar a guia.");
    expect(mercadoPagoGuide).toContain("validLine");
    expect(mercadoPagoGuide).toContain("validBarcode");
    expect(mercadoPagoServer).toContain("hasCompleteGuideBankingData");
    expect(mercadoPagoServer).toContain("refetchMercadoPagoOrder");
    expect(mercadoPagoServer).toContain("/v1/orders/");
  });

  it("requires verified banking data for payable DAMs, except an unissued administrative preview", () => {
    expect(finance).toContain("!productionPixBound && (!barcode || !digitableLine)");
    expect(processDetail).toContain("const providerCharge = preparedGuideCharges[selectedGuide.code] || null");
    expect(finance).toContain("!productionPixBound && (!barcode || !digitableLine)");
    expect(processDetail).toContain("if (!paidGuide && !protocolPreview && !productionPixBound && (!barcode || !digitableLine))");
    expect(finance).not.toContain('match.guide.status !== "compensada" &&');
    expect(processDetail).not.toContain('selectedGuide.status !== "compensada" &&');
  });

  it("only permits a non-payable protocol preview before any bank or original-document record", () => {
    expect(processDetail).toContain('selectedGuide.kind === "protocolo" && !paidGuide');
    expect(processDetail).toContain("!barcode && !digitableLine && !original.bank_reference && !original.bank_payment_id");
    expect(processDetail).toContain("!original.pix_code && !original.original_pdf_key && !original.document_snapshot");
    expect(processDetail).toContain('["pendente","pending","aguardando_pagamento"].includes');
    const preview=processDetail.slice(processDetail.indexOf("if (protocolPreview) {"),processDetail.indexOf("await archiveAndOpenGuide(effectiveScopeId, guideDocument, reservedGuideWindow);"));
    expect(preview).toContain("nonPayablePreview:true");
    expect(preview).toContain('codigoBarras:"",linhaDigitavel:"",pixPayload:"",qrCodePixUrl:""');
    expect(preview).toContain("renderGuideOriginalPdf(guideDocument)");
    expect(preview).toContain("return;");
    expect(preview).not.toContain("archiveAndOpenGuide");
    expect(preview).not.toContain("ensureMercadoPagoGuideCharge");
  });

  it("prepares auditable bank authentication and Neon persistence", () => {
    expect(guide).toContain("bankAuthenticationLabel");
    expect(guide).toContain("AGUARDANDO COMPENSAÇÃO");
    expect(guide).toContain("PAGAMENTO COMPENSADO");
    expect(guide).toContain("Tesouraria / baixa manual");
    expect(neonBankingMigration).toContain("bank_payment_id");
    expect(neonBankingMigration).toContain("bank_status_detail");
    expect(neonBankingMigration).toContain("bank_authenticated_at");
    expect(neonBankingMigration).toContain("payment_provider");
  });

  it("binds DAM-ISS guides to the Mercado Pago order before rendering", () => {
    expect(processDetail).not.toContain('await ensureMercadoPagoGuideCharge({');
    expect(processDetail).toContain("await archiveAndOpenGuide(effectiveScopeId, guideDocument, reservedGuideWindow)");
    expect(processDetail).toContain("preparedGuideCharges");
    expect(read("src/pages/saas/ExternalPaymentsPage.tsx")).toContain("guideCode:stored.guide_number");
    expect(read("src/pages/saas/ExternalPaymentsPage.tsx")).toContain("amount:Number(stored.amount)");
    expect(read("src/pages/saas/ExternalPaymentsPage.tsx")).toContain("description:");
    expect(processDetail).toContain('codigoBarras: productionPixBound ? original.barcode : barcode');
    expect(processDetail).toContain('linhaDigitavel: productionPixBound ? original.digitable_line : digitableLine');
    expect(mercadoPagoServer).toContain("normalizeGuideCode");
    expect(mercadoPagoServer).toContain("external_reference: externalReference");
  });

  it("shows only bank-provided valid PIX in official mode and keeps electronic authentication", () => {
    expect(guide).toContain("PIX — QR Code e Copia e Cola");
    expect(guide).toContain("isValidPixPayload(guia.pixPayload)");
    expect(guide).toContain('guia.bankEnvironment !== "test"');
    expect(guide).not.toContain("PIX cadastrado pode ser real");
    expect(finance).toContain('pixPayload: (productionPixBound||caixaPixBound) ? original.pix_code || "" : ""');
    expect(processDetail).toContain("banking.pixPayload");
    expect(guide).toContain("VALIDAÇÃO ELETRÔNICA PELO PROVEDOR DE PAGAMENTO");
    expect(guide).toContain("Tesouraria / baixa manual");
  });

  it("refreshes provider status to support automatic bank authentication", () => {
    expect(mercadoPagoServer).toContain("getMercadoPagoGuideBoletoStatus");
    expect(mercadoPagoServer).toContain("authenticatedAt");
    expect(mercadoPagoClient).toContain('/api/mercadopago/guide-status');
    expect(mercadoPagoClient).toContain("refreshMercadoPagoGuideCharge");
    expect(finance).toContain("bankAuthenticatedAt: original.bank_authenticated_at");
    expect(processDetail).toContain("providerCharge?.authenticatedAt");
  });

  it("prints the provider barcode inside the SIGAPRO guide without fabricating digits", () => {
    expect(guide).toContain('import { QRCodeSVG } from "qrcode.react"');
    expect(guide).toContain("<QRCodeSVG");
    expect(guide).toContain("digits.length === 44");
    expect(guide).toContain("normalizeOfficialBanking");
    expect(guide).toContain("Interleaved2of5Barcode");
    expect(guide).toContain("ProviderBarcode");
    expect(guide).toContain("dam-barcode-digits");
    expect(guide).not.toContain('return "|||||"');
    expect(guide).toContain("Código bancário ainda não fornecido pelo convênio/API");
  });
});
