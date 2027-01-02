import {beginActionFeedback} from "@/lib/actionFeedback";
import {processReferenceSearchValues} from "@/lib/platform";
import {CaixaPixStatementPanel} from "@/components/platform/CaixaPixStatementPanel";
import {formatPreProtocolReference} from "@/lib/paymentReferenceDisplay";
import {
  ArrowRight,
  Archive,
  Banknote,
  CheckCircle2,
  Building2,
  FileSpreadsheet,
  FolderOpen,
  Landmark,
  ReceiptText,
  Search,
  ChevronLeft,
  ChevronRight,
  Scale,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCard } from "@/components/platform/AlertCard";
import { FeeTableManager } from "@/components/platform/FeeTableManager";
import { InternalTabs } from "@/components/platform/InternalTabs";
import { PageHeader } from "@/components/platform/PageHeader";
import { MarkerSelector } from "@/components/platform/MarkerSelector";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { SectionCard } from "@/components/platform/SectionCard";
import { TableCard } from "@/components/platform/TableCard";
import {
  PageMainContent,
  PageMainGrid,
  PageShell,
  PageSideContent,
  PageStatsRow,
} from "@/components/platform/PageShell";
import { StatCard } from "@/components/platform/StatCard";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  buildProcessPath,
  defaultApprovalRateProfiles,
  defaultIssRateProfiles,
  formatCurrency,
  formatOfficialProcessNumber,
  formatOfficialProcessTitle,
  getOfficialProcessSequence,
  getPaymentGuideDisplayReference,
  getProcessPaymentGuides,
  getVisibleProcessesByScope,
  resolveSessionOperationalArea,
  type PaymentGuideKind,
  isFinalApprovalFeeConfigured,
  isOccupancyPermitProcessType,
  isIssFeeConfigured,
} from "@/lib/platform";
import { collectionModeLabel } from "@/lib/paymentCollection";
import {isFinancialTestGuide,isPendingFinancialGuide,isReportedCompensatedGuide,isBankVerifiedFinancialGuide,guideFinancialEvidenceLabel,summarizeFinancialGuideEvidence} from "@/lib/qaPaymentEvidence";
import { resolveProcessDispatchAuthor } from "@/lib/dispatchActorIdentity";
import {
  type MunicipalFeeRule,
  type MunicipalFeeTable,
} from "@/lib/govtech";
import { useMunicipality } from "@/hooks/useMunicipality";
import { usePlatformData } from "@/hooks/usePlatformData";
import { useLivePlatformRefresh } from "@/hooks/useLivePlatformRefresh";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import {useMunicipalFinancialDisclosure} from "@/hooks/useMunicipalFinancialDisclosure";
import { groupFinancialGuidesByProcess, findOfficialProcessSequenceConflicts } from "@/lib/financeOfficialProcessLedger";
import "@/styles/sigapro-finance-premium.css";

type FinanceSection =
  | "visao-geral"
  | "guias"
  | "pagamentos"
  | "conciliacao"
  | "tabelas"
  | "workflow"
  | "historico";

