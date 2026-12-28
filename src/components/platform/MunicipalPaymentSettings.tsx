import { useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  CreditCard,
  KeyRound,
  Landmark,
  RefreshCw,
  ShieldCheck,
  Webhook,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { municipalCollectionApiRequest } from "@/lib/municipalCollectionApi";
import { isCollectionSuccessMessage, municipalCollectionError } from "@/lib/collectionDiagnostics";
import { hasFreshMunicipalPaymentTest, municipalPaymentReadiness } from "@/lib/municipalPaymentReadiness";

type PaymentConnection = {
  municipality_id?: string;
  provider?: "mercado_pago" | "bank_direct" | "manual";
  environment?: "test" | "production";
  status?: "inactive" | "configured" | "active" | "error";
  credentials_configured?: boolean;
  credential_fingerprint?: string;
  webhook_configured?: boolean;
  webhook_fingerprint?: string;
  last_tested_at?: string | null;
  last_test_status?: string | null;
  last_test_message?: string | null;
  updated_at?: string | null;
  productionRuntimeReady?: boolean;
  testOk?: boolean;
  boletoAvailable?: boolean;
  pixAvailable?: boolean;
};

async function paymentRequest(
  municipalityId: string,
  action: string,
  payload: Record<string, unknown> = {},
) {
  return municipalCollectionApiRequest<PaymentConnection>(
    "payment-connection",
    municipalityId,
    action,
    payload,
  );
}

function formatPaymentTestDate(value?: string | null) {
  if (!value) return "ainda não realizado";
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime())
    ? parsed.toLocaleString("pt-BR")
    : "data não disponível";
}

function providerLabel(provider?: PaymentConnection["provider"] | "") {
  if (provider === "mercado_pago") return "Mercado Pago";
  if (provider === "bank_direct") return "Banco / convênio (integração específica)";
  if (provider === "manual") return "PIX / baixa manual";
  return "Selecione a instituição ou modalidade";
}

