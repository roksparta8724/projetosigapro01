import {beginActionFeedback} from "@/lib/actionFeedback";
import {
  callMunicipalRpc,
  municipalAccessError,
  isMunicipalSchemaCacheError,
} from "@/lib/municipalRpcRecovery";
import { parseMunicipalAmount } from "@/lib/municipalAmount";
import { useEffect, useRef, useState } from "react";
import { Landmark, Save } from "lucide-react";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { PageShell } from "@/components/platform/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import { usePlatformData } from "@/hooks/usePlatformData";
import { databaseClient } from "@/integrations/backend/databaseClient";
import {
  defaultIssRateProfiles,
  defaultApprovalRateProfiles,
  type MunicipalApprovalRateProfile,
  type MunicipalIssRateProfile,
} from "@/lib/platform";

type Fees = {
  taxaProtocolo: number;
  taxaIssPorMetroQuadrado: number;
  taxaAprovacaoFinal: number;
  approvalAliquotPercent: number;
  protocolLedger: number;
  issRateProfiles: MunicipalIssRateProfile[] | null;
  approvalRateProfiles: MunicipalApprovalRateProfile[] | null;
};
const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const money = (n: number) => Number(n).toFixed(2).replace(".", ",");
async function fees(m: string, payload: unknown = null): Promise<Fees> {
  const name = "municipal_fee_settings_v244";
  // Omit the optional write argument on reads. Older Data API catalogs
  // can still require both named arguments, even with a SQL default.
  let explicitNull = false;
  const { data, error } = await callMunicipalRpc(
    name,
    payload === null ? "read" : "save",
    async () => {
      const result = await databaseClient.rpc(name, payload === null && !explicitNull ? { m } : { m, payload });
      if (isMunicipalSchemaCacheError(result.error)) explicitNull = true;
      return result;
    },
  );
  if (error?.code === "42501")
    throw Error(
      "Acesso restrito à administração municipal e à TI Geral com delegação ativa.",
    );
  if (error?.code === "P0001") throw Error(error.message);
  const access = municipalAccessError(error);
  if (access) throw Error(access);
  if (
    error ||
    !data ||
    typeof data !== "object" ||
    !("taxaProtocolo" in data) ||
    !Number.isFinite(data.taxaProtocolo)
  )
    throw Error(
      "Não foi possível confirmar a tabela. Recarregue os valores antes de tentar novamente.",
    );
  return data as Fees;
}