export function FinanceDeskPage() {
  const { session } = usePlatformSession();
  const financialDisclosure=useMunicipalFinancialDisclosure(session);
  const institutionalAmount=(value:number)=>financialDisclosure.allowed?formatCurrency(value):"Restrito";
  const navigate = useNavigate();
  const { municipality, scopeId, institutionSettingsCompat, municipalityId } = useMunicipality();
  const {
    processes: allProcesses,
    sessionUsers,
    refreshRemoteStore,
    getInstitutionSettings,
    saveInstitutionSettings,
    issuePaymentGuide,
    markGuideAsPaid,
  } = usePlatformData();
  const effectiveScopeId = municipality?.id ?? scopeId ?? session.tenantId ?? null;
  useLivePlatformRefresh(refreshRemoteStore, { intervalMs: 20000, refreshOnMount: false });
  const processes = getVisibleProcessesByScope(session, effectiveScopeId, allProcesses);
  const financeLedgerProcesses = useMemo(
    () =>
      allProcesses.filter(
        (process) =>
          Boolean(effectiveScopeId) &&
          (process.municipalityId ?? process.tenantId) === effectiveScopeId,
      ),
    [allProcesses, effectiveScopeId],
  );
  const tenantSettings = institutionSettingsCompat ?? getInstitutionSettings(effectiveScopeId ?? session.tenantId);
  const issFeeConfigured = isIssFeeConfigured(tenantSettings);
  const finalFeeConfigured = isFinalApprovalFeeConfigured(tenantSettings);
  const [section, setSection] = useState<FinanceSection>("guias");
  const [guideSearch, setGuideSearch] = useState("");
  const [guidePage, setGuidePage] = useState(1);
  const [guidePageSize, setGuidePageSize] = useState<25 | 50 | 100>(25);
  const [guideFilter, setGuideFilter] = useState<"todas" | "pendentes" | "compensadas" | "simulacoes" | "pre">("todas");
  const [selectedGuideProcessIds, setSelectedGuideProcessIds] = useState<string[]>([]);
  const [guideListFeedback, setGuideListFeedback] = useState("");

  const [workflowStatus, setWorkflowStatus] = useState("");
  const [constructionGuideStatus, setConstructionGuideStatus] = useState("");
  const [constructionGuideBusyId, setConstructionGuideBusyId] = useState("");
  const [manualPaymentStatus, setManualPaymentStatus] = useState("");
  const [manualPaymentBusyKey, setManualPaymentBusyKey] = useState("");
  const currentUnit = session.department || session.title || "Financeiro";
  const canConfirmManualPayment =
    session.role !== "prefeitura_admin" &&
    resolveSessionOperationalArea(session) === "financeiro";
  const canConfigureWorkflow =
    session.role === "prefeitura_admin" ||
    session.role === "master_admin" ||
    session.role === "master_ops";
  const constructionGuideIssuerMode =
    tenantSettings?.constructionGuideIssuerMode ?? "analise";
  const financeCanIssueConstructionGuide =
    constructionGuideIssuerMode === "financeiro" || constructionGuideIssuerMode === "ambos";

  // O financeiro precisa manter o livro histórico de guias da Prefeitura mesmo
  // depois que o processo muda de pasta (ex.: volta para Análise Urbanística).
  // A fila operacional continua usando `processes`; somente o livro financeiro
  // usa todos os processos do mesmo município.
  const controlGuides = financeLedgerProcesses.flatMap((process) =>
    getProcessPaymentGuides(process, tenantSettings).map((guide) => ({
      process,
      guide,
    })),
  );
  const guides = controlGuides.filter(({ guide }) => guide.kind !== "protocolo");
  const issGuides = guides.filter(({ guide }) => guide.kind === "iss_obra");
  const approvalGuides = guides.filter(({ guide }) => guide.kind === "aprovacao_final");
  const settledGuides = guides.filter(({guide})=>isReportedCompensatedGuide(guide));
  const pendingGuides = guides.filter(({guide})=>isPendingFinancialGuide(guide));
  const controlFinancialSummary = summarizeFinancialGuideEvidence(
    controlGuides.map(({guide})=>guide),
  );
  const simulatedGuideCount=controlFinancialSummary.synthetic.length;
  const pendingConstructionGuideProcesses = financeCanIssueConstructionGuide
    ? processes.filter((process) => {
        if (isOccupancyPermitProcessType(process.type)) return false;
        const hasGuide = getProcessPaymentGuides(process, tenantSettings).some(
          (guide) => guide.kind === "iss_obra",
        );
        const hasFinanceRequest = process.dispatches.some(
          (dispatch) =>
            /(issqn|iss|projeto).*guia|guia.*(issqn|iss|projeto)/i.test(dispatch.subject) &&
            ["aguardando", "respondido"].includes(dispatch.status) &&
            /financ/i.test(dispatch.to),
        );
        return hasFinanceRequest && !hasGuide;
      })
    : [];
  const getPendingConstructionGuideRequest = (processId: string) =>
    processes
      .find((process) => process.id === processId)
      ?.dispatches.find(
        (dispatch) =>
          /(issqn|iss|projeto).*guia|guia.*(issqn|iss|projeto)/i.test(dispatch.subject) &&
          ["aguardando", "respondido"].includes(dispatch.status) &&
          /financ/i.test(dispatch.to),
      );
  const pendingHabiteSeGuideProcesses = processes.filter((process) => {
    if (!isOccupancyPermitProcessType(process.type)) return false;
    const hasGuide = getProcessPaymentGuides(process, tenantSettings).some(
      (guide) => guide.kind === "habite_se",
    );
    const hasFinanceRequest = process.dispatches.some(
      (dispatch) =>
        /guia.*habite|habite.*guia/i.test(dispatch.subject) &&
        ["aguardando", "respondido"].includes(dispatch.status) &&
        /financ/i.test(dispatch.to),
    );
    return hasFinanceRequest && !hasGuide;
  });

  const getPendingHabiteSeGuideRequest = (processId: string) =>
    processes
      .find((process) => process.id === processId)
      ?.dispatches.find(
        (dispatch) =>
          /guia.*habite|habite.*guia/i.test(dispatch.subject) &&
          ["aguardando", "respondido"].includes(dispatch.status) &&
          /financ/i.test(dispatch.to),
      );
  const handleManualPaymentConfirmation = async (
    processId: string,
    guideKind: PaymentGuideKind,
  ) => {
    if (!canConfirmManualPayment) {
      setManualPaymentStatus(
        "A confirmação manual de pagamento está disponível somente para o setor Financeiro.",
      );
      return;
    }
    if (guideKind === "protocolo") {
      setManualPaymentStatus(
        "A guia inicial continua sob responsabilidade do Setor de Protocolo.",
      );
      return;
    }

    const busyKey = processId + ":" + guideKind;
    setManualPaymentBusyKey(busyKey);
    setManualPaymentStatus("");

    const feedback=beginActionFeedback("Confirmando pagamento…");
    try {
      await markGuideAsPaid(processId, session.name, guideKind);
      feedback.success("Confirmação financeira registrada");
      setManualPaymentStatus(
        "Pagamento confirmado manualmente pelo Financeiro. A guia foi marcada como compensada.",
      );
    } catch (error) {
      feedback.error();
      setManualPaymentStatus(
        error instanceof Error
          ? "Não foi possível confirmar o pagamento: " + error.message
          : "Não foi possível confirmar o pagamento.",
      );
    } finally {
      feedback.dismiss();
      setManualPaymentBusyKey("");
    }
  };

  const handleWorkflowSetting = async (
    key: "issStageEnabled" | "finalApprovalFeeEnabled",
    enabled: boolean,
  ) => {
    if (!canConfigureWorkflow) return;
    if (!tenantSettings) {
      setWorkflowStatus("Nenhuma Prefeitura ativa foi localizada para alterar o workflow.");
      return;
    }
    if (enabled && key === "issStageEnabled" && !issFeeConfigured) {
      setWorkflowStatus("Configure e salve a tabela oficial de ISSQN antes de ativar esta etapa.");
      return;
    }
    if (enabled && key === "finalApprovalFeeEnabled" && !finalFeeConfigured) {
      setWorkflowStatus("Configure e salve a tabela oficial da guia de aprovação/Alvará antes de ativar esta etapa.");
      return;
    }

    setWorkflowStatus("");
    const feedback=beginActionFeedback("Salvando configuração financeira…");
    try {
      await saveInstitutionSettings({
        ...tenantSettings,
        [key]: enabled,
      });
      feedback.success("Workflow financeiro salvo no banco oficial");
      setWorkflowStatus("Workflow financeiro salvo no banco oficial.");
    } catch (error) {
      feedback.error();
      setWorkflowStatus(
        error instanceof Error
          ? `Não foi possível salvar o workflow financeiro: ${error.message}`
          : "Não foi possível salvar o workflow financeiro no banco oficial.",
      );
    }finally{feedback.dismiss();}
  };

  const handleConstructionGuideIssuerMode = async (
    mode: "analise" | "financeiro" | "ambos",
  ) => {
    if (!tenantSettings) {
      setWorkflowStatus("Nenhuma Prefeitura ativa foi localizada para alterar o workflow.");
      return;
    }
    if (!canConfigureWorkflow) {
      setWorkflowStatus("Somente o administrador da Prefeitura pode definir quem emite a Guia de ISSQN / Projeto.");
      return;
    }

    setWorkflowStatus("");
    const feedback=beginActionFeedback("Salvando responsabilidade de emissão…");
    try {
      await saveInstitutionSettings({
        ...tenantSettings,
        constructionGuideIssuerMode: mode,
      });
      feedback.success("Responsabilidade de emissão salva");
      setWorkflowStatus("Workflow financeiro salvo no banco oficial.");
    } catch (error) {
      feedback.error();
      setWorkflowStatus(
        error instanceof Error
          ? `Não foi possível salvar a responsabilidade de emissão: ${error.message}`
          : "Não foi possível salvar a responsabilidade de emissão no banco oficial.",
      );
    }finally{feedback.dismiss();}
  };

  const handleIssueConstructionGuide = async (processId: string) => {
    if (!financeCanIssueConstructionGuide) {
      setConstructionGuideStatus("O administrador da Prefeitura não autorizou a emissão desta guia pelo Financeiro.");
      return;
    }

    setConstructionGuideBusyId(processId);
    setConstructionGuideStatus("");
    const feedback=beginActionFeedback("Emitindo guia de ISSQN / Projeto…");
    try {
      await issuePaymentGuide(processId, session.name, "iss_obra");
      feedback.success("Guia emitida e vinculada ao processo");
      setConstructionGuideStatus("Guia de ISSQN / Projeto emitida pelo Financeiro e vinculada ao processo.");
    } catch (error) {
      feedback.error();
      setConstructionGuideStatus(
        error instanceof Error
          ? `Não foi possível emitir a guia: ${error.message}`
          : "Não foi possível emitir a guia no banco oficial.",
      );
    } finally {
      feedback.dismiss();
      setConstructionGuideBusyId("");
    }
  };

  const totalValue = guides.filter(({guide})=>!isFinancialTestGuide(guide))
    .reduce((sum, { guide }) => sum + guide.amount, 0);
  const settledValue = settledGuides.reduce((sum, { guide }) => sum + guide.amount, 0);
  const settledBankVerifiedValue=settledGuides
    .filter(({guide})=>isBankVerifiedFinancialGuide(guide))
    .reduce((sum,{guide})=>sum+guide.amount,0);
  const openProcessCount = processes.filter(
    (process) => !["rascunho", "deferido", "indeferido", "arquivado"].includes(process.status),
  ).length;
  const controlIssuedValue = controlFinancialSummary.issuedAmount;
  const controlPendingValue = controlFinancialSummary.pendingAmount;
  const controlSettledValue = controlFinancialSummary.compensatedAmount;

  const inconsistencyCount = guides.filter(({ process, guide }) => {
    if (!isPendingFinancialGuide(guide)) return false;
    return process.status === "deferido" || process.status === "arquivado";
  }).length;

  const unmatchedPayments = pendingGuides.filter(({ process }) => process.status === "deferido");
  const manualConfirmationTasks = pendingGuides.filter(({ process }) => process.status !== "pagamento_pendente");
  const criticalPending = pendingGuides.slice(0, 8);

  const recentFinancialEvents = processes
    .flatMap((process) =>
      process.auditTrail
        .filter((entry) => entry.category === "financeiro")
        .slice(0, 2)
        .map((entry) => ({
          id: `${process.id}-${entry.id}`,
          protocol: process.protocol,
          title: entry.title,
          detail: entry.detail,
          actor: entry.actor,
          at: entry.at,
        })),
    )
    .slice(0, 10);
  const dispatchRows = useMemo(
    () =>
      processes.flatMap((process) =>
        process.dispatches.map((dispatch) => ({
          id: `${process.id}-${dispatch.id}`,
          processId: process.id,
          protocol: process.protocol,
          title: process.title,
          from: dispatch.from,
          to: dispatch.to,
          subject: dispatch.subject,
          dueDate: dispatch.dueDate,
          dispatchStatus: dispatch.status,
          priority: dispatch.priority ?? "media",
          assignedTo: dispatch.assignedTo || "",
          currentFolder: process.processControl?.currentFolder || dispatch.to || process.sla.currentStage,
        })),
      ),
    [processes],
  );
  const receivedAtFinance = useMemo(
    () =>
      dispatchRows.filter(
        (item) =>
          item.to.toLowerCase().includes(currentUnit.toLowerCase()) ||
          item.currentFolder.toLowerCase().includes(currentUnit.toLowerCase()),
      ),
    [currentUnit, dispatchRows],
  );
  const generatedByFinance = useMemo(
    () => dispatchRows.filter((item) => item.from.toLowerCase().includes(currentUnit.toLowerCase())),
    [currentUnit, dispatchRows],
  );
  const restrictedTransitCount = useMemo(
    () => processes.filter((process) => (process.processControl?.externalTransitView ?? "completo") === "restrito").length,
    [processes],
  );
  const criticalDispatches = useMemo(
    () =>
      dispatchRows.filter(
        (item) => item.priority === "critica" || item.priority === "alta" || item.dispatchStatus === "aguardando",
      ).slice(0, 5),
    [dispatchRows],
  );

  const issuedGuideRows = useMemo(() => {
    const guideOrder: Record<PaymentGuideKind, number> = {
      protocolo: 0,
      iss_obra: 1,
      habite_se: 2,
      aprovacao_final: 3,
    };

    return [...controlGuides].sort((a, b) => {
      const aSequence = getOfficialProcessSequence(a.process);
      const bSequence = getOfficialProcessSequence(b.process);

      // Processo oficial sempre fica no livro sequencial; pré-protocolo ainda
      // não pago fica separado no fim e nunca ocupa posição da sequência PM.
      if (Boolean(aSequence) !== Boolean(bSequence)) {
        return aSequence ? -1 : 1;
      }

      if (aSequence && bSequence) {
        if (aSequence.year !== bSequence.year) return bSequence.year - aSequence.year;
        if (aSequence.number !== bSequence.number) {
          return bSequence.number - aSequence.number;
        }

        const kindDelta = guideOrder[a.guide.kind] - guideOrder[b.guide.kind];
        if (kindDelta !== 0) return kindDelta;
      }

      const aIssued = a.guide.issuedAt ? new Date(a.guide.issuedAt).getTime() : 0;
      const bIssued = b.guide.issuedAt ? new Date(b.guide.issuedAt).getTime() : 0;
      if (aIssued !== bIssued) return bIssued - aIssued;

      return a.guide.code.localeCompare(b.guide.code, "pt-BR", { numeric: true });
    });
  }, [controlGuides]);


  // O livro conserva a ordem oficial e o histórico financeiro integral.
  // Filtros e paginação são apenas de consulta; nenhuma guia ou status muda.
  const filteredIssuedGuideRows = useMemo(() => {
    const query = guideSearch.trim().toLocaleLowerCase("pt-BR");
    return issuedGuideRows.filter(({ process, guide }) => {
      if (guideFilter === "pendentes" && !isPendingFinancialGuide(guide)) return false;
      if (guideFilter === "compensadas" &&
          (!isReportedCompensatedGuide(guide) || isFinancialTestGuide(guide))) return false;
      if (guideFilter === "simulacoes" && !isFinancialTestGuide(guide)) return false;
      if (guideFilter === "pre" && Boolean(getOfficialProcessSequence(process))) return false;
      if (!query) return true;
      const searchableFields = [
        getPaymentGuideDisplayReference(process, guide), guide.code,
        guide.label, ...processReferenceSearchValues(process,false),
        process.ownerName, process.title,
      ];
      return searchableFields.some(value => String(value ?? "")
        .toLocaleLowerCase("pt-BR").includes(query));
    });
  }, [issuedGuideRows, guideSearch, guideFilter]);
  // A sequência é do PROCESSO, nunca da guia. Exibir DAM, ISSQN e Habite-se
  // sob a mesma posição oficial, inclusive ao paginar por milhares de pastas.
  // A busca por uma guia não muda o identificador persistido do processo.
  const groupedIssuedProcessRows = useMemo(
    () => groupFinancialGuidesByProcess(filteredIssuedGuideRows),
    [filteredIssuedGuideRows],
  );
  const issuedProcessCount = useMemo(
    () => groupFinancialGuidesByProcess(issuedGuideRows).length,
    [issuedGuideRows],
  );
  // Duas pastas diferentes NÃO podem ser tratadas como uma só por partilharem
  // o mesmo identificador oficial: sinalizar possível colisão sem renumerar.
  const conflictingOfficialSequences = useMemo(
    () => findOfficialProcessSequenceConflicts(
      issuedGuideRows,
      (process) => {
        const official = getOfficialProcessSequence(process);
        return official ? official.year + "/" + official.number : null;
      },
    ),
    [issuedGuideRows],
  );
  const guideFilterOptions = [
    { value: "todas", label: "Todas", count: issuedGuideRows.length },
    { value: "pendentes", label: "Pendentes", count: issuedGuideRows.filter(({ guide }) => isPendingFinancialGuide(guide)).length },
    { value: "compensadas", label: "Compensação registrada", count: issuedGuideRows.filter(({ guide }) => isReportedCompensatedGuide(guide) && !isFinancialTestGuide(guide)).length },
    { value: "simulacoes", label: "Simulações", count: issuedGuideRows.filter(({ guide }) => isFinancialTestGuide(guide)).length },
    { value: "pre", label: "Pré-protocolos", count: issuedGuideRows.filter(({ process }) => !getOfficialProcessSequence(process)).length },
  ] as const;
  const guidePageCount = Math.max(1, Math.ceil(groupedIssuedProcessRows.length / guidePageSize));
  const currentGuidePage = Math.min(guidePage, guidePageCount);
  const paginatedIssuedProcessGroups = groupedIssuedProcessRows.slice(
    (currentGuidePage - 1) * guidePageSize,
    currentGuidePage * guidePageSize,
  );
  const canRequestUnitCompletion =
    session.role !== "prefeitura_admin" &&
    resolveSessionOperationalArea(session) === "financeiro";
  const selectablePageProcessIds = Array.from(new Set(
    paginatedIssuedProcessGroups
      .filter(({ process }) => process.isOfficial !== false && Boolean(getOfficialProcessSequence(process)))
      .map(({ process }) => process.id),
  ));
  const allVisibleGuideProcessesSelected =
    selectablePageProcessIds.length > 0 &&
    selectablePageProcessIds.every(id => selectedGuideProcessIds.includes(id));
  const toggleGuideProcessSelection = (processId: string, checked: boolean) => {
    if (!canRequestUnitCompletion) return;
    if (!checked) {
      setSelectedGuideProcessIds(current => current.filter(id => id !== processId));
      return;
    }
    if (selectedGuideProcessIds.includes(processId)) return;
    if (selectedGuideProcessIds.length >= 25) {
      setGuideListFeedback("O fluxo oficial permite concluir até 25 processos por operação.");
      return;
    }
    setSelectedGuideProcessIds(current => Array.from(new Set([...current, processId])).slice(0, 25));
    setGuideListFeedback("");
  };
  const toggleGuidePageSelection = (checked: boolean) => {
    if (!canRequestUnitCompletion) return;
    if (!checked) {
      const pageIds = new Set(selectablePageProcessIds);
      setSelectedGuideProcessIds(current => current.filter(id => !pageIds.has(id)));
      return;
    }
    setSelectedGuideProcessIds(current =>
      Array.from(new Set([...current, ...selectablePageProcessIds])).slice(0, 25),
    );
    setGuideListFeedback(
      selectablePageProcessIds.length + selectedGuideProcessIds.length > 25
        ? "Selecionados até 25 processos distintos. Continue em outra operação para os demais."
        : "",
    );
  };
  const requestUnitCompletionFromGuideLedger = () => {
    if (!canRequestUnitCompletion || !selectedGuideProcessIds.length) return;
    const eligible = new Set(issuedGuideRows
      .filter(({ process }) => process.isOfficial !== false && Boolean(getOfficialProcessSequence(process)))
      .map(({ process }) => process.id));
    const processIds = selectedGuideProcessIds.filter(id => eligible.has(id)).slice(0, 25);
    if (!processIds.length) {
      setGuideListFeedback("Selecione processos oficiais para concluir o atendimento nesta unidade.");
      return;
    }
    // A consulta financeira NÃO grava arquivamento nem baixa.
    // O registro da unidade confirma identidade, município, vínculo e
    // sincronização no Neon e exige confirmação no diálogo oficial.
    navigate("/prefeitura/processos", {
      state: { sigaproProcessBatchRequest: { action: "concluir", processIds } },
    });
  };

  const feeTable: MunicipalFeeTable = {
    id: `fee-table-${scopeId ?? "platform"}`,
    tenantId: municipalityId ?? effectiveScopeId ?? session.tenantId ?? "platform",
    code: "financeiro-geral",
    label: "Tabela Financeira Municipal",
    description:
      "Consolida protocolo, ISSQN / Projeto, aprovação/Alvará e a Guia própria do Habite-se quando o processo chega ao Financeiro após a vistoria.",
    currency: "BRL",
    active: true,
  };

  const feeRules: MunicipalFeeRule[] = [
    {
      id: "rule-protocolo",
      tableId: feeTable.id,
      code: "TAXA_PROTOCOLO",
      label: "Taxa inicial de protocolo",
      kind: "fixed",
      amount: tenantSettings?.taxaProtocolo ?? 35.24,
      processType: "licenciamento",
    },
    ...((tenantSettings?.issRateProfiles && tenantSettings.issRateProfiles.length > 0
      ? tenantSettings.issRateProfiles
      : defaultIssRateProfiles
    ).map((profile) => ({
      id: `rule-iss-${profile.id}`,
      tableId: feeTable.id,
      code: `ISS_${profile.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`,
      label: `ISSQN ${profile.label}`,
      kind: "per_square_meter" as const,
      rate: profile.rate,
      processType: "licenciamento",
    }))),
    ...((tenantSettings?.approvalRateProfiles && tenantSettings.approvalRateProfiles.length > 0
      ? tenantSettings.approvalRateProfiles
      : defaultApprovalRateProfiles
    ).map((profile) => ({
      id: `rule-aprovacao-${profile.id}`,
      tableId: feeTable.id,
      code: `APR_${profile.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`,
      label: `Aprovação / Alvará • ${profile.label}`,
      kind: "per_square_meter" as const,
      rate: Number(
        (
          profile.rate *
          ((tenantSettings?.approvalAliquotPercent ?? 5) / 100)
        ).toFixed(4),
      ),
      processType: "licenciamento",
      occupancyPermit: false,
      constructionStandard: profile.standard,
    }))),
  ];

  const sampleProcess = processes[0];
  const sampleContext = {
    processType: sampleProcess?.type ?? "licenciamento",
    builtArea: sampleProcess?.property.area ?? 180,
    occupancyPermitArea: sampleProcess?.property.area ?? 180,
    constructionStandard: sampleProcess?.property.constructionStandard ?? "medio",
    professionalCategory: "engenheiro",
    baseValue: sampleProcess
      ? getProcessPaymentGuides(sampleProcess, tenantSettings).reduce((sum, item) => sum + item.amount, 0)
      : 0,
  };

  const bankProfile = {
    bankName:
      [tenantSettings?.bankCode, tenantSettings?.bankName]
        .filter(Boolean)
        .join(" · ") || "Banco arrecadador não configurado",
    settlementMode: collectionModeLabel(tenantSettings?.bankCollectionMode),
    agreementCode:
      tenantSettings?.bankAgreementCode ||
      (tenantSettings?.bankCollectionMode === "manual" ? "Não se aplica" : "Não configurado"),
    beneficiary:
      tenantSettings?.beneficiarioArrecadacao ||
      tenantSettings?.secretariaResponsavel ||
      "Prefeitura contratante",
    account:
      tenantSettings?.bankAgency || tenantSettings?.bankAccount
        ? `Ag. ${tenantSettings?.bankAgency || "—"}${tenantSettings?.bankAgencyDigit ? `-${tenantSettings.bankAgencyDigit}` : ""} · Conta ${tenantSettings?.bankAccount || "—"}${tenantSettings?.bankAccountDigit ? `-${tenantSettings.bankAccountDigit}` : ""}`
        : "Agência e conta não informadas",
  };

  const navItems = [
    { value: "visao-geral", label: "Resumo", helper: "Situação financeira e prioridades" },
    { value: "guias", label: "Guias emitidas", helper: "Emissão e consulta" },
    { value: "pagamentos", label: "Pagamentos", helper: "Baixa e confirmação" },
    { value: "conciliacao", label: "Conciliação", helper: "Retorno, divergências e controle" },
    { value: "tabelas", label: "Tabelas e regras", helper: "Parâmetros e cálculo" },
    { value: "workflow", label: "Workflow financeiro", helper: "Etapas e dependências" },
    { value: "historico", label: "Histórico", helper: "Eventos e rastreabilidade" },
  ] as const;

  return (
    <PortalFrame eyebrow="FINANCEIRO MUNICIPAL" title="Controle financeiro, guias e arrecadação">
      <PageShell className={section === "visao-geral" ? "sig-module-summary-active sig-finance-workspace" : "sig-finance-workspace"}>
        <PageHeader
          eyebrow="Operação financeira"
          title="Guias, pagamentos e conciliação"
          description="Organize a arrecadação municipal com visão executiva, protocolos em aberto e contabilidade individual por processo."
          icon={Wallet}
          actions={
            <Button
              asChild
              className="sig-force-dark-action rounded-full bg-[#075985] font-bold !text-white shadow-[0_10px_24px_rgba(7,89,133,0.20)] hover:bg-[#064c70] [&_*]:!text-white"
            >
              <Link to="/prefeitura/financeiro/protocolos">
                Controle por processo
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
          }
        />

        <InternalTabs
          className="sig-finance-section-nav"
          items={navItems as unknown as Array<{ value: string; label: string; helper?: string }>}
          value={section}
          onChange={(value) => setSection(value as FinanceSection)}
        />

        {section === "visao-geral" ? (
          <>
            <PageStatsRow>
              <StatCard
                label="Protocolos em aberto"
                value={String(openProcessCount)}
                description="Todos os processos ativos sob controle financeiro"
                icon={FolderOpen}
                tone="blue"
              />
              <StatCard
                label="Total lançado"
                value={institutionalAmount(controlIssuedValue)}
                description="Taxa de protocolo, ISSQN, aprovação/Alvará e Habite-se"
                icon={ReceiptText}
                tone="default"
                valueClassName="text-xl md:text-2xl"
              />
              <StatCard
                label="Em aberto"
                value={institutionalAmount(controlPendingValue)}
                description="Valores aguardando compensação"
                icon={FileSpreadsheet}
                tone="amber"
                valueClassName="text-xl md:text-2xl"
              />
              <StatCard
                label="Liquidado pelo banco"
                value={institutionalAmount(controlFinancialSummary.bankVerifiedAmount)}
                description="Baixas com evidência externa; simulações e lançamentos manuais excluídos"
                icon={Landmark}
                tone="emerald"
                valueClassName="text-xl md:text-2xl"
              />
            </PageStatsRow>
            {controlFinancialSummary.unverifiedCompensatedCount>0?(
              <p data-finance-unverified-settlement="true"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100">
                {controlFinancialSummary.unverifiedCompensatedCount} guia(s), no total de {institutionalAmount(controlSettledValue-controlFinancialSummary.bankVerifiedAmount)},
                estão compensadas no cadastro, mas sem comprovação de baixa bancária.
                Esses valores não integram a arrecadação verificada.
              </p>
            ):null}
            {simulatedGuideCount>0?(
              <p data-finance-synthetic-guides="true"
                className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-950 dark:border-sky-700 dark:bg-[#17344e] dark:text-sky-100">
                {simulatedGuideCount} guia(s) de simulação QA permanecem no histórico,
                mas não entram nos totais de compensação e arrecadação.
              </p>
            ):null}

            <PageMainGrid>
              <PageMainContent>
                <TableCard
                  title="Prioridades financeiras"
                  description="Pendências que exigem atuação. Emissão, baixa e conciliação completas permanecem nas abas operacionais."
                  icon={ReceiptText}
                  actions={
                    <Button type="button" variant="outline" className="rounded-full" onClick={() => setSection("pagamentos")}>
                      Ver pagamentos
                    </Button>
                  }
                >
                  <div className="space-y-3">
                    {criticalPending.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-600">
                        Nenhuma guia pendente no momento.
                      </div>
                    ) : (
                      criticalPending.slice(0, 4).map(({ process, guide }) => (
                        <div key={`${process.id}-${guide.code}`} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="sig-fit-title text-sm font-semibold text-slate-950">{formatOfficialProcessNumber(process.protocol)}</p>
                              <Badge variant="outline" className="rounded-full border-amber-200 bg-amber-50 text-amber-700">
                                Pendente
                              </Badge>
                            </div>
                            <p className="mt-1 text-sm text-slate-600">
                              {getPaymentGuideDisplayReference(process,guide)} • {guide.label} • {(guide.amountRestricted ? "Valor restrito" : formatCurrency(guide.amount))}
                            </p>
                          </div>
                          <Button asChild variant="outline" className="shrink-0 rounded-full">
                            <Link to={`${buildProcessPath(process, "financeiro")}&guia=${encodeURIComponent(guide.code)}#guia-selecionada`}>Abrir processo</Link>
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                </TableCard>
              </PageMainContent>

              <PageSideContent>
                <SectionCard title="Atenção imediata" description="Somente alertas que pedem decisão.">
                  <div className="space-y-3">
                    <AlertCard
                      title="Divergências"
                      description={inconsistencyCount > 0 ? `${inconsistencyCount} ocorrência(s) precisam de conferência.` : "Nenhuma divergência relevante."}
                      tone={inconsistencyCount > 0 ? "danger" : "success"}
                    />
                    <AlertCard
                      title="Baixas pendentes"
                      description={pendingGuides.length > 0 ? `${pendingGuides.length} guia(s) aguardam compensação.` : "Nenhuma baixa pendente."}
                      tone={pendingGuides.length > 0 ? "warning" : "success"}
                    />
                  </div>
                </SectionCard>

                <SectionCard title="Ações rápidas" description="Acesso direto às rotinas financeiras.">
                  <div className="grid gap-2">
                    <Button type="button" className="sig-force-dark-action h-11 justify-start rounded-2xl bg-slate-950 !text-white hover:bg-slate-900" onClick={() => setSection("pagamentos")}>
                      <Banknote className="mr-2 h-4 w-4" />
                      Pagamentos e baixas
                    </Button>
                    <Button type="button" variant="outline" className="h-11 justify-start rounded-2xl" onClick={() => setSection("guias")}>
                      <ReceiptText className="mr-2 h-4 w-4" />
                      Guias emitidas
                    </Button>
                    <Button type="button" variant="outline" className="h-11 justify-start rounded-2xl" onClick={() => setSection("conciliacao")}>
                      <Scale className="mr-2 h-4 w-4" />
                      Conciliação
                    </Button>
                  </div>
                </SectionCard>
              </PageSideContent>
            </PageMainGrid>
          </>
        ) : null}

        {section === "guias" ? (
          <TableCard title="Guias emitidas" description="Todas as guias vinculadas aos processos municipais, organizadas da emissão mais recente para a mais antiga. A responsabilidade de baixa continua respeitando o setor de origem." icon={ReceiptText}>
            <div className="space-y-3">
              {tenantSettings?.finalApprovalFeeEnabled !== false && !finalFeeConfigured ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  A guia da obra depende da tabela municipal do workflow financeiro. Configure as regras oficiais para que a Análise Urbanística consiga gerar a cobrança automaticamente.
                </div>
              ) : null}

              {constructionGuideStatus ? (
                <div className={`rounded-2xl border px-4 py-3 text-sm ${
                  constructionGuideStatus.startsWith("Guia de ISSQN")
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:text-emerald-300"
                    : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-300"
                }`}>
                  {constructionGuideStatus}
                </div>
              ) : null}

              {pendingHabiteSeGuideProcesses.length > 0 ? (
                <div
                  data-finance-habite-se-pending-queue="true"
                  className="rounded-2xl border border-cyan-200 bg-cyan-50/70 p-4 dark:border-cyan-500/30 dark:bg-cyan-950/20"
                >
                  <div className="mb-4">
                    <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                      Habite-se aguardando emissão pelo Financeiro
                    </p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      Vistorias concluídas e encaminhadas formalmente para geração da Guia de Habite-se antes da decisão / emissão.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {pendingHabiteSeGuideProcesses.map((process) => {
                      const request = getPendingHabiteSeGuideRequest(process.id);
                      return (
                        <div
                          key={`${process.id}:habite-se-guide-request`}
                          data-process-premium-card="true"
                          data-surface="adaptive-card"
                          className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-950/40"
                        >
                          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                                  {formatOfficialProcessNumber(process.protocol)}
                                </p>
                                <Badge variant="outline" className="rounded-full border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-500/40 dark:bg-cyan-950/40 dark:text-cyan-300">
                                  Habite-se
                                </Badge>
                              </div>
                              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                                {process.ownerName} • {process.technicalLead}
                              </p>
                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                Vistoria concluída • área declarada {Number(process.property.area || 0).toFixed(2)} m²
                              </p>
                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                Encaminhado por {request ? resolveProcessDispatchAuthor(request, sessionUsers) || "identificação não registrada" : "despacho não localizado"}
                                {request?.createdAt ? ` • ${request.createdAt}` : ""}
                              </p>
                            </div>

                            <Button
                              asChild
                              data-finance-habite-se-action="true"
                              className="sig-force-dark-action shrink-0 rounded-full border border-cyan-600 bg-cyan-800 px-5 font-bold !text-white shadow-[0_8px_20px_rgba(8,145,178,0.18)] hover:bg-cyan-700 [&_*]:!text-white"
                            >
                              <Link
                                to={buildProcessPath(process, "financeiro")}
                                className="!text-white"
                              >
                                Abrir e emitir Guia de Habite-se
                              </Link>
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {financeCanIssueConstructionGuide && pendingConstructionGuideProcesses.length > 0 ? (
                <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4 dark:border-sky-500/30 dark:bg-sky-950/20">
                  <div className="mb-4">
                    <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                      ISSQN / Projeto aguardando emissão pelo Financeiro
                    </p>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      Processos com análise técnica concluída e dados do ISSQN / Projeto encaminhados formalmente ao Financeiro.
                    </p>
                  </div>

                  <div className="space-y-3">
                    {pendingConstructionGuideProcesses.map((process) => {
                      const request = getPendingConstructionGuideRequest(process.id);
                      return (
                        <div
                          key={`${process.id}:construction-guide-request`}
                          data-process-premium-card="true"
                          data-surface="adaptive-card"
                          className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-950/40"
                        >
                          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                                  {formatOfficialProcessNumber(process.protocol)}
                                </p>
                                <Badge variant="outline" className="rounded-full border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-950/40 dark:text-sky-300">
                                  ISSQN / Projeto
                                </Badge>
                              </div>
                              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                                {process.ownerName} • {process.technicalLead}
                              </p>
                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                {process.property.area.toFixed(2)} m² • {process.property.usage || "Uso não informado"} • {process.property.workType || "Natureza da obra não informada"}
                              </p>
                              <p className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                                Responsável pela análise: {process.analysis?.assignedTo || request?.requestedBy || "Não atribuído"}
                              </p>
                              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                Encaminhado por {request ? resolveProcessDispatchAuthor(request, sessionUsers) || "identificação não registrada" : "despacho não localizado"}
                                {request?.createdAt ? ` • ${request.createdAt}` : ""}
                              </p>
                            </div>

                            <div className="flex shrink-0 flex-wrap gap-2">
                              <Button asChild variant="outline" className="rounded-full">
                                <Link to={buildProcessPath(process)}>Conferir processo</Link>
                              </Button>
                              <Button
                                type="button"
                                className="rounded-full bg-sky-700 px-5 text-white hover:bg-sky-800"
                                disabled={constructionGuideBusyId === process.id}
                                onClick={() => void handleIssueConstructionGuide(process.id)}
                              >
                                {constructionGuideBusyId === process.id ? "Emitindo..." : "Emitir ISSQN / Projeto"}
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {issuedGuideRows.length === 0 ? (
                <div className="sig-dark-panel rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm leading-6 text-slate-600 dark:border-slate-700 dark:bg-slate-950/35 dark:text-slate-300">
                  Nenhuma guia emitida encontrada.
                </div>
              ) : (


                <section data-finance-guide-list="premium-v4" data-finance-register="process-style" className="sig-finance-ledger">
                  <div className="sig-finance-ledger__header">
                    <div className="sig-finance-ledger__heading-group">
                      <span className="sig-finance-ledger__header-icon" aria-hidden="true">
                        <ReceiptText className="h-4 w-4" />
                      </span>
                      <div className="sig-finance-ledger__heading-copy">
                        <span className="sig-finance-ledger__eyebrow">REGISTRO MUNICIPAL • CONSULTA FINANCEIRA</span>
                        <h3 className="sig-finance-ledger__title">Ordem oficial dos processos</h3>
                        <p className="sig-finance-ledger__subtitle">Uma sequência por processo. DAM, ISSQN e Habite-se vinculados à mesma pasta.</p>
                      </div>
                    </div>
                    <div className="sig-finance-ledger__counter">
                      <strong>{issuedProcessCount.toLocaleString("pt-BR")}</strong>
                      <span>{issuedProcessCount === 1 ? "processo" : "processos"}</span>
                      <small>{issuedGuideRows.length.toLocaleString("pt-BR")} guias</small>
                    </div>
                  </div>

                  <div className="sig-finance-ledger__toolbar">
                    <label className="sig-finance-ledger__search">
                      <Search className="h-4 w-4" aria-hidden="true" />
                      <span className="sr-only">Buscar guia, processo ou requerente</span>
                      <Input
                        aria-label="Buscar guia ou processo"
                        type="search"
                        value={guideSearch}
                        onChange={event => { setGuideSearch(event.target.value); setGuidePage(1); setSelectedGuideProcessIds([]); }}
                        placeholder="Pesquisar nº, guia ou requerente..."
                      />
                    </label>
                    <div className="sig-finance-ledger__filters" role="group" aria-label="Filtrar guias municipais">
                      {guideFilterOptions.map(option => (
                        <button
                          key={option.value} type="button"
                          className="sig-finance-ledger__filter"
                          data-active={guideFilter === option.value ? "true" : "false"}
                          aria-pressed={guideFilter === option.value}
                          onClick={() => {
                            setGuideFilter(option.value);
                            setGuidePage(1);
                            setSelectedGuideProcessIds([]);
                            setGuideListFeedback("");
                          }}
                        >
                          {option.label}<span>{option.count.toLocaleString("pt-BR")}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sig-finance-ledger__actions">
                    <label className="sig-finance-ledger__select-all">
                      <input type="checkbox" aria-label="Selecionar processos desta página"
                        checked={allVisibleGuideProcessesSelected}
                        disabled={!canRequestUnitCompletion || selectablePageProcessIds.length === 0}
                        onChange={event => toggleGuidePageSelection(event.target.checked)}
                      />
                      <span>{selectedGuideProcessIds.length} processo(s) selecionado(s)</span>
                    </label>
                    <div className="sig-finance-ledger__action-buttons">
                      <Button
                        type="button" variant="outline" size="sm"
                        className="sig-finance-ledger__unit-action"
                        disabled={!canRequestUnitCompletion || selectedGuideProcessIds.length === 0}
                        onClick={requestUnitCompletionFromGuideLedger}
                        title="Abre confirmação no Controle de Processos, com validação de vínculo e permissão no Neon"
                      >
                        <CheckCircle2 className="h-4 w-4" /> Concluir nesta unidade
                      </Button>
                      <Button asChild type="button" variant="outline" size="sm" className="sig-finance-ledger__archive-action">
                        <Link to="/prefeitura/processos">
                          <Archive className="h-4 w-4" /> Arquivo da unidade
                        </Link>
                      </Button>
                    </div>
                  </div>
                  {guideListFeedback ? (
                    <p role="status" className="sig-finance-ledger__feedback">{guideListFeedback}</p>
                  ) : null}
                  <p className="sig-finance-ledger__notice">
                    Cada processo oficial ocupa uma única posição na sequência. Guias adicionais aparecem vinculadas abaixo,
                    sem receber nova numeração. Pré-protocolos ainda não pagos aparecem como PRE e não ocupam posição oficial.
                    Concluir na unidade não altera guias nem o status oficial.
                  </p>

                  {conflictingOfficialSequences.length > 0 ? (
                    <p role="alert" data-finance-sequence-conflict="true" className="sig-finance-ledger__sequence-warning">
                      Atenção: {conflictingOfficialSequences.length} numeração(ões) oficial(is) vinculada(s) a processos distintos.
                      Confirme o cadastro antes de certificar a sequência; nenhuma numeração foi alterada.
                    </p>
                  ) : null}
                  <div role="table" aria-label="Ordem oficial das guias financeiras" className="sig-finance-ledger__table">
                    <div role="rowgroup" className="sig-finance-ledger__table-head">
                      <div role="row" className="sig-finance-ledger__grid sig-finance-ledger__column-titles">
                        <span role="columnheader" className="sig-finance-ledger__selection-column">Sel.</span>
                        <span role="columnheader" className="sig-finance-ledger__guide-column">Guia / referência</span>
                        <span role="columnheader" className="sig-finance-ledger__process-column">Processo / interessado</span>
                        <span role="columnheader" className="sig-finance-ledger__dates-column">Emissão / vencimento</span>
                        <span role="columnheader" className="sig-finance-ledger__status-column">Situação</span>
                        <span role="columnheader" className="sig-finance-ledger__amount-column">Valor</span>
                        <span role="columnheader" className="sig-finance-ledger__open-column">Abrir</span>
                      </div>
                    </div>
                    <div className="sig-finance-ledger__rows">
                      {filteredIssuedGuideRows.length === 0 ? (
                        <div className="sig-finance-ledger__empty" role="status">
                          Nenhuma guia corresponde aos filtros escolhidos. Experimente buscar pelo número do processo.
                        </div>
                      ) : paginatedIssuedProcessGroups.map(({ process, guides }) => (
                        <div role="rowgroup" key={process.id}
                          data-finance-process-group="true"
                          aria-label={"Processo " + (getOfficialProcessSequence(process) ? formatOfficialProcessNumber(process.protocol) : formatPreProtocolReference(process.preProtocol || process.protocol,process.preProtocolDisplayNumber)) + " com " + guides.length + " guia(s) exibida(s)"}
                          className="sig-finance-ledger__process-group">
                          {guides.map((guide, guideIndex) => {
                        const isPrimaryProcessGuide = guideIndex === 0;
                        const isProtocolGuide = guide.kind === "protocolo";
                        const issuedDate = guide.issuedAt ? new Date(guide.issuedAt) : null;
                        const issuedLabel = issuedDate && Number.isFinite(issuedDate.getTime())
                          ? issuedDate.toLocaleDateString("pt-BR")
                          : "Não informada";
                        const sequence = getOfficialProcessSequence(process);
                        const sequenceLabel = sequence ? String(sequence.number).padStart(2, "0") : "PRE";
                        const displayGuideCode = getPaymentGuideDisplayReference(process, guide);
                        const keepsOriginalPreprotocolCode =
                          isProtocolGuide && Boolean(guide.officialProcessReference) &&
                          guide.officialProcessReference !== guide.code;
                        const processDisplayLabel = sequence
                          ? formatOfficialProcessNumber(process.protocol)
                          : "Pré-protocolo " + formatPreProtocolReference(process.preProtocol || process.protocol,process.preProtocolDisplayNumber);
                        const guideLink = buildProcessPath(process, "financeiro") +
                          "&guia=" + encodeURIComponent(guide.code) + "#guia-selecionada";
                        const canSelect = canRequestUnitCompletion && process.isOfficial !== false && Boolean(sequence);
                        const selected = selectedGuideProcessIds.includes(process.id);
                        const evidenceTone = isFinancialTestGuide(guide) ? "simulation"
                          : isReportedCompensatedGuide(guide) ? "reported" : "pending";
                        return (
                          <div
                            role="row"
                            key={process.id + ":" + guide.kind + ":" + guide.code}
                            data-finance-guide-row="true"
                            data-guide-group-position={isPrimaryProcessGuide ? "first" : "linked"}
                            data-selected={selected ? "true" : "false"}
                            className="sig-finance-ledger__grid sig-finance-ledger__row"
                          >
                            <div role="cell" className="sig-finance-ledger__selection-column">
                              {isPrimaryProcessGuide ? (
                                <input type="checkbox"
                                  aria-label={"Selecionar processo " + processDisplayLabel + " para concluir na unidade"}
                                  title={!canSelect ? "Pré-protocolo sem sequência ou perfil somente consulta" : "Selecionar processo"}
                                  disabled={!canSelect}
                                  checked={selected && canSelect}
                                  onChange={event => toggleGuideProcessSelection(process.id, event.target.checked)}
                                />
                              ) : (
                                <span className="sig-finance-ledger__linked-selection" aria-hidden="true" />
                              )}
                            </div>
                            <div role="cell" className="sig-finance-ledger__guide-column">
                              <div className="sig-finance-ledger__reference-line">
                                {isPrimaryProcessGuide ? (
                                  <span className="sig-finance-ledger__sequence" data-official-sequence={sequence ? "true" : "false"}
                                    title={sequence ? "Sequência oficial do processo " + processDisplayLabel : "Pré-protocolo sem sequência oficial"}>
                                    {sequenceLabel}
                                  </span>
                                ) : (
                                  <span className="sig-finance-ledger__linked-guide-marker" aria-label={"Guia vinculada ao mesmo processo " + processDisplayLabel} title="Guia adicional do mesmo processo">↳</span>
                                )}
                                <Link to={guideLink} className="sig-finance-ledger__reference" title={displayGuideCode}>
                                  {displayGuideCode}
                                </Link>
                              </div>
                              <span className="sig-finance-ledger__guide-type" title={guide.label}>
                                {guide.label}{guides.length > 1 ? " · Guia " + (guideIndex + 1) + " de " + guides.length : ""}
                              </span>
                              {keepsOriginalPreprotocolCode ? (
                                <span className="sig-finance-ledger__original-reference" title={guide.code}>
                                  Guia paga no pré-protocolo: {formatPreProtocolReference(process.preProtocol||process.protocol,process.preProtocolDisplayNumber)}
                                </span>
                              ) : null}
                              <div className="sig-finance-ledger__mobile-details">
                                <strong>{isPrimaryProcessGuide ? processDisplayLabel : "Guia vinculada · " + processDisplayLabel}</strong>
                                <span>{process.ownerName || "Requerente não informado"}</span>
                                <span>Emissão: {issuedLabel} • Venc.: {guide.dueDate || "Não informado"}</span>
                              </div>
                              <Badge variant="outline" data-finance-evidence={evidenceTone}
                                className="sig-finance-ledger__status sig-finance-ledger__mobile-status">
                                {guideFinancialEvidenceLabel(guide)}
                              </Badge>
                            </div>
                            <div role="cell" className="sig-finance-ledger__process-column">
                              <strong title={processDisplayLabel}>{isPrimaryProcessGuide ? processDisplayLabel : "Mesma pasta · " + processDisplayLabel}</strong>
                              <span title={process.ownerName}>{process.ownerName || "Requerente não informado"}</span>
                            </div>
                            <div role="cell" className="sig-finance-ledger__dates-column">
                              <strong>{issuedLabel}</strong>
                              <span>Venc. {guide.dueDate || "Não informado"}</span>
                            </div>
                            <div role="cell" className="sig-finance-ledger__status-column">
                              <Badge variant="outline" data-finance-evidence={evidenceTone} className="sig-finance-ledger__status">
                                {guideFinancialEvidenceLabel(guide)}
                              </Badge>
                              <span className="sig-finance-ledger__responsibility">
                                {isProtocolGuide ? "Baixa operacional: Protocolo" : "Controle: Financeiro"}
                              </span>
                            </div>
                            <div role="cell" className="sig-finance-ledger__amount-column">
                              <strong className="sig-finance-ledger__value">{(guide.amountRestricted ? "Valor restrito" : formatCurrency(guide.amount))}</strong>
                            </div>
                            <div role="cell" className="sig-finance-ledger__open-column">
                              <Link to={guideLink} className="sig-finance-ledger__open"
                                aria-label={"Abrir guia " + displayGuideCode + " do " + processDisplayLabel}
                                title="Conferir guia no processo">
                                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                              </Link>
                            </div>
                          </div>
                        );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>

                  <footer className="sig-finance-ledger__pagination">
                    <span>
                      {groupedIssuedProcessRows.length === 0 ? "Nenhum processo encontrado"
                        : "Processos " + ((currentGuidePage - 1) * guidePageSize + 1) + "–" +
                          Math.min(currentGuidePage * guidePageSize, groupedIssuedProcessRows.length) + " de " +
                          groupedIssuedProcessRows.length.toLocaleString("pt-BR") + " · " +
                          filteredIssuedGuideRows.length.toLocaleString("pt-BR") + " guia(s) nos filtros"}
                    </span>
                    <div className="sig-finance-ledger__page-controls">
                      <label>
                        Por página
                        <select aria-label="Processos por página" value={guidePageSize}
                          onChange={event => {
                            setGuidePageSize(Number(event.target.value) as 25 | 50 | 100);
                            setGuidePage(1);
                            setSelectedGuideProcessIds([]);
                          }}>
                          <option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
                        </select>
                      </label>
                      <Button type="button" variant="outline" size="sm"
                        aria-label="Página anterior"
                        disabled={currentGuidePage <= 1}
                        onClick={() => setGuidePage(Math.max(1, currentGuidePage - 1))}>
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <span aria-live="polite">{currentGuidePage} / {guidePageCount}</span>
                      <Button type="button" variant="outline" size="sm"
                        aria-label="Próxima página"
                        disabled={currentGuidePage >= guidePageCount}
                        onClick={() => setGuidePage(Math.min(guidePageCount, currentGuidePage + 1))}>
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </footer>
                </section>
              )}
            </div>
          </TableCard>
        ) : null}

        {section === "pagamentos" ? (
          <PageMainGrid>
            <PageMainContent>
              <TableCard
                title="Pagamentos"
                description="Situação de baixa, confirmação e acompanhamento das guias emitidas."
                icon={Banknote}
              >
                {session.role==="financeiro" && canConfirmManualPayment && effectiveScopeId && <CaixaPixStatementPanel municipalityId={effectiveScopeId} onConfirmed={refreshRemoteStore}/>}
                {manualPaymentStatus ? (
                  <div
                    className={`mb-4 rounded-2xl border px-4 py-3 text-sm font-medium ${
                      manualPaymentStatus.startsWith("Pagamento confirmado")
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/35 dark:text-emerald-200"
                        : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/35 dark:text-rose-200"
                    }`}
                  >
                    {manualPaymentStatus}
                  </div>
                ) : null}

                <div className="space-y-3">
                  {pendingGuides.length === 0 ? (
                    <div className="sig-dark-panel rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm leading-6 text-slate-600">
                      Nenhuma guia pendente de pagamento no momento.
                    </div>
                  ) : (
                    pendingGuides.map(({ process, guide }) => (
                      <div key={`${process.id}-${guide.code}`} className="sig-dark-panel rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-col gap-4 2xl:flex-row 2xl:items-start 2xl:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="sig-fit-title text-sm font-semibold leading-6 text-slate-950" title={process.protocol}>{formatOfficialProcessNumber(process.protocol)}</p>
                              <Badge variant="outline" className="rounded-full border-amber-200 bg-amber-50 text-amber-600 dark:text-amber-400">
                                {guide.label}
                              </Badge>
                              <MarkerSelector
                                processId={process.id}
                                tags={process.tags}
                                actor={session.name}
                                subjectLabel="processo"
                                triggerClassName="h-8"
                              />
                            </div>
                            <p className="sig-fit-copy mt-1 text-sm leading-6 text-slate-800" title={process.ownerName}>{process.ownerName}</p>
                            <p className="sig-fit-copy mt-1 text-sm leading-6 text-slate-500" title={guide.code}>{getPaymentGuideDisplayReference(process,guide)}</p>
                          </div>
                          <div className="w-full 2xl:w-auto 2xl:min-w-[620px]">
                            <div className="grid gap-2 text-sm text-slate-600 sm:grid-cols-2 2xl:grid-cols-4">
                              <div className="sig-dark-panel rounded-xl bg-slate-50 px-3 py-2">Valor: {(guide.amountRestricted ? "Valor restrito" : formatCurrency(guide.amount))}</div>
                              <div className="sig-dark-panel rounded-xl bg-slate-50 px-3 py-2">Vencimento: {guide.dueDate}</div>
                              <div className="sig-dark-panel rounded-xl bg-slate-50 px-3 py-2">Status: Pendente</div>
                              <div className="sig-dark-panel rounded-xl bg-slate-50 px-3 py-2">
                                <Link to={buildProcessPath(process)} className="font-medium text-slate-700">
                                  Conferir
                                </Link>
                              </div>
                            </div>

                            {canConfirmManualPayment ? (
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button
                                    type="button"
                                    data-shared-action="success" className="mt-3 h-auto min-h-11 w-full rounded-xl py-2 font-semibold whitespace-normal"
                                    disabled={manualPaymentBusyKey === process.id + ":" + guide.kind}
                                  >
                                    <CheckCircle2 className="mr-2 h-4 w-4" />
                                    {manualPaymentBusyKey === process.id + ":" + guide.kind
                                      ? "Confirmando pagamento..."
                                      : "Confirmar pagamento manualmente"}
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent className="rounded-[24px] border-slate-200">
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>Confirmar pagamento?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                      Esta ação marcará a guia {getPaymentGuideDisplayReference(process,guide)} como compensada no processo{" "}
                                      {formatOfficialProcessNumber(process.protocol)}. Use somente para teste
                                      ou quando o Financeiro tiver conferido o recolhimento.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel className="rounded-full">
                                      Cancelar
                                    </AlertDialogCancel>
                                    <AlertDialogAction
                                      className="rounded-full bg-emerald-600 px-5 text-white hover:bg-emerald-700"
                                      onClick={() =>
                                        void handleManualPaymentConfirmation(process.id, guide.kind)
                                      }
                                    >
                                      Confirmar pagamento
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </TableCard>
            </PageMainContent>

            <PageSideContent>
              <SectionCard title="Resumo de baixa" description="Leitura curta da confirmação de pagamentos.">
                <div className="space-y-3">
                  <AlertCard
                    title="Pendentes"
                    description={`${pendingGuides.length} guia(s) aguardam confirmação.`}
                    tone={pendingGuides.length > 0 ? "warning" : "success"}
                  />
                  <AlertCard
                    title="Compensadas no sistema"
                    description={`${settledGuides.length} guia(s) não simuladas compensadas; verificar recibos.`}
                    tone={settledGuides.length > 0 ? "success" : "default"}
                  />
                  <AlertCard
                    title="Liquidação bancária comprovada"
                    description={institutionalAmount(controlFinancialSummary.bankVerifiedAmount)}
                    tone={controlFinancialSummary.bankVerifiedCount>0?"success":"default"}
                  />
                  <AlertCard
                    title="Compensação sem comprovante bancário"
                    description={institutionalAmount(settledValue-settledBankVerifiedValue)}
                    tone={settledGuides.length>controlFinancialSummary.bankVerifiedCount?"warning":"default"}
                  />
                </div>
              </SectionCard>
            </PageSideContent>
          </PageMainGrid>
        ) : null}

        {section === "conciliacao" ? (
          <PageMainGrid>
            <PageMainContent>
              <TableCard title="Conciliação bancária" description="Retorno bancário, divergências e tarefas manuais de confirmação do setor." icon={Scale}>
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="sig-dark-panel rounded-2xl border border-slate-200 bg-white p-5">
                    <p className="sig-label">Perfil bancário</p>
                    <p className="mt-2 text-base font-semibold text-slate-950">{bankProfile.bankName}</p>
                    <div className="mt-3 space-y-2 text-sm text-slate-600">
                      <p>Modo: {bankProfile.settlementMode}</p>
                      <p>Convênio: {bankProfile.agreementCode}</p>
                      <p>Beneficiário: {bankProfile.beneficiary}</p>
                      <p>{bankProfile.account}</p>
                    </div>
                  </div>
                  <div className="sig-dark-panel rounded-2xl border border-slate-200 bg-white p-5">
                    <p className="sig-label">Controle da conciliação</p>
                    <div className="mt-3 grid gap-2 text-sm text-slate-600">
                      <div className="sig-dark-panel rounded-xl bg-slate-50 p-3">Baixas pendentes: {pendingGuides.length}</div>
                      <div className="sig-dark-panel rounded-xl bg-slate-50 p-3">Pagamentos sem vínculo claro: {unmatchedPayments.length}</div>
                      <div className="sig-dark-panel rounded-xl bg-slate-50 p-3">Confirmações manuais: {manualConfirmationTasks.length}</div>
                      <div className="sig-dark-panel rounded-xl bg-slate-50 p-3">Divergências: {inconsistencyCount}</div>
                    </div>
                  </div>
                </div>

                <div className="mt-6 space-y-3">
                  {criticalPending.length === 0 ? (
                    <div className="sig-dark-panel rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
                      Nenhuma tarefa de conciliação pendente no momento.
                    </div>
                  ) : (
                    criticalPending.map(({ process, guide }) => (
                      <div key={`${process.id}-${guide.code}`} className="sig-dark-panel rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-950">{formatOfficialProcessNumber(process.protocol)}</p>
                            <p className="mt-1 text-sm text-slate-800">{guide.label}</p>
                            <p className="mt-1 sig-fit-copy text-sm text-slate-500" title={guide.code}>{getPaymentGuideDisplayReference(process,guide)}</p>
                          </div>
                          <div className="grid gap-2 text-sm text-slate-600 md:grid-cols-3">
                            <div className="sig-dark-panel rounded-xl bg-slate-50 px-3 py-2">Valor: {(guide.amountRestricted ? "Valor restrito" : formatCurrency(guide.amount))}</div>
                            <div className="sig-dark-panel rounded-xl bg-slate-50 px-3 py-2">Vencimento: {guide.dueDate}</div>
                            <div className="sig-dark-panel rounded-xl bg-slate-50 px-3 py-2">Situação: Pendente</div>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </TableCard>
            </PageMainContent>

            <PageSideContent>
              <SectionCard title="Alertas da conciliação" description="Pontos que exigem acompanhamento próximo do setor.">
                <div className="space-y-3">
                  <AlertCard
                    title="Baixas em aberto"
                    description={`${pendingGuides.length} guia(s) ainda não compensada(s).`}
                    tone={pendingGuides.length > 0 ? "warning" : "success"}
                  />
                  <AlertCard
                    title="Divergências"
                    description={`${inconsistencyCount} ocorrência(s) com potencial divergência.`}
                    tone={inconsistencyCount > 0 ? "danger" : "success"}
                  />
                  <AlertCard
                    title="Tarefa manual"
                    description={`${manualConfirmationTasks.length} item(ns) dependem de conferência manual do setor.`}
                    tone={manualConfirmationTasks.length > 0 ? "warning" : "success"}
                  />
                </div>
              </SectionCard>
            </PageSideContent>
          </PageMainGrid>
        ) : null}

        {section === "tabelas" ? (
          <FeeTableManager
            table={feeTable}
            rules={feeRules}
            sampleContext={sampleContext}
            sampleUsage={sampleProcess?.property.usage ?? "Residencial"}
            sampleStandard={sampleProcess?.property.constructionStandard ?? "medio"}
            title="Tabelas e regras financeiras"
            subtitle="Taxas de protocolo, ISSQN e aprovação/Alvará; a Guia de Habite-se entra no Financeiro pelo workflow próprio após a vistoria."
            values={{
              taxaProtocolo: tenantSettings?.taxaProtocolo ?? 35.24,
              taxaIssPorMetroQuadrado: tenantSettings?.taxaIssPorMetroQuadrado ?? 0,
              issRateProfiles: tenantSettings?.issRateProfiles ?? defaultIssRateProfiles,
              taxaAprovacaoFinal: tenantSettings?.taxaAprovacaoFinal ?? 0,
              approvalAliquotPercent: tenantSettings?.approvalAliquotPercent ?? 5,
              approvalRateProfiles: tenantSettings?.approvalRateProfiles ?? defaultApprovalRateProfiles,
            }}
          />
        ) : null}

        {section === "workflow" ? (
          <SectionCard
            title="Workflow financeiro da Prefeitura"
            description="Defina quais etapas financeiras realmente fazem parte do processo municipal. Essas escolhas controlam o fluxo operacional."
            icon={Landmark}
          >
            <div className="space-y-4">
              {workflowStatus ? (
                <div className={`rounded-2xl border px-4 py-3 text-sm ${
                  workflowStatus.startsWith("Workflow financeiro salvo")
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}>
                  {workflowStatus}
                </div>
              ) : null}

              <div className="grid gap-4 lg:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <p className="text-sm font-semibold text-slate-950">1. Guia de protocolo</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    Etapa inicial obrigatória para abertura do processo.
                  </p>
                  <Badge className="mt-4 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-50">
                    Sempre ativa
                  </Badge>
                </div>

                <label className="flex cursor-pointer gap-4 rounded-2xl border border-slate-200 bg-white p-5">
                  <Checkbox
                    disabled={!canConfigureWorkflow}
                    checked={tenantSettings?.issStageEnabled !== false}
                    onCheckedChange={(checked) =>
                      void handleWorkflowSetting("issStageEnabled", Boolean(checked))
                    }
                  />
                  <div>
                    <p className="text-sm font-semibold text-slate-950">2. ISSQN / Projeto</p>
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      Após a aprovação técnica, a guia é calculada pela metragem e pelo uso da edificação. A emissão pode ficar com a Análise Urbanística, com o Financeiro ou com ambos, conforme decisão da Prefeitura.
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer gap-4 rounded-2xl border border-slate-200 bg-white p-5">
                  <Checkbox
                    disabled={!canConfigureWorkflow}
                    checked={tenantSettings?.finalApprovalFeeEnabled !== false}
                    onCheckedChange={(checked) =>
                      void handleWorkflowSetting("finalApprovalFeeEnabled", Boolean(checked))
                    }
                  />
                  <div>
                    <p className="text-sm font-semibold text-slate-950">3. Guia de aprovação / Alvará</p>
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      Quando ativa, a aprovação técnica gera a guia do Alvará e o processo passa pelo Financeiro antes da emissão do documento. Habite-se não participa deste fluxo.
                    </p>
                  </div>
                </label>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-950/35">
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-center">
                  <div>
                    <p className="text-sm font-semibold text-slate-950 dark:text-slate-100">
                      Quem pode emitir a Guia de ISSQN / Projeto
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                      Cada Prefeitura pode definir sua própria responsabilidade operacional sem alterar a tabela de valores nem a rastreabilidade do processo.
                    </p>
                    <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
                      {constructionGuideIssuerMode === "financeiro"
                        ? "A Análise Urbanística confere metragem, uso e natureza da obra; depois encaminha ao Financeiro, que emite a Guia de ISSQN / Projeto."
                        : constructionGuideIssuerMode === "ambos"
                          ? "A Análise Urbanística pode emitir a Guia de ISSQN / Projeto diretamente ou encaminhar ao Financeiro. A primeira emissão registrada impede duplicidade."
                          : "A Análise Urbanística emite a Guia de ISSQN / Projeto após concluir a análise. O Financeiro recebe automaticamente para controle, pagamento e baixa."}
                    </p>
                  </div>

                  {canConfigureWorkflow ? (
                    <Select
                      value={constructionGuideIssuerMode}
                      onValueChange={(value) =>
                        void handleConstructionGuideIssuerMode(
                          value as "analise" | "financeiro" | "ambos",
                        )
                      }
                    >
                      <SelectTrigger className="h-11 bg-white dark:bg-slate-950">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="analise">Análise Urbanística</SelectItem>
                        <SelectItem value="financeiro">Setor Financeiro</SelectItem>
                        <SelectItem value="ambos">Análise ou Financeiro</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                      {constructionGuideIssuerMode === "financeiro"
                        ? "Setor Financeiro"
                        : constructionGuideIssuerMode === "ambos"
                          ? "Análise ou Financeiro"
                          : "Análise Urbanística"}
                      <p className="mt-1 text-xs font-normal text-slate-500">
                        Definido pelo administrador da Prefeitura.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-sm text-sky-900">
                O fluxo operacional usa estas configurações como regra. Desativar uma etapa ou alterar o responsável pela emissão não modifica guias históricas já geradas.
              </div>
            </div>
          </SectionCard>
        ) : null}

        {section === "historico" ? (
          <TableCard title="Histórico financeiro" description="Últimos registros de emissão, conferência, retorno bancário e arrecadação." icon={FileSpreadsheet}>
            <div className="space-y-3">
              {recentFinancialEvents.length === 0 ? (
                <div className="sig-dark-panel rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
                  Nenhum evento financeiro recente encontrado.
                </div>
              ) : (
                recentFinancialEvents.map((event) => (
                  <div key={event.id} className="sig-dark-panel rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-sm font-semibold text-slate-950">{formatOfficialProcessNumber(event.protocol)}</p>
                    <p className="mt-1 text-sm text-slate-800">{event.title}</p>
                    <p className="mt-1 text-sm text-slate-500">{event.detail}</p>
                    <p className="mt-2 text-xs text-slate-500">{event.actor} • {event.at}</p>
                  </div>
                ))
              )}
            </div>
          </TableCard>
        ) : null}
      </PageShell>
    </PortalFrame>
  );
}
