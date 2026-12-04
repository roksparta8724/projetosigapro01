import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  FileSpreadsheet,
  Landmark,
  ReceiptText,
  Scale,
} from "lucide-react";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { InternalTabs } from "@/components/platform/InternalTabs";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertCard } from "@/components/platform/AlertCard";
import { PageHero } from "@/components/platform/PageHero";
import {
  PageMainContent,
  PageMainGrid,
  PageShell,
  PageStatsRow,
} from "@/components/platform/PageShell";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { SectionCard } from "@/components/platform/SectionCard";
import { StatCard } from "@/components/platform/StatCard";
import { TableCard } from "@/components/platform/TableCard";
import {
  buildProcessPath,
  formatCurrency,
  formatOfficialProcessNumber,
  formatOfficialProcessTitle,
  getProcessPaymentGuides,
  isIssFeeConfigured,
  getVisibleProcessesByScope,
} from "@/lib/platform";
import { usePlatformData } from "@/hooks/usePlatformData";
import { useMunicipality } from "@/hooks/useMunicipality";
import { usePlatformSession } from "@/hooks/usePlatformSession";

export function IptuDeskPage() {
  const { session } = usePlatformSession();
  const { municipality, scopeId, institutionSettingsCompat } = useMunicipality();
  const { processes: allProcesses, getInstitutionSettings, issuePaymentGuide } = usePlatformData();
  const [params,setParams]=useSearchParams();
  const requested=params.get("secao");
  const section=requested==="emissao"||requested==="conferencia"||requested==="historico"||requested==="alertas"?requested:"emissao";
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const issueLock=useRef(false);
  const [issueBusyId, setIssueBusyId] = useState("");
  const [issueStatus, setIssueStatus] = useState("");
  const effectiveScopeId = municipality?.id ?? scopeId ?? session.tenantId ?? null;
  const processes = getVisibleProcessesByScope(session, effectiveScopeId, allProcesses);
  const tenantSettings =
    institutionSettingsCompat ?? getInstitutionSettings(effectiveScopeId);
  const issFeeConfigured = isIssFeeConfigured(tenantSettings);

  const issGuides = processes
    .map((process) => ({
      process,
      guide: getProcessPaymentGuides(process, tenantSettings).find(
        (item) => item.kind === "iss_obra",
      ),
    }))
    .filter(
      (
        item,
      ): item is {
        process: (typeof processes)[number];
        guide: NonNullable<ReturnType<typeof getProcessPaymentGuides>[number]>;
      } => Boolean(item.guide),
    );

  const awaitingIssGuide =
    tenantSettings?.issStageEnabled === false || !issFeeConfigured
      ? []
      : processes.filter((process) => {
    const hasIssGuide = getProcessPaymentGuides(process, tenantSettings).some(
      (item) => item.kind === "iss_obra",
    );
    if (hasIssGuide) return false;

    const currentFolder = process.processControl?.currentFolder?.toLowerCase() ?? "";
    const latestDispatchTarget = process.dispatches[0]?.to?.toLowerCase() ?? "";
    const routedToIptu =
      currentFolder.includes("iptu") ||
      currentFolder.includes("fiscal") ||
      latestDispatchTarget.includes("iptu") ||
      latestDispatchTarget.includes("fiscal");

        return (
          routedToIptu &&
          process.status !== "arquivado" &&
          process.status !== "indeferido" &&
          process.status !== "deferido"
        );
      });

  const handleIssueIssGuide = async (processId: string) => {
    if(issueLock.current)return;
    if (tenantSettings?.issStageEnabled === false) {
      setIssueStatus("A etapa de ISSQN está desativada no workflow financeiro desta Prefeitura.");
      return;
    }
    if (!issFeeConfigured) {
      setIssueStatus("A tabela de ISSQN ainda não foi configurada pela Prefeitura.");
      return;
    }

    issueLock.current=true;
    setIssueBusyId(processId);
    setIssueStatus("");
    try {
      await issuePaymentGuide(processId, session.name, "iss_obra");
      setIssueStatus("Guia de ISSQN emitida no banco oficial com sucesso.");
    } catch (error) {
      setIssueStatus(
        error instanceof Error
          ? `Não foi possível emitir a guia de ISSQN: ${error.message}`
          : "Não foi possível emitir a guia de ISSQN no banco oficial.",
      );
    } finally {
      issueLock.current=false;
      setIssueBusyId("");
    }
  };

  const pendingGuides = issGuides.filter(({ guide }) => guide.status === "pendente");
  const validatedGuides = issGuides.filter(({ guide }) => guide.status === "compensada");
  const criticalCases = issGuides.filter(
    ({ process, guide }) =>
      guide.status === "pendente" && (process.sla.breached || process.sla.hoursRemaining <= 8),
  );
  const missingFiscalData = issGuides.filter(
    ({ process }) => !process.property.iptu || !process.property.registration,
  );
  const blockedCases = issGuides.filter(
    ({ process }) => process.status === "pendencia_documental" || process.sla.breached,
  );
  const totalValue = issGuides.reduce((sum, { guide }) => sum + guide.amount, 0);
  const validatedValue = validatedGuides.reduce((sum, { guide }) => sum + guide.amount, 0);

  const recentActivity = issGuides
    .flatMap(({ process, guide }) =>
      process.auditTrail.slice(0, 1).map((entry) => ({
        id: `${process.id}-${entry.id}`,
        protocol: process.protocol,
        title: entry.title,
        detail: guide.label,
        at: entry.at,
      })),
    )
    .slice(0, 5);

  const priorityQueue = [...issGuides].sort((a, b) => {
    const aCritical =
      a.guide.status === "pendente" && (a.process.sla.breached || a.process.sla.hoursRemaining <= 8);
    const bCritical =
      b.guide.status === "pendente" && (b.process.sla.breached || b.process.sla.hoursRemaining <= 8);

    if (aCritical !== bCritical) return aCritical ? -1 : 1;
    if (a.guide.status !== b.guide.status) return a.guide.status === "pendente" ? -1 : 1;
    return a.process.sla.hoursRemaining - b.process.sla.hoursRemaining;
  });

  const matches=(process:(typeof processes)[number],guideCode="")=>[process.protocol,process.title,process.address,process.property.iptu,guideCode].filter(Boolean).join(" ").toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR"));
  const emissionRows=awaitingIssGuide.filter(p=>matches(p));
  const reviewRows=priorityQueue.filter(({process,guide})=>matches(process,guide.code));
  const rowCount=section==="emissao"?emissionRows.length:reviewRows.length;
  const pages=Math.max(1,Math.ceil(rowCount/15)),currentPage=Math.min(page,pages),start=(currentPage-1)*15;
  const changeSection=(next:string)=>{setSearch("");setPage(1);setParams(prev=>{const p=new URLSearchParams(prev);p.set("secao",next);return p;});};
  return (
    <PortalFrame
      eyebrow="SETOR FISCAL"
      title="ISSQN, verificação fiscal e conformidade da arrecadação"
    >
      <PageShell>
        <PageHero
          eyebrow="Verificação fiscal"
          title="ISSQN e conferência fiscal"
          description="Emissão, conferência e acompanhamento das guias do setor."
          icon={Landmark}
          actions={
            <div className="flex flex-wrap gap-3">
              <Link to="/prefeitura/financeiro">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full border border-slate-200 bg-white/96 text-slate-700 shadow-sm hover:border-slate-300 hover:bg-white hover:text-slate-950 dark:border-white/10 dark:bg-white/5 dark:text-slate-100 dark:hover:border-white/20 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  Visão geral
                </Button>
              </Link>
              <Link to="/prefeitura/financeiro/protocolos">
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full border border-slate-200 bg-white/96 text-slate-700 shadow-sm hover:border-slate-300 hover:bg-white hover:text-slate-950 dark:border-white/10 dark:bg-white/5 dark:text-slate-100 dark:hover:border-white/20 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  Protocolos e recolhimento
                </Button>
              </Link>
              <Link to="/prefeitura/financeiro/iptu">
                <Button
                  type="button"
                  className="rounded-full border border-sky-300/30 bg-[linear-gradient(135deg,#0f4a7a_0%,#2f6ea8_100%)] text-white shadow-[0_12px_24px_rgba(15,23,42,0.24)] hover:brightness-105"
                >
                  Fiscal e ISSQN
                </Button>
              </Link>
            </div>
          }
        />

        {tenantSettings?.issStageEnabled === false ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
            A etapa de ISSQN está desativada no workflow financeiro desta Prefeitura. Nenhuma nova guia de ISSQN será emitida.
          </div>
        ) : !issFeeConfigured ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            A etapa de ISSQN está ativa, mas a tabela municipal ainda não foi configurada. A emissão permanece bloqueada até o Administrador ou Financeiro salvar as alíquotas oficiais.
          </div>
        ) : null}

        <PageStatsRow className="xl:grid-cols-4">
          <StatCard
            label="ISSQN no setor"
            value={String(issGuides.length + awaitingIssGuide.length)}
            description={`${awaitingIssGuide.length} aguardando emissão e ${issGuides.length} guia(s) emitida(s)`}
            icon={ReceiptText}
            tone="blue"
          />
          <StatCard
            label="Pendências fiscais"
            value={String(pendingGuides.length)}
            description="Guias sem compensação confirmada"
            icon={FileSpreadsheet}
            tone="amber"
          />
          <StatCard
            label="Validados"
            value={String(validatedGuides.length)}
            description="Casos já conciliados pelo setor"
            icon={CheckCircle2}
            tone="emerald"
          />
          <StatCard
            label="Casos críticos"
            value={String(criticalCases.length)}
            description="Pendências com pressão de prazo"
            icon={Clock3}
            tone="rose"
          />
        </PageStatsRow>

        <InternalTabs persistInUrl={false} value={section} onChange={changeSection} disabled={Boolean(issueBusyId)} items={[{value:"emissao",label:"Aguardando emissão"},{value:"conferencia",label:"Conferência de guias"},{value:"alertas",label:"Pendências e riscos"},{value:"historico",label:"Histórico"}]}/>
        {(section==="emissao"||section==="conferencia")&&<PageMainGrid className="xl:grid-cols-1">
          <PageMainContent>
            <TableCard
              title={section==="emissao"?"Guias aguardando emissão":"Guias emitidas"}
              description="Localize o processo e execute a atividade correspondente."
              icon={Scale}
              actions={
                <div className="flex flex-wrap gap-2">
                  <Badge
                    variant="outline"
                    className="rounded-full border-slate-200 bg-slate-50 text-slate-700"
                  >
                    {formatCurrency(totalValue)} em base fiscal
                  </Badge>
                  <Badge
                    variant="outline"
                    className="rounded-full border-emerald-200 bg-emerald-50 text-emerald-700"
                  >
                    {formatCurrency(validatedValue)} validados
                  </Badge>
                </div>
              }
            >
              <div className="space-y-4">
                <label className="grid gap-2 text-sm font-medium">Pesquisar protocolo, endereço, inscrição ou guia<Input value={search} disabled={Boolean(issueBusyId)} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Pesquisar registros fiscais"/></label>
                {issueStatus ? (
                  <div className={`rounded-2xl border px-4 py-3 text-sm ${
                    issueStatus.startsWith("Guia de ISSQN emitida")
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}>
                    {issueStatus}
                  </div>
                ) : null}

                {section==="emissao"&&emissionRows.length > 0 ? (
                  <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4">
                    <div className="mb-4">
                      <p className="text-sm font-semibold text-slate-950">Aguardando emissão de ISSQN</p>
                      <p className="mt-1 text-sm text-slate-600">
                        Processos encaminhados ao setor fiscal que ainda não possuem guia de ISSQN emitida.
                      </p>
                    </div>
                    <div className="space-y-3">
                      {emissionRows.slice(start,start+15).map((process) => (
                        <div
                          key={`${process.id}:awaiting-iss`}
                          className="flex flex-col gap-3 rounded-2xl border border-sky-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-950">{formatOfficialProcessNumber(process.protocol)}</p>
                            <p className="mt-1 line-clamp-1 text-sm text-slate-600">{formatOfficialProcessTitle({ title: process.title, type: process.type })}</p>
                            <p className="mt-1 text-xs text-slate-500">
                              Área: {process.property.area.toFixed(2)} m² • Uso: {process.property.usage || "não informado"}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button asChild variant="outline" className="rounded-full">
                              <Link to={buildProcessPath(process)}>Abrir processo</Link>
                            </Button>
                            <Button
                              type="button"
                              className="rounded-full"
                              disabled={Boolean(issueBusyId)}
                              onClick={() => void handleIssueIssGuide(process.id)}
                            >
                              {issueBusyId === process.id ? "Emitindo..." : "Emitir guia ISSQN"}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {rowCount===0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-600">
                    Nenhum registro localizado nesta seção.
                  </div>
                ) : null}

                {section==="conferencia"&&reviewRows.slice(start,start+15).map(({ process, guide }) => {
                  const isCritical =
                    guide.status === "pendente" &&
                    (process.sla.breached || process.sla.hoursRemaining <= 8);
                  const hasMissingFiscalData =
                    !process.property.iptu || !process.property.registration;

                  return (
                    <div
                      key={`${process.id}:${guide.code}`}
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-base font-semibold text-slate-950">
                              {formatOfficialProcessNumber(process.protocol)}
                            </p>
                            <Badge
                              variant="outline"
                              className={
                                guide.status === "compensada"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : "border-amber-200 bg-amber-50 text-amber-600 dark:text-amber-400"
                              }
                            >
                              {guide.status === "compensada" ? "✅ Validado" : "⚠ Pendente"}
                            </Badge>
                            {isCritical ? (
                              <Badge
                                variant="outline"
                                className="border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400"
                              >
                                ⏱ Crítico
                              </Badge>
                            ) : null}
                            {hasMissingFiscalData ? (
                              <Badge
                                variant="outline"
                                className="border-amber-200 bg-amber-50 text-amber-600 dark:text-amber-400"
                              >
                                Dados fiscais incompletos
                              </Badge>
                            ) : null}
                          </div>

                          <p
                            className="mt-2 line-clamp-2 text-sm font-medium leading-6 text-slate-900"
                            title={formatOfficialProcessTitle({ title: process.title, type: process.type })}
                          >
                            {formatOfficialProcessTitle({ title: process.title, type: process.type })}
                          </p>
                          <p
                            className="mt-1 sig-fit-copy text-sm text-slate-500"
                            title={process.address}
                          >
                            {process.address}
                          </p>
                        </div>

                        <Button asChild variant="outline" className="rounded-full">
                          <Link to={buildProcessPath(process)}>Abrir processo</Link>
                        </Button>
                      </div>

                      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                            Guia
                          </p>
                          <p
                            className="mt-2 sig-fit-title text-sm font-semibold text-slate-950"
                            title={guide.code}
                          >
                            {guide.code}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                            Valor ISSQN
                          </p>
                          <p className="mt-2 text-sm font-semibold text-slate-950">
                            {formatCurrency(guide.amount)}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                            Cadastro fiscal
                          </p>
                          <p className="mt-2 text-sm font-semibold text-slate-950">
                            IPTU {process.property.iptu || "não informado"}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Matrícula {process.property.registration || "não informada"}
                          </p>
                        </div>
                        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                            Verificação
                          </p>
                          <p className="mt-2 text-sm font-semibold text-slate-950">
                            {process.property.area.toFixed(2)} m²
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            SLA {process.sla.hoursRemaining}h
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3" aria-label="Paginação fiscal"><span className="text-sm text-muted-foreground">{rowCount} registro(s) · Página {currentPage} de {pages}</span><div className="flex gap-2"><Button type="button" variant="outline" disabled={currentPage<=1||Boolean(issueBusyId)} onClick={()=>setPage(currentPage-1)}>Anterior</Button><Button type="button" variant="outline" disabled={currentPage>=pages||Boolean(issueBusyId)} onClick={()=>setPage(currentPage+1)}>Próxima</Button></div></nav>
              </div>
            </TableCard>
          </PageMainContent>
        </PageMainGrid>}
        {section==="alertas"&&<div className="grid gap-4">
            <SectionCard
              title="Alertas e conformidade"
              description="Riscos imediatos da fila fiscal."
            >
              <div className="space-y-3">
                <AlertCard
                  title="⛔ Casos bloqueados"
                  description={
                    blockedCases.length > 0
                      ? `${blockedCases.length} processo(s) com bloqueio documental ou prazo vencido.`
                      : "Nenhum bloqueio fiscal relevante agora."
                  }
                  tone={blockedCases.length > 0 ? "danger" : "success"}
                  icon={AlertTriangle}
                />
                <AlertCard
                  title="📄 Dados fiscais ausentes"
                  description={
                    missingFiscalData.length > 0
                      ? `${missingFiscalData.length} cadastro(s) sem IPTU ou matrícula completa.`
                      : "Base fiscal completa na fila atual."
                  }
                  tone={missingFiscalData.length > 0 ? "warning" : "success"}
                  icon={FileSpreadsheet}
                />
                <AlertCard
                  title="📌 Atenção de compliance"
                  description={
                    criticalCases.length > 0
                      ? `${criticalCases.length} caso(s) podem comprometer prazo e arrecadação.`
                      : "Sem pressão crítica de compliance no momento."
                  }
                  tone={criticalCases.length > 0 ? "warning" : "success"}
                  icon={Scale}
                />
              </div>
            </SectionCard>
        </div>}
        {section==="historico"&&<div className="grid gap-4 lg:grid-cols-2">
            <SectionCard
              title="Validações recentes"
              description="Últimos casos conciliados."
            >
              <div className="space-y-3">
                {validatedGuides.slice(0, 4).map(({ process, guide }) => (
                  <div
                    key={`${process.id}:${guide.code}:validated`}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-950">
                          {formatOfficialProcessNumber(process.protocol)}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">{guide.code}</p>
                      </div>
                      <span className="text-sm font-semibold text-emerald-700">
                        {formatCurrency(guide.amount)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>

            <SectionCard
              title="Histórico recente"
              description="Movimentos recentes do setor."
            >
              <div className="space-y-3">
                {recentActivity.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                  >
                    <p className="text-sm font-semibold text-slate-950">{formatOfficialProcessNumber(entry.protocol)}</p>
                    <p className="mt-1 text-sm text-slate-700">{entry.title}</p>
                    <p className="mt-1 text-xs text-slate-500">{entry.detail}</p>
                    <p className="mt-2 text-xs text-slate-400">{entry.at}</p>
                  </div>
                ))}
              </div>
            </SectionCard>

        </div>}
      </PageShell>
    </PortalFrame>
  );
}