export function MunicipalPaymentSettings({
  municipalityId,
  municipalityName,
  onConnectionReadyChange,
}: {
  municipalityId: string;
  municipalityName?: string | null;
  onConnectionReadyChange?: (ready: boolean) => void;
}) {
  const officialPortal = typeof window !== "undefined" &&
    (window.location.hostname === "sigapromunicipal.com.br" || window.location.hostname.endsWith(".sigapromunicipal.com.br")) &&
    import.meta.env.VITE_SIGAPRO_NEON_ISOLATED !== "true";
  const defaultEnvironment = officialPortal ? "production" as const : "test" as const;
  const requestGeneration = useRef(0);
  const [connection, setConnection] = useState<PaymentConnection | null>(null);
  const [productionRuntimeReady,setProductionRuntimeReady]=useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [form, setForm] = useState({
    provider: "" as "" | "mercado_pago" | "bank_direct" | "manual",
    environment: defaultEnvironment as "test" | "production",
    accessToken: "",
    webhookSecret: "",
  });

  const connectionMatchesForm = connection?.provider === form.provider && connection?.environment === form.environment;
  const isActive = connectionMatchesForm && connection?.status === "active";
  const unregistered = !connection || (connection.status === "inactive" && !connection.updated_at && !connection.credentials_configured);
  const readiness = municipalPaymentReadiness(unregistered ? null : connection);
  const hasValidTest = connectionMatchesForm && hasFreshMunicipalPaymentTest(connection);
  const provider = form.provider;
  const sameCredentialScope = connectionMatchesForm && form.provider === "mercado_pago";
  const hasAccessToken = Boolean(form.accessToken.trim()) ||
    Boolean(sameCredentialScope && connection?.credentials_configured);
  const hasWebhookSecret = Boolean(form.webhookSecret.trim()) ||
    Boolean(sameCredentialScope && connection?.webhook_configured);
  const hasUnsavedCredentials = Boolean(form.accessToken.trim() || form.webhookSecret.trim());
  const selectionReady = Boolean(form.provider) && (form.provider !== "mercado_pago" ||
    (hasAccessToken && (form.environment !== "production" || hasWebhookSecret)));
  const readyForModality = Boolean(!loadFailed && !busy && isActive && !hasUnsavedCredentials &&
    (!officialPortal || connection?.environment === "production") &&
    (connection?.provider === "manual" || (connection?.provider === "mercado_pago" &&
      connection.credentials_configured && (!officialPortal || connection.webhook_configured) &&
      connection.last_test_status === "ok" && (!officialPortal || productionRuntimeReady))));
  useEffect(() => {
    onConnectionReadyChange?.(readyForModality);
    return () => onConnectionReadyChange?.(false);
  }, [onConnectionReadyChange, readyForModality]);
  const webhookUrl = `https://sigapromunicipal.com.br/api/mercadopago-webhook?municipality_id=${encodeURIComponent(municipalityId)}`;

  const statusLabel = useMemo(() => {
    if (unregistered) return busy === "load" ? "Carregando configuração" : "Conexão bancária não cadastrada";
    if (!connectionMatchesForm) return "Alterações ainda não salvas";
    if (connection.status === "active") return connection.environment === "test" ? "Teste ativo — sem cobrança real" : "Conexão técnica ativa";
    if (connection.status === "error") return "Conexão com erro";
    if (connection.status === "configured") return "Configuração preparada";
    return "Provedor ainda não ativado";
  }, [connection, busy, connectionMatchesForm, unregistered]);

  const load = async () => {
    const generation = ++requestGeneration.current;
    // A response from another municipality must never populate this account.
    setConnection(null);
    setProductionRuntimeReady(false);
    setLoadFailed(false);
    setForm({ provider: "", environment: defaultEnvironment, accessToken: "", webhookSecret: "" });
    setMessage("");
    if (!municipalityId) { setBusy(""); return; }
    setBusy("load");
    try {
      const current = await paymentRequest(municipalityId, "get");
      if (generation !== requestGeneration.current) return;
      setConnection(current);
      setProductionRuntimeReady(current.productionRuntimeReady===true);
      setLoadFailed(false);
      setForm({
        provider: current.status === "inactive" && !current.updated_at && !current.credentials_configured ? "" : current.provider || "",
        environment: officialPortal ? "production" : current.environment || defaultEnvironment,
        accessToken: "",
        webhookSecret: "",
      });
    } catch (error) {
      if (generation === requestGeneration.current) {
        setLoadFailed(true);
        setMessage(municipalCollectionError(error));
      }
    } finally {
      if (generation === requestGeneration.current) setBusy("");
    }
  };

  useEffect(() => {
    void load();
    return () => { requestGeneration.current += 1; };
  // Reset credentials when the municipality or deployment environment changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [municipalityId, officialPortal, defaultEnvironment]);

  const save = async () => {
    if (loadFailed || !connection) return;
    if (!form.provider) { setMessage("Selecione a modalidade de arrecadação da Prefeitura."); return; }
    if (form.provider === "bank_direct") { setMessage("A API do banco deve ser homologada antes de cadastrar credenciais. A conexão de boleto atual foi preservada."); return; }
    if (!selectionReady) {
      setMessage(form.environment === "production"
        ? "Informe o Access Token e a chave do Webhook de produção. Credenciais de teste não podem ser reutilizadas."
        : "Informe o Access Token do ambiente escolhido antes de salvar.");
      return;
    }
    const generation = requestGeneration.current;
    setBusy("save");
    setMessage("");
    try {
      const next = await paymentRequest(municipalityId, "save", form);
      if (generation !== requestGeneration.current) return;
      setConnection(next);
      setForm((current) => ({
        ...current,
        accessToken: "",
        webhookSecret: "",
      }));
      setMessage(
        "Configuração salva com segurança. As credenciais não são devolvidas ao navegador.",
      );
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      setMessage(
        municipalCollectionError(error),
      );
    } finally {
      if (generation === requestGeneration.current) setBusy("");
    }
  };

  const test = async () => {
    if (loadFailed || !connection) return;
    const generation = requestGeneration.current;
    setBusy("test");
    setMessage("");
    try {
      const next = await paymentRequest(municipalityId, "test");
      if (generation !== requestGeneration.current) return;
      setConnection(next);
      setMessage(
        `Conexão validada. Boleto: ${next.boletoAvailable ? "disponível" : "não retornado"} · PIX: ${next.pixAvailable ? "disponível" : "não retornado"}.`,
      );
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      // Never leave an old successful test visible after a rejected or uncertain test.
      // Refresh the canonical status without clearing the actionable diagnostic.
      const diagnostic = municipalCollectionError(error);
      setMessage(diagnostic);
      setConnection(current => current ? { ...current, last_test_status: null } : null);
      try {
        const current = await paymentRequest(municipalityId, "get");
        if (generation !== requestGeneration.current) return;
        // A stale successful test must not re-enable activation after this attempt failed.
        setConnection({
          ...current,
          last_test_status: current.last_test_status === "ok" ? null : current.last_test_status,
        });
        setProductionRuntimeReady(current.productionRuntimeReady === true);
      } catch {
        if (generation !== requestGeneration.current) return;
        setProductionRuntimeReady(false);
        setLoadFailed(true);
      }
    } finally {
      if (generation === requestGeneration.current) setBusy("");
    }
  };

  const activate = async () => {
    if (loadFailed || !connection) return;
    const generation = requestGeneration.current;
    setBusy("activate");
    setMessage("");
    try {
      const next = await paymentRequest(municipalityId, "activate");
      if (generation !== requestGeneration.current) return;
      setConnection(next);
      setMessage(
        "Provedor ativado para esta Prefeitura. Novas cobranças passam a usar esta conexão.",
      );
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      setMessage(
        municipalCollectionError(error),
      );
    } finally {
      if (generation === requestGeneration.current) setBusy("");
    }
  };

  return (
    <div className="sig-collection-payment-settings space-y-5" data-collection-payment-settings="true">
      <section data-municipal-payment-readiness={readiness.code} role="status" className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-[0_8px_24px_rgba(15,23,42,0.05)] dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-slate-500 dark:text-slate-300">Situação real da integração bancária</p>
            <h3 className="mt-1 text-base font-extrabold text-slate-950 dark:text-white">
              {busy === "load" ? "Conferindo a configuração no banco..." : readiness.title}
            </h3>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100">
            {readiness.code === "technical_connection_active" ? "Conexão técnica" : "Arrecadação automática pendente"}
          </span>
        </div>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{readiness.detail}</p>
        {readiness.code === "test_only" ? (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            Atenção: uma conta bancária de testes não comprova baixa de guia ou recebimento real.
          </p>
        ) : null}
      </section>
      {!busy && !loadFailed && !connection?.provider ? (
        <p data-municipal-bank-missing="true" role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          Nenhuma conexão de provedor foi encontrada para esta Prefeitura neste ambiente. O cadastro bancário não se transfere automaticamente de testes ou de outra Prefeitura: configure a credencial da instituição titular, salve, teste a integração e só então ative a arrecadação. Um banco por convênio direto exige adaptador homologado, e a baixa manual não significa conciliação automática.
        </p>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
        <div data-collection-payment-card="provider" className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-300">
                Provedor financeiro da Prefeitura
              </p>
              <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-slate-100">
                {providerLabel(provider)}
              </h3>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 dark:text-slate-300">
                Cada Prefeitura contratante possui sua própria conexão. O Access
                Token e o segredo do Webhook são cifrados no servidor e nunca
                ficam disponíveis para outras Prefeituras.
              </p>
            </div>
            <div
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                isActive
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                  : "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isActive ? "bg-emerald-600" : "bg-sky-600"
                }`}
              />
              {statusLabel}
            </div>
          </div>

          <div data-collection-payment-features="true" className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800">
              <CreditCard className="h-5 w-5 text-slate-700 dark:text-slate-200" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cobrança oficial
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-300">
                Linha digitável e código de barras vêm do provedor, nunca são
                fabricados pelo SIGAPRO.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800">
              <Webhook className="h-5 w-5 text-slate-700 dark:text-slate-200" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Baixa automática
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-300">
                A baixa depende da integração homologada da instituição: API, retorno bancário ou notificação autenticada.
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800">
              <ShieldCheck className="h-5 w-5 text-slate-700 dark:text-slate-200" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                Segredos isolados
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-300">
                Tokens e chaves secretas são protegidos no backend por
                Prefeitura.
              </p>
            </div>
          </div>
        </div>

        <div data-collection-payment-card="status" className="rounded-[24px] border border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
              {isActive ? (
                <BadgeCheck className="h-5 w-5 text-emerald-700" />
              ) : (
                <Landmark className="h-5 w-5 text-sky-700" />
              )}
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                Situação da credencial
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-300">
                {connection?.credentials_configured
                  ? connection.credential_fingerprint || "Credencial configurada"
                  : "Nenhum Access Token municipal armazenado"}
              </p>
            </div>
          </div>
          <div className="mt-4 space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p>
              Ambiente:{" "}
              {unregistered ? "Não configurado" : connection?.environment === "production"
                ? "Produção"
                : "Homologação / teste — requer substituição no site oficial"}
            </p>
            <p>
              Webhook:{" "}
              {connection?.webhook_configured
                ? connection.webhook_fingerprint || "configurado"
                : "ainda não configurado"}
            </p>
            <p>
              Último teste:{" "}
              {formatPaymentTestDate(connection?.last_tested_at)}
            </p>
          </div>
        </div>
      </div>

      <section data-bank-pix-api-onboarding="true" className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-extrabold text-slate-950 dark:text-white">Conciliação automática por API Pix</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">Conexão separada da emissão de boleto. A baixa só ocorrerá após confirmação autenticada pelo banco, sem lançamento manual do profissional ou do Financeiro.</p>
          </div>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">Aguardando integração bancária</span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Solicite ao banco</p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-600 dark:text-slate-300">
              <li>API Pix Cobrança e consulta de recebimentos da conta arrecadadora</li>
              <li>Documentação oficial, Client ID, Client Secret e certificado, quando exigido</li>
              <li>Notificações de recebimento (webhook) e acesso de homologação</li>
            </ul>
          </div>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Após contratação</p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-5 text-slate-600 dark:text-slate-300">
              <li>Homologar o conector e validar a titularidade da conta</li>
              <li>Conferir identificador, valor e recebimento diretamente na API</li>
              <li>Baixar a guia e encaminhar o protocolo automaticamente, sem duplicidade</li>
            </ul>
          </div>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-300">A chave Pix atual continua em conferência por extrato. Não substitua o provedor de boleto nem envie credenciais antes de o conector específico ser liberado.</p>
      </section>
      <div data-collection-payment-card="credentials" className="rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-300">
              Credenciais do provedor
            </p>
            <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-slate-100">
              Conectar a conta de arrecadação
            </h3>
            <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-600 dark:text-slate-300">
              {officialPortal ? "Este é o site oficial. Use exclusivamente as credenciais de produção da conta de arrecadação da Prefeitura. Validar a conexão não gera cobrança." : "Use as credenciais de teste próprias da Prefeitura em homologação."}
            </p>
          </div>
          <KeyRound className="h-5 w-5 text-slate-400" />
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label>Provedor</Label>
            <Select
              value={form.provider}
              onValueChange={(value) =>
                setForm((current) => ({
                  ...current,
                  provider: value as typeof current.provider,
                  accessToken: "",
                  webhookSecret: "",
                }))
              }
            >
              <SelectTrigger className="h-11 rounded-xl">
                <SelectValue placeholder="Selecione a modalidade" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="bank_direct">Banco / convênio direto</SelectItem>
                <SelectItem value="mercado_pago">Mercado Pago</SelectItem>
                <SelectItem value="manual">PIX / baixa manual</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Ambiente</Label>
            <Select
              value={form.environment}
              onValueChange={(value) =>
                setForm((current) => ({
                  ...current,
                  environment: value as typeof current.environment,
                  accessToken: "",
                  webhookSecret: "",
                }))
              }
            >
              <SelectTrigger className="h-11 rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {officialPortal ? null : <SelectItem value="test">Homologação / teste</SelectItem>}
                <SelectItem value="production">Produção</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {form.provider === "mercado_pago" ? (
            <>
              <div className="space-y-2">
                <Label>Access Token</Label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={form.accessToken}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      accessToken: event.target.value,
                    }))
                  }
                  placeholder={
                    sameCredentialScope && connection?.credentials_configured
                      ? "Deixe vazio para manter o token deste ambiente"
                      : "Access Token da Prefeitura"
                  }
                />
                <p className="text-xs leading-5 text-slate-500 dark:text-slate-300">
                  Copie o Access Token da aba de produção da aplicação, não a Public Key nem o Client Secret. Nunca é exibido novamente após salvar.
                </p>
              </div>
              <div className="space-y-2">
                <Label>Chave secreta do Webhook</Label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={form.webhookSecret}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      webhookSecret: event.target.value,
                    }))
                  }
                  placeholder={
                    sameCredentialScope && connection?.webhook_configured
                      ? "Deixe vazio para manter a chave deste ambiente"
                      : "Secret signature do Mercado Pago"
                  }
                />
                <p className="text-xs leading-5 text-slate-500 dark:text-slate-300">
                  Copie a assinatura secreta da configuração de Webhooks do mesmo ambiente, não a URL. Usada para validar notificações no backend.
                </p>
              </div>
            </>
          ) : null}
        </div>

        {form.provider === "mercado_pago" && form.environment === "production" ? (
          <div data-municipal-bank-webhook-setup="true" className="mt-4 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">URL oficial para notificações de pagamento</p>
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label="URL de Webhook da Prefeitura" readOnly value={webhookUrl} className="min-w-0 flex-1 font-mono text-xs" />
              <Button type="button" variant="outline" onClick={() => {
                void navigator.clipboard.writeText(webhookUrl)
                  .then(() => setMessage("URL oficial do Webhook copiada. Configure-a na aplicação Mercado Pago da Prefeitura."))
                  .catch(() => setMessage("Selecione a URL exibida e copie-a manualmente."));
              }}>Copiar URL</Button>
            </div>
            <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
              Cadastre esta URL na aplicação Mercado Pago da Prefeitura para notificações de Orders (order).
              Copie a chave secreta desse Webhook para o campo protegido acima.
            </p>
            {!productionRuntimeReady ? (
              <p role="status" data-bank-platform-release-pending="true" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs font-semibold leading-5 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
                O cadastro e a validação da credencial de produção não equivalem à liberação de cobrança. A emissão real depende também da liberação segura da infraestrutura SIGAPRO. Nenhuma cobrança será criada enquanto essa etapa estiver pendente.
              </p>
            ) : null}
            {!connectionMatchesForm ? (
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                Novo provedor ou ambiente: as credenciais anteriores não serão reaproveitadas.
              </p>
            ) : null}
            {form.environment === "production" && !hasWebhookSecret ? (
              <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                A produção exige segredo de Webhook para ativação e baixa automática.
              </p>
            ) : null}
          </div>
        ) : null}
        {form.provider === "mercado_pago" && form.environment === "test" ? (
          <p data-bank-test-webhook-note="true" className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-5 text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
            Homologação: use somente credenciais de teste. A URL acima é apresentada apenas em produção,
            pois o webhook oficial exige notificações de pagamentos reais e não aceita eventos simulados.
          </p>
        ) : null}
        <div role="status" data-municipal-provider-capabilities="true" className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm leading-6 text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
          {form.provider === "mercado_pago"
            ? (officialPortal ? "Mercado Pago · Produção: na aplicação da conta arrecadadora institucional, selecione Produção, copie o Access Token e a assinatura secreta de Webhooks. Salve a conexão abaixo, valide e ative. A validação técnica não cria cobrança nem comprova titularidade ou compensação." : "Mercado Pago: utilize a conta de testes na homologação. A conexão técnica verifica a credencial, mas não confirma cobrança real, conciliação ou titularidade municipal.")
            : form.provider === "bank_direct"
              ? "Banco ou convênio direto: aguarde o conector específico homologado. A configuração de Pix por API será independente do boleto; nenhuma credencial ou conexão ativa será substituída nesta etapa."
              : form.provider === "manual"
                ? "PIX/baixa manual: a Tesouraria confere e registra pagamentos. Esta modalidade não consulta pagamentos automaticamente."
                : "Nenhum provedor selecionado. Cada instituição possui seu próprio contrato e integração; o SIGAPRO não exige Mercado Pago."}
        </div>
        {message ? (
          <div
            role={isCollectionSuccessMessage(message) ? "status" : "alert"}
            className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${
              isCollectionSuccessMessage(message)
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
            }`}
          >
            {message}
          </div>
        ) : null}

        {loadFailed ? <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"><span>Conexão do provedor não confirmada. Credenciais anteriores protegidas; nenhum salvamento foi realizado.</span><Button type="button" variant="outline" disabled={!!busy} onClick={() => void load()}>Tentar conectar novamente</Button></div> : null}
        {connectionMatchesForm && form.provider === "mercado_pago" && !isActive &&
          connection?.last_test_status === "ok" && !hasValidTest ? (
          <p role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
            O teste anterior venceu ou não tem data válida. Teste a conexão novamente para ativar.
          </p>
        ) : null}
        <p className="mt-5 text-sm font-semibold text-slate-700 dark:text-slate-200" data-bank-setup-next-step="true">
          {form.provider === "bank_direct" ? "Próximo passo: solicite a documentação e as credenciais de API ao banco escolhido. A conexão atual continua preservada." : readyForModality ? "Conexão ativa. Prossiga para configurar a modalidade de emissão de guias abaixo."
            : !connectionMatchesForm || hasUnsavedCredentials || (form.provider === "mercado_pago" && !connection?.credentials_configured)
              ? "Próximo passo: salve a conexão bancária neste cartão."
              : form.provider === "mercado_pago" && !hasValidTest
                ? "Próximo passo: valide a conexão salva. Nenhum pagamento será gerado."
                : "Próximo passo: ative a conexão da Prefeitura."}
        </p>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            disabled={Boolean(busy) || loadFailed || !connection || !form.provider || form.provider === "bank_direct" || (officialPortal && form.environment !== "production")}
            onClick={() => void save()}
          >
            {busy === "save" ? "Salvando..." : "Salvar conexão bancária"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            disabled={
              Boolean(busy) || loadFailed || !connection ||
              form.provider !== "mercado_pago" || !connectionMatchesForm ||
              hasUnsavedCredentials || !connection?.credentials_configured
            }
            onClick={() => void test()}
          >
            <RefreshCw className="mr-2 h-4 w-4 shrink-0" />
            {busy === "test" ? "Validando..." : officialPortal ? "Validar conexão de produção" : "Testar conexão"}
          </Button>
          <Button
            type="button"
            className="sig-collection-payment-activate rounded-full bg-slate-950 px-5 !text-white hover:bg-slate-900"
            disabled={
              Boolean(busy) || loadFailed || !connection ||
              !connectionMatchesForm || hasUnsavedCredentials ||
              (!form.provider || form.provider === "bank_direct") ||
              (form.provider === "mercado_pago" &&
                (!hasValidTest || !connection.credentials_configured ||
                (form.environment === "production" && (!connection.webhook_configured || !productionRuntimeReady)))) ||
              isActive
            }
            onClick={() => void activate()}
          >
            {busy === "activate" ? "Ativando..." : "Ativar para a Prefeitura"}
          </Button>
        </div>
      </div>
    </div>
  );
}