export default function MunicipalFeesPage() {
  const { session } = usePlatformSession();
  const m = session.municipalityId || session.tenantId;
  return (
    <PortalFrame eyebrow="Administração municipal" title="Financeiro">
      <PageShell>
        {m ? (
          <Editor
            key={[m, session.id, session.department, session.role].join(":")}
            m={m}
          />
        ) : (
          <p>Prefeitura não identificada.</p>
        )}
      </PageShell>
    </PortalFrame>
  );
}
function Editor({ m }: { m: string }) {
  const { refreshRemoteStore } = usePlatformData();
  const [snapshot, setSnapshot] = useState<Fees | null>(null);
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    let current = true;
    fees(m)
      .then((data) => {
        if (current) setSnapshot(data);
      })
      .catch((e) => {
        if (current) setMessage(e.message);
      });
    return () => {
      current = false;
      active.current = false;
    };
  }, [m, revision]);
  const reload = () => {
    setSnapshot(null);
    setMessage("");
    setSaved(false);
    setRevision((x) => x + 1);
  };
  if (!snapshot)
    return (
      <div
        role="status"
        className="rounded-2xl border bg-card p-6 text-card-foreground"
      >
        {message || "Consultando a tabela municipal…"}{" "}
        {message && (
          <Button variant="outline" onClick={reload}>
            Recarregar valores
          </Button>
        )}
      </div>
    );
  const iss = snapshot.issRateProfiles?.length
    ? snapshot.issRateProfiles
    : defaultIssRateProfiles.map((p) => ({
        ...p,
        rate: snapshot.taxaIssPorMetroQuadrado,
      }));
  const approval = snapshot.approvalRateProfiles?.length
    ? snapshot.approvalRateProfiles
    : defaultApprovalRateProfiles;
  const save = async (form: HTMLFormElement) => {
    if (lock.current) return;
    setMessage("");
    setSaved(false);
    const fields = new FormData(form);
    const read = (name: string, max?: number) =>
      parseMunicipalAmount(String(fields.get(name) ?? ""), max);
    const feedback=beginActionFeedback("Salvando tabela de taxas…");
    try {
      const issRateProfiles = iss.map((p, i) => ({
        ...p,
        rate: read("iss" + i),
      }));
      const approvalRateProfiles = approval.map((p, i) => {
        const base = { ...p };
        delete base.permitFee;
        const fixed = String(fields.get("fixed" + i) ?? "").trim();
        return {
          ...base,
          rate: read("rate" + i),
          ...(fixed ? { permitFee: read("fixed" + i) } : {}),
        };
      });
      const values = {
        taxaProtocolo: read("protocol"),
        taxaIssPorMetroQuadrado: issRateProfiles[0].rate,
        taxaAprovacaoFinal: read("approval"),
        approvalAliquotPercent: read("percent", 100),
        issRateProfiles,
        approvalRateProfiles,
      };
      lock.current = true;
      setBusy(true);
      const updated = await fees(m, { expected: snapshot, values });
      feedback.success("Tabela de taxas salva no banco oficial");
      if (!active.current) return;
      setSnapshot(updated);
      setSaved(true);
      void refreshRemoteStore().catch(() => undefined);
    } catch (e) {
      feedback.error("Tabela de taxas não confirmada");
      if (active.current)
        setMessage(
          e instanceof Error ? e.message : "Não foi possível salvar a tabela.",
        );
    } finally {
      feedback.dismiss();
      lock.current = false;
      if (active.current) setBusy(false);
    }
  };
  const field = (
    name: string,
    label: string,
    value?: number,
    optional = false,
  ) => (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <Input
        name={name}
        inputMode="decimal"
        required={!optional}
        pattern="[0-9]+([,.][0-9]{1,2})?"
        title="Exemplo: 35,24"
        className="bg-background text-right tabular-nums"
        placeholder={optional ? "Usar taxa geral" : "0,00"}
        defaultValue={value == null ? "" : money(value)}
      />
    </label>
  );
  return (
    <form
      onInvalid={(e) => {
        const el = e.target as HTMLInputElement;
        const section = el.closest("details");
        if (section) section.open = true;
      }}
      className="space-y-4 text-foreground"
      onChange={() => {
        setSaved(false);
        setMessage("");
      }}
      onSubmit={(e) => {
        e.preventDefault();
        void save(e.currentTarget);
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <section className="space-y-5 rounded-2xl border bg-card p-5 text-card-foreground shadow-sm">
          <div className="flex items-center gap-3">
            <Landmark aria-hidden className="size-6 text-primary" />
            <h2 className="text-xl font-semibold">Taxas e valores</h2>
          </div>
          <p className="text-sm text-muted-foreground">
            Os valores entram em vigor nas próximas emissões. Guias já emitidas
            mantêm o valor original.
          </p>
          {snapshot.protocolLedger !== snapshot.taxaProtocolo && (
            <p role="alert">
              A taxa dos serviços está em {brl.format(snapshot.protocolLedger)}.
              Ao salvar, o valor de protocolo abaixo valerá também para os
              serviços.
            </p>
          )}
          <div className="grid gap-4 md:grid-cols-3">
            {field("protocol", "Protocolo único (R$)", snapshot.taxaProtocolo)}
            {field(
              "approval",
              "Taxa geral do alvará (R$)",
              snapshot.taxaAprovacaoFinal,
            )}
            {field(
              "percent",
              "Alíquota de licença (%)",
              snapshot.approvalAliquotPercent,
            )}
          </div>
        </section>
        <section className="space-y-4 rounded-2xl border bg-card p-5 text-card-foreground">
          <h3 className="font-semibold">ISSQN por tipo de obra · R$/m²</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {iss.map((p, i) => (
              <div key={p.id}>{field("iss" + i, p.label, p.rate)}</div>
            ))}
          </div>
        </section>
        <details className="rounded-2xl border bg-card p-5 text-card-foreground">
          <summary className="cursor-pointer font-semibold">
            Aprovação e alvará por padrão de obra · {approval.length} categorias
          </summary>
          <p className="my-3 text-sm text-muted-foreground">
            Deixe a taxa fixa em branco para usar a taxa geral. Informe 0,00
            para aplicar taxa fixa zero.
          </p>
          {approval.map((p, i) => (
            <div
              key={p.id}
              className="grid grid-cols-2 items-center gap-3 border-t py-3 md:grid-cols-[1fr_180px_180px]"
            >
              <strong className="col-span-2 text-sm md:col-span-1">
                {p.label}
              </strong>
              {field("rate" + i, "Referência (R$/m²)", p.rate)}
              {field("fixed" + i, "Taxa fixa (R$)", p.permitFee, true)}
            </div>
          ))}
        </details>
      </fieldset>
      <div className="sticky bottom-2 flex flex-wrap items-center justify-end gap-3 rounded-2xl border bg-card p-4 text-card-foreground shadow-md">
        {message && (
          <>
            <span role="alert" className="mr-auto text-sm text-destructive">
              {message}
            </span>
            <Button type="button" variant="outline" onClick={reload}>
              Recarregar valores
            </Button>
          </>
        )}
        {saved && (
          <span role="status" className="mr-auto text-sm">
            Tabela atualizada e registrada no histórico.
          </span>
        )}
        <Button type="submit" disabled={busy || saved}>
          <Save className="mr-2 size-4" />
          {busy ? "Salvando…" : "Salvar valores"}
        </Button>
      </div>
    </form>
  );
}
