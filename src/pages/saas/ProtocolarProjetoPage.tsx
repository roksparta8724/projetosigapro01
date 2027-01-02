import {beginActionFeedback,validationFeedback} from "@/lib/actionFeedback";
import {readViabilityProtocolHandoff} from "@/lib/urbanViability";
import {formatPreProtocolReference} from "@/lib/paymentReferenceDisplay";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {formatCep} from "@/lib/cep";
import {useBillingCepLookup} from "@/hooks/useBillingCepLookup";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CircleDashed,
  FilePlus2,
  FileStack,
  Building2,
  MapPinned,
  BadgeCheck,
  ClipboardList,
  Settings2,
  Landmark,
  Link2,
  Loader2,
  LogOut,
  Sparkles,
  ShieldCheck,
  UploadCloud,
  UserSquare2,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FileDropZone, type UploadedFileItem } from "@/components/platform/FileDropZone";
import {additionalTechnicalLabels,technicalAttachmentLabels} from "@/lib/technicalAttachmentCatalog";
import "@/styles/sigapro-protocol-intro.css";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { SectionCard } from "@/components/platform/SectionCard";
import { InternalTabs } from "@/components/platform/InternalTabs";
import { PageShell, PageStatsRow } from "@/components/platform/PageShell";
import { StatCard } from "@/components/platform/StatCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { usePlatformData } from "@/hooks/usePlatformData";
import { useMunicipality } from "@/hooks/useMunicipality";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import { usePlanEntitlements } from "@/hooks/usePlanEntitlements";
import {
  createRemoteExternalProcessV2,
  getRemoteExternalPreprotocolDraft,
  registerRemoteExternalAccount,
} from "@/integrations/backend/platform";
import { deleteFileFromStorage, uploadFileToStorage } from "@/integrations/r2/storage";
import { verifyRecoverableProcessFile } from "@/integrations/r2/client";
import { hasBackendEnv } from "@/integrations/backend/databaseClient";
import { getOfficialConstructionPermit } from "@/integrations/permits/constructionPermitClient";
import {
  formatOfficialProcessNumber,
  getChecklistTemplate,
  isOccupancyPermitProcessType,
  matchesOperationalScope,
  workTypeCatalog,
} from "@/lib/platform";
import { externalTabs, getExternalTabByPath } from "@/lib/externalTabs";
import "@/styles/sigapro-service-navigation.css";
import { ProtocolTechnicalResponsibility } from "@/components/platform/ProtocolTechnicalResponsibility";
import { isolateCounterProfessionalDraft, shouldAutofillTechnicalLead } from "@/lib/counterProtocolProfessional";
import { isGuideSettled } from "@/lib/guideOriginal";
import { compatibleTechnicalDocumentLabel, inferProfessionalCouncil, professionalActivityOptions, professionalCouncilOptions, technicalResponsibilityLabel } from "@/lib/professionalResponsibility";
import { getMunicipalService, getMunicipalServicesForCategory,
  municipalServiceCategories, type MunicipalServiceCategoryId } from "@/lib/municipalServiceCatalog";
import { protocolDocumentId, protocolFieldId, validateProtocolIntake } from "@/lib/protocolIntakeValidation";
import {
  createDraftNumber,
  defaultProtocolDraftForm,
  clearProtocolDraft,
  inferProtocolDraftEntryMode,
  readProtocolDraft,
  restoreUploadedFiles,
  saveProtocolDraft,
  toStoredUploadedFiles,
  type ProtocolDraftEntryMode,
  type ProtocolDraftForm,
} from "@/lib/protocolDraft";

interface UploadDocumentItem {
  label: string;
  description: string;
  category: "pessoais" | "imovel" | "tecnicos" | "complementares";
  required: boolean;
}

function normalizeLabel(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function getFilesForDocumentLabel(
  fileMap: Record<string, UploadedFileItem[]>,
  label: string,
) {
  const normalized = normalizeLabel(label);
  return (
    Object.entries(fileMap).find(
      ([key]) => normalizeLabel(key) === normalized,
    )?.[1] ?? []
  );
}

function replaceFilesForDocumentLabel(
  fileMap: Record<string, UploadedFileItem[]>,
  label: string,
  items: UploadedFileItem[],
) {
  const normalized = normalizeLabel(label);
  const next = Object.fromEntries(
    Object.entries(fileMap).filter(
      ([key]) => normalizeLabel(key) !== normalized,
    ),
  ) as Record<string, UploadedFileItem[]>;

  if (items.length > 0) next[label] = items;
  return next;
}

function describeDocument(label: string): Omit<UploadDocumentItem, "label" | "required"> {
  const normalized = normalizeLabel(label);

  if (normalized.includes("proprietario") || normalized.includes("responsavel tecnico")) {
    return {
      category: "pessoais",
      description: "Documento de identificação das partes envolvidas no protocolo.",
    };
  }

  if (normalized.includes("iptu") || normalized.includes("matricula") || normalized.includes("imovel")) {
    return {
      category: "imovel",
      description: "Documento de vinculação do projeto ao imóvel e ao cadastro municipal.",
    };
  }

  if (
    normalized.includes("art") ||
    normalized.includes("rrt") ||
    normalized.includes("trt") ||
    normalized.includes("projeto arquitetonico") ||
    normalized.includes("memorial") ||
    normalized.includes("levantamento")
  ) {
    return {
      category: "tecnicos",
      description: "Documento técnico principal para análise urbanística e edilícia.",
    };
  }

  return {
    category: "complementares",
    description: "Documento complementar ou anuência adicional vinculada ao processo.",
  };
}

const groupMeta = {
  pessoais: { title: "Documentos pessoais", icon: UserSquare2 },
  imovel: { title: "Documentos do imóvel", icon: Landmark },
  tecnicos: { title: "Documentos técnicos", icon: FileStack },
  complementares: { title: "Documentos complementares", icon: ShieldCheck },
} as const;

const buildingTypeCatalog = [
  "Casa térrea",
  "Sobrado",
  "Edifício residencial",
  "Edifício comercial",
  "Edifício misto",
  "Condomínio residencial",
  "Galpão",
  "Industrial",
  "Institucional",
  "Outro",
] as const;

function SoftInfoCard({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "amber";
}) {
  return (
    <div
      className={`rounded-2xl border p-4 shadow-sm ${
        tone === "amber"
          ? "border-amber-200/40 bg-amber-50 text-amber-950 dark:border-amber-400/20 dark:bg-amber-400/12 dark:text-amber-100"
          : "border-slate-200/80 bg-slate-50 dark:border-white/12 dark:bg-white/[0.04]"
      }`}
    >
      <p className="sig-label">{label}</p>
      <p className="mt-2 text-[15px] font-medium leading-6 text-slate-800 dark:text-slate-100">{value}</p>
    </div>
  );
}

export type ProtocolEntryMode = "projeto" | "habite-se";

export function ProtocolarProjetoPage({
  mode = "projeto",
}: {
  mode?: ProtocolEntryMode;
} = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const isCounterProtocol = location.pathname.startsWith("/prefeitura/protocolos/novo");
  const isHabiteSeMode = mode === "habite-se";
  const draftEntryMode: ProtocolDraftEntryMode = isHabiteSeMode
    ? "habite-se"
    : "projeto";
  const draftStorageFolder = isHabiteSeMode ? "habite-se" : "protocolos";
  const { session } = usePlatformSession();
  const autofillTechnicalLead = shouldAutofillTechnicalLead(session.role, isCounterProtocol);
  const planEntitlements = usePlanEntitlements();
  const { municipality, scopeId, institutionSettingsCompat } = useMunicipality();
  const { refreshRemoteStore, getInstitutionSettings, getUserProfile, processes } = usePlatformData();

  const profile = getUserProfile(session.id);
  const profileFullName = profile?.fullName ?? "";
  const profileRegistrationNumber = profile?.registrationNumber ?? "";
  const profilePhone = profile?.phone ?? "";
  const profileEmail = profile?.email ?? "";
  const billingCepLookup=useBillingCepLookup();
  const clerkIdentity = {
    names: [session.name, profileFullName],
    emails: [session.email, profileEmail],
    documents: [profile?.cpfCnpj],
    occupations: [session.title, profile?.professionalType],
  };
  const effectiveScopeId = municipality?.id ?? scopeId ?? session.tenantId ?? null;
  const tenantSettings = institutionSettingsCompat ?? getInstitutionSettings(effectiveScopeId);
  const scopedProcesses = useMemo(
    () => processes.filter((process) => matchesOperationalScope(effectiveScopeId, process)),
    [effectiveScopeId, processes],
  );
  const activeProcessCount = useMemo(
    () =>
      scopedProcesses.filter(
        (process) => process.isOfficial !== false && process.status !== "arquivado",
      ).length,
    [scopedProcesses],
  );
  const habiteSeSourceProcesses = useMemo(
    () =>
      scopedProcesses
        .filter((process) => {
          if (process.isOfficial === false || process.status === "arquivado") return false;
          if (isOccupancyPermitProcessType(process.type)) return false;
          const email = String(session.email || "").toLocaleLowerCase("pt-BR");
          return (
            process.createdByProfileId === session.id ||
            process.professionalProfileId === session.id ||
            process.createdBy === session.id ||
            process.professionalUserId === session.id ||
            String(process.createdByEmail || "").toLocaleLowerCase("pt-BR") === email ||
            String(process.professionalEmail || "").toLocaleLowerCase("pt-BR") === email
          );
        })
        .sort((a, b) => String(b.officializedAt || "").localeCompare(String(a.officializedAt || ""))),
    [scopedProcesses, session.email, session.id],
  );
  const knownStorageBytes = useMemo(
    () =>
      scopedProcesses.reduce(
        (total, process) =>
          total +
          process.documents.reduce(
            (documentTotal, document) => documentTotal + Number(document.fileSizeBytes || 0),
            0,
          ),
        0,
      ),
    [scopedProcesses],
  );

  const [status, setStatus] = useState("");
  const [duplicateReference, setDuplicateReference] = useState<{reference:string; official:boolean} | null>(null);
  const submissionInFlight = useRef(false);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [files, setFiles] = useState<Record<string, UploadedFileItem[]>>({});
  const [technicalChoice,setTechnicalChoice]=useState("");
  const [addedTechnicalLabels,setAddedTechnicalLabels]=useState<string[]>([]);
  const filesRef = useRef<Record<string, UploadedFileItem[]>>({});
  const uploadBusyRef = useRef(false);
  const [uploadingLabels, setUploadingLabels] = useState<Record<string, boolean>>({});
  const hasPendingDocumentUpload = Object.values(uploadingLabels).some(Boolean);
  const replaceFiles = (next: Record<string, UploadedFileItem[]>) => {
    filesRef.current = next;
    setFiles(next);
  };
  const [draftNumber, setDraftNumber] = useState(() =>
    createDraftNumber(draftEntryMode),
  );
  const consultationIptu = !isCounterProtocol && !isHabiteSeMode && !new URLSearchParams(location.search).has("rascunho") && !new URLSearchParams(location.search).has("preprotocolo") ? readViabilityProtocolHandoff(location.state,effectiveScopeId,session.id) : "";
  const [form, setForm] = useState<ProtocolDraftForm>({
    ...defaultProtocolDraftForm,
    iptu: consultationIptu,
    tipo: isHabiteSeMode ? "Habite-se" : defaultProtocolDraftForm.tipo,
    tipoObra: isHabiteSeMode ? "Conclusão da obra" : defaultProtocolDraftForm.tipoObra,
    padraoConstrutivo: isHabiteSeMode ? "" : defaultProtocolDraftForm.padraoConstrutivo,
    profissional: !autofillTechnicalLead ? "" : profileFullName || session.name,
    profissionalDocumento: !autofillTechnicalLead ? "" : profile?.cpfCnpj || "",
    tipoProfissional: !autofillTechnicalLead ? "" : profile?.professionalType || "",
    empresaProfissional: !autofillTechnicalLead ? "" : profile?.companyName || "",
    registro: !autofillTechnicalLead ? "" : profileRegistrationNumber,
    telefone: !autofillTechnicalLead ? "" : profilePhone,
    email: !autofillTechnicalLead ? "" : profileEmail || session.email,
  });
  const searchParams = new URLSearchParams(location.search);
  const resumeDraftNumber = searchParams.get("rascunho");
  const remotePreProtocolNumber = searchParams.get("preprotocolo");
  const [localDraftSaved, setLocalDraftSaved] = useState(false);
  const isResumingDraft = Boolean(resumeDraftNumber || remotePreProtocolNumber || localDraftSaved);
  const remoteHydratedRef = useRef("");
  useEffect(() => {
    setDuplicateReference(null);
    setValidationAttempted(false);
  }, [resumeDraftNumber, remotePreProtocolNumber]);
  const [remoteDraftLoading, setRemoteDraftLoading] = useState(false);
  const [remoteDraftWritable, setRemoteDraftWritable] = useState(!remotePreProtocolNumber);
  const [categoryChoice, setCategoryChoice] = useState<MunicipalServiceCategoryId | "">("");
  const [sourceProcessId, setSourceProcessId] = useState("");
  const [sourceProcessLoading, setSourceProcessLoading] = useState(false);
  const [sourcePermitLabel, setSourcePermitLabel] = useState("");
  const remoteDraftActionRef = useRef<"save" | "payment">("payment");

  useEffect(() => {
    let cancelled = false;

    // Não inicializa o fluxo antes de o escopo municipal existir. Assim o
    // usuário nunca seleciona arquivos em um contexto que será reiniciado
    // alguns instantes depois quando a Prefeitura terminar de carregar.
    if (!effectiveScopeId) {
      return () => {
        cancelled = true;
      };
    }

    if (
      remotePreProtocolNumber &&
      remoteHydratedRef.current !== remotePreProtocolNumber
    ) {
      remoteHydratedRef.current = remotePreProtocolNumber;
      setRemoteDraftWritable(false);
      setRemoteDraftLoading(true);
      setStatus("Carregando o rascunho vinculado à guia inicial...");

      void getRemoteExternalPreprotocolDraft(remotePreProtocolNumber)
        .then((remoteDraft) => {
          if (cancelled) return;
          // Status from the canonical Neon draft, never the old browser copy.
          // A settled guide must never reopen an editable preprotocol even when
          // municipal officialization is temporarily behind the bank webhook.
          if (isGuideSettled(remoteDraft.guide)) {
            setRemoteDraftWritable(false);
            setStatus("O pagamento desta guia já foi confirmado. A edição do pré-protocolo foi encerrada; consulte o acompanhamento do processo.");
            navigate(isCounterProtocol ? "/prefeitura/protocolos" : "/externo/controle", { replace: true });
            return;
          }
          setRemoteDraftWritable(true);

          const payload = remoteDraft.payload ?? {};
          const remoteType = String(payload.type || "");
          const remoteMode: ProtocolDraftEntryMode =
            isOccupancyPermitProcessType(remoteType) ? "habite-se" : "projeto";

          if (remoteMode !== draftEntryMode) {
            const correctRoute =
              remoteMode === "habite-se"
                ? "/externo/habite-se"
                : "/externo/protocolar";
            navigate(
              `${correctRoute}?preprotocolo=${encodeURIComponent(
                remoteDraft.preProtocolNumber,
              )}`,
              { replace: true },
            );
            return;
          }

          const storedForm =
            payload.draftForm && typeof payload.draftForm === "object"
              ? (payload.draftForm as Partial<ProtocolDraftForm>)
              : {};

          setDraftNumber(remoteDraft.preProtocolNumber);
          setForm(isolateCounterProfessionalDraft({
            ...defaultProtocolDraftForm,
            ...storedForm,
            tipo: isHabiteSeMode
              ? (storedForm.modalidadeHabiteSe === "parcial"
                  ? "Carta de Habite-se Parcial"
                  : "Habite-se")
              : String(storedForm.tipo || payload.type || ""),
            tipoObra: isHabiteSeMode
              ? "Conclusão da obra"
              : String(storedForm.tipoObra || payload.workType || ""),
            padraoConstrutivo: isHabiteSeMode
              ? ""
              : String(
                  storedForm.padraoConstrutivo ||
                    payload.constructionStandard ||
                    "",
                ),
            titulo: String(storedForm.titulo || payload.title || ""),
            endereco: String(storedForm.endereco || payload.address || ""),
            iptu: String(storedForm.iptu || payload.iptu || ""),
            matricula: String(
              storedForm.matricula || payload.registration || "",
            ),
            lote: String(storedForm.lote || payload.lot || ""),
            quadra: String(storedForm.quadra || payload.block || ""),
            area: String(storedForm.area || payload.area || ""),
            uso: String(storedForm.uso || payload.usage || ""),
            tipoEdificacao: String(
              storedForm.tipoEdificacao || payload.buildingType || "",
            ),
            proprietario: String(
              storedForm.proprietario || payload.ownerName || "",
            ),
            documento: String(
              storedForm.documento || payload.ownerDocument || "",
            ),
            proprietarioRg: String(
              storedForm.proprietarioRg ||
                payload.ownerIdentityDocument ||
                "",
            ),
            proprietarioTelefone: String(
              storedForm.proprietarioTelefone || payload.ownerPhone || "",
            ),
            proprietarioEmail: String(
              storedForm.proprietarioEmail || payload.ownerEmail || "",
            ),
            profissional: String(
              storedForm.profissional || payload.technicalLead ||
                (!autofillTechnicalLead ? "" : profileFullName || session.name),
            ),
            profissionalDocumento: String(
              storedForm.profissionalDocumento || payload.professionalDocument ||
                (!autofillTechnicalLead ? "" : profile?.cpfCnpj || ""),
            ),
            tipoProfissional: String(
              storedForm.tipoProfissional || payload.professionalType ||
                (!autofillTechnicalLead ? "" : profile?.professionalType || ""),
            ),
            empresaProfissional: String(
              storedForm.empresaProfissional || payload.professionalCompany ||
                (!autofillTechnicalLead ? "" : profile?.companyName || ""),
            ),
            registro: String(
              storedForm.registro || payload.professionalRegistration ||
                (!autofillTechnicalLead ? "" : profileRegistrationNumber),
            ),
            telefone: String(
              storedForm.telefone || payload.professionalPhone ||
                (!autofillTechnicalLead ? "" : profilePhone),
            ),
            email: String(
              storedForm.email || payload.professionalEmail ||
                (!autofillTechnicalLead ? "" : profileEmail || session.email),
            ),
          }, clerkIdentity, isCounterProtocol));

          const payloadDocuments = Array.isArray(payload.documents)
            ? payload.documents
            : [];
          const storedFiles = payloadDocuments.reduce<
            Record<string, Array<{
              id: string;
              fileName: string;
              mimeType: string;
              sizeLabel: string;
              storagePath?: string;
              fileSizeBytes?: number;
              fileHash?: string;
            }>>
          >((acc, rawDocument, index) => {
            const document = rawDocument as Record<string, unknown>;
            const label = String(document.label || "Documento");
            const fileName = String(document.fileName || label);
            const item = {
              id: String(document.id || `remote-${index}`),
              fileName,
              mimeType: String(
                document.mimeType || "application/octet-stream",
              ),
              sizeLabel: String(document.sizeLabel || "arquivo salvo"),
              storagePath: document.filePath
                ? String(document.filePath)
                : undefined,
              fileSizeBytes: Number(document.fileSizeBytes || 0) || undefined,
              fileHash: typeof document.fileHash==="string"?document.fileHash:undefined,
            };
            (acc[label] ||= []).push(item);
            return acc;
          }, {});

          const shell = storedFiles as Parameters<
            typeof restoreUploadedFiles
          >[0];
          replaceFiles(shell as Record<string, UploadedFileItem[]>);
          void restoreUploadedFiles(shell).then((restored) => {
            if (!cancelled) {
              replaceFiles(Object.fromEntries(Object.entries(filesRef.current).map(([label, items]) => [
                label, items.map(item => {
                  const old = restored[label]?.find(candidate => candidate.id === item.id && candidate.storagePath === item.storagePath);
                  return old?.previewUrl && !item.previewUrl ? { ...item, previewUrl: old.previewUrl } : item;
                }),
              ])));
            }
          });

          setStatus(
            `Rascunho carregado. A guia ${remoteDraft.guide.number || "inicial"} continua pendente; você pode ajustar os dados antes do pagamento.`,
          );
        })
        .catch((error) => {
          if (cancelled) return;
          remoteHydratedRef.current = "";
          setRemoteDraftWritable(false);
          setStatus(
            error instanceof Error
              ? error.message
              : "Não foi possível abrir o rascunho do pré-protocolo.",
          );
        })
        .finally(() => {
          if (!cancelled) setRemoteDraftLoading(false);
        });

      return () => {
        cancelled = true;
      };
    }

    const requestedDraft = resumeDraftNumber
      ? readProtocolDraft(
          session.id,
          effectiveScopeId,
          session.tenantId,
          resumeDraftNumber,
        )
      : null;

    if (requestedDraft) {
      const requestedMode = inferProtocolDraftEntryMode(requestedDraft);
      if (requestedMode !== draftEntryMode) {
        const correctRoute =
          requestedMode === "habite-se"
            ? "/externo/habite-se"
            : "/externo/protocolar";
        navigate(
          `${correctRoute}?rascunho=${encodeURIComponent(requestedDraft.draftNumber)}`,
          { replace: true },
        );
        return () => {
          cancelled = true;
        };
      }
    }

    const draft = requestedDraft
      ? readProtocolDraft(
          session.id,
          effectiveScopeId,
          session.tenantId,
          resumeDraftNumber,
          draftEntryMode,
        )
      : null;

    if (draft) {
      setCategoryChoice("");
      setValidationAttempted(false);
      setLocalDraftSaved(true);
      setDraftNumber(draft.draftNumber);
      setStatus("");
      setForm(isolateCounterProfessionalDraft({
        ...defaultProtocolDraftForm,
        ...draft.form,
        tipo: isHabiteSeMode
          ? (draft.form.modalidadeHabiteSe === "parcial" ? "Carta de Habite-se Parcial" : "Habite-se")
          : draft.form.tipo,
        tipoObra: isHabiteSeMode ? "Conclusão da obra" : draft.form.tipoObra,
        padraoConstrutivo: isHabiteSeMode ? "" : draft.form.padraoConstrutivo,
        modalidadeHabiteSe: draft.form.modalidadeHabiteSe || "integral",
        profissional: draft.form.profissional || (!autofillTechnicalLead ? "" : profileFullName || session.name),
        profissionalDocumento: draft.form.profissionalDocumento || (!autofillTechnicalLead ? "" : profile?.cpfCnpj || ""),
        tipoProfissional: draft.form.tipoProfissional || (!autofillTechnicalLead ? "" : profile?.professionalType || ""),
        empresaProfissional: draft.form.empresaProfissional || (!autofillTechnicalLead ? "" : profile?.companyName || ""),
        registro: draft.form.registro || (!autofillTechnicalLead ? "" : profileRegistrationNumber),
        telefone: draft.form.telefone || (!autofillTechnicalLead ? "" : profilePhone),
        email: draft.form.email || (!autofillTechnicalLead ? "" : profileEmail || session.email),
      }, clerkIdentity, isCounterProtocol));

      // Renderiza primeiro a estrutura já persistida, sem esperar URLs
      // assinadas. Depois só atualiza o src do preview dentro de uma área de
      // altura fixa. Isso evita o bloco inteiro aparecer de uma vez e empurrar
      // a página quando um rascunho é reaberto.
      const restoredShell = Object.fromEntries(
        Object.entries(draft.files).map(([label, items]) => [
          label,
          items.map((item) => ({ ...item } as UploadedFileItem)),
        ]),
      ) as Record<string, UploadedFileItem[]>;
      replaceFiles(restoredShell);

      void restoreUploadedFiles(draft.files).then((restored) => {
        if (!cancelled) {
              replaceFiles(Object.fromEntries(Object.entries(filesRef.current).map(([label, items]) => [
                label, items.map(item => {
                  const old = restored[label]?.find(candidate => candidate.id === item.id && candidate.storagePath === item.storagePath);
                  return old?.previewUrl && !item.previewUrl ? { ...item, previewUrl: old.previewUrl } : item;
                }),
              ])));
            }
      });
      return () => {
        cancelled = true;
      };
    }

    // /externo/protocolar é sempre uma nova abertura. Rascunhos só são
    // carregados quando o profissional escolhe "Continuar rascunho".
    setLocalDraftSaved(false);
    setCategoryChoice("");
    setValidationAttempted(false);
    setDraftNumber(createDraftNumber(draftEntryMode));
    replaceFiles({});
    setForm({
      ...defaultProtocolDraftForm,
      iptu: consultationIptu,
      tipo: isHabiteSeMode ? "Habite-se" : defaultProtocolDraftForm.tipo,
      tipoObra: isHabiteSeMode ? "Conclusão da obra" : defaultProtocolDraftForm.tipoObra,
      padraoConstrutivo: isHabiteSeMode ? "" : defaultProtocolDraftForm.padraoConstrutivo,
      profissional: !autofillTechnicalLead ? "" : profileFullName || session.name,
      registro: !autofillTechnicalLead ? "" : profileRegistrationNumber,
      telefone: !autofillTechnicalLead ? "" : profilePhone,
      email: !autofillTechnicalLead ? "" : profileEmail || session.email,
    });
    setStatus(
      resumeDraftNumber
        ? "O rascunho selecionado não foi encontrado. Uma nova abertura foi iniciada."
        : "",
    );

    return () => {
      cancelled = true;
    };
  }, [
    effectiveScopeId,
    isCounterProtocol,
    autofillTechnicalLead,
    remotePreProtocolNumber,
    resumeDraftNumber,
    session.id,
    session.tenantId,
    isHabiteSeMode,
    draftEntryMode,
    consultationIptu,
    navigate,
  ]);

  // No atendimento em balcão, o perfil pertence ao servidor que autenticou
  // o registro, e nunca ao profissional responsável técnico pela obra.
  // O profissional externo mantém o preenchimento automático já existente.
  useEffect(() => {
    if (!autofillTechnicalLead) return;
    setForm((current) => ({
      ...current,
      profissional: current.profissional || profileFullName || session.name,
      profissionalDocumento: current.profissionalDocumento || profile?.cpfCnpj || "",
      tipoProfissional: current.tipoProfissional || profile?.professionalType || "",
      empresaProfissional: current.empresaProfissional || profile?.companyName || "",
      registro: current.registro || profileRegistrationNumber,
      telefone: current.telefone || profilePhone,
      email: current.email || profileEmail || session.email,
    }));
  }, [
    autofillTechnicalLead,
    profile?.companyName,
    profile?.cpfCnpj,
    profile?.professionalType,
    profileEmail,
    profileFullName,
    profilePhone,
    profileRegistrationNumber,
    session.email,
    session.name,
  ]);

  const effectiveProcessType = isHabiteSeMode
    ? (form.modalidadeHabiteSe === "parcial" ? "Carta de Habite-se Parcial" : "Habite-se")
    : form.tipo;

  const currentService = getMunicipalService(form.tipo);
  const selectedCategoryId = currentService?.categoryId ?? categoryChoice;
  const categoryServices = getMunicipalServicesForCategory(selectedCategoryId);

  const checklistTemplate = useMemo(
    () => getChecklistTemplate(effectiveProcessType, effectiveScopeId),
    [effectiveProcessType, effectiveScopeId],
  );

  const checklistDocumentItems = useMemo<UploadDocumentItem[]>(
    () =>
      checklistTemplate?.items.map((item) => ({
        label: item.label,
        required: item.required,
        ...describeDocument(item.label),
      })) ?? [
        { label: "RG e CPF ou CNH do Proprietário", required: false, ...describeDocument("RG e CPF ou CNH do Proprietário") },
        { label: "RG e CPF ou CNH do Responsável Técnico", required: false, ...describeDocument("RG e CPF ou CNH do Responsável Técnico") },
        { label: "IPTU", required: false, ...describeDocument("IPTU") },
        { label: "Matrícula do Imóvel", required: true, ...describeDocument("Matrícula do Imóvel") },
        { label: "Procuração, quando houver", required: false, ...describeDocument("Procuração, quando houver") },
        { label: "ART ou RRT", required: true, ...describeDocument("ART ou RRT") },
        { label: "Projeto Arquitetônico", required: true, ...describeDocument("Projeto Arquitetônico") },
        { label: "Memorial Descritivo", required: true, ...describeDocument("Memorial Descritivo") },
        { label: "Levantamento Planialtimétrico", required: false, ...describeDocument("Levantamento Planialtimétrico") },
        {
          label: "Documentos Ambientais e Anuências Complementares",
          required: false,
          ...describeDocument("Documentos Ambientais e Anuências Complementares"),
        },
      ],
    [checklistTemplate],
  );

  const availableTechnicalLabels=additionalTechnicalLabels(checklistDocumentItems.map(item=>item.label));
  const documentItems=useMemo<UploadDocumentItem[]>(()=>{
    const known=new Set(checklistDocumentItems.map(item=>normalizeLabel(item.label)));
    const additional=Array.from(new Set([...addedTechnicalLabels,...Object.keys(files).filter(label=>files[label].length>0)]));
    return [...checklistDocumentItems,...additional.filter(label=>!known.has(normalizeLabel(label))).map(label=>({label,required:false,...describeDocument(label),description:"Documento adicional preservado no rascunho; confira sua pertinência ao serviço selecionado."}))];
  },[checklistDocumentItems,addedTechnicalLabels,files]);

  const groupedDocuments = useMemo(
    () =>
      documentItems.reduce<Record<UploadDocumentItem["category"], UploadDocumentItem[]>>(
        (acc, item) => {
          acc[item.category].push(item);
          return acc;
        },
        { pessoais: [], imovel: [], tecnicos: [], complementares: [] },
      ),
    [documentItems],
  );

  const uploadedDocumentCount = useMemo(
    () => Object.values(files).reduce((sum, current) => sum + current.length, 0),
    [files],
  );

  // Local drafts are editable even with stored documents; only a real issued
  // guide (remote pre-protocol) freezes the service and its financial identity.
  const serviceSelectionLocked = Boolean(
    remotePreProtocolNumber || submitting || savingDraft || hasPendingDocumentUpload
  );

  const changeLocalService = (type: string) => {
    setField("tipo", type);
    // A service change never deletes, reuploads or moves an existing document.
    // Persist the correction immediately for a previously saved local draft.
    const savedDraft = readProtocolDraft(session.id, effectiveScopeId, session.tenantId, draftNumber, draftEntryMode);
    if (savedDraft) {
      const saved = saveProtocolDraft(session.id, effectiveScopeId, {
        ...savedDraft,
        form: { ...savedDraft.form, tipo: type },
        updatedAt: new Date().toISOString(),
      });
      if (!saved) setStatus("Não foi possível salvar a alteração do serviço neste navegador. Salve o rascunho novamente.");
    }
  };

  const selectProtocolService = (type: string) => {
    if (serviceSelectionLocked || !categoryServices.some(service => service.type === type)) return;
    setStatus("");
    changeLocalService(type);
  };

  const selectProtocolCategory = (categoryId: MunicipalServiceCategoryId) => {
    if (serviceSelectionLocked) return;
    const category = municipalServiceCategories.find((entry) => entry.id === categoryId);
    if (!category?.available) return;
    setCategoryChoice(categoryId);
    if (currentService && currentService.categoryId !== categoryId) {
      setStatus("Selecione o serviço da nova categoria. Os arquivos anexados continuam preservados.");
      changeLocalService("");
    }
  };

  const requiredDocuments = useMemo(
    () => documentItems.filter((item) => item.required),
    [documentItems],
  );

  const missingRequired = useMemo(
    () =>
      requiredDocuments.filter(
        (item) => getFilesForDocumentLabel(files, item.label).length === 0,
      ),
    [files, requiredDocuments],
  );

  const fieldIssues = useMemo(() => remotePreProtocolNumber ? [] : validateProtocolIntake(form, {
    habiteSe: isHabiteSeMode, counter: isCounterProtocol,
    registrationRequired: Boolean(tenantSettings?.registroProfissionalObrigatorio),
  }), [form, isHabiteSeMode, isCounterProtocol, remotePreProtocolNumber, tenantSettings?.registroProfissionalObrigatorio]);
  const pendingCount = fieldIssues.length + missingRequired.length;
  const showValidationIssues = validationAttempted && pendingCount > 0;
  const fieldProps = (field: keyof ProtocolDraftForm) => ({
    id: protocolFieldId(field),
    "aria-invalid": validationAttempted && fieldIssues.some(issue => issue.field === field) || undefined,
    className: "scroll-mt-32 aria-[invalid=true]:border-red-500 aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-red-500 dark:aria-[invalid=true]:border-red-400",
  });
  const focusIssue = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    const control = target instanceof HTMLButtonElement && target.disabled
      ? document.querySelector<HTMLElement>('[data-service-category-catalog] button:not(:disabled)')
      : target;
    control?.scrollIntoView({ block: "center", behavior: "smooth" });
    control?.focus({ preventScroll: true });
  };

  const isExternalFlow = location.pathname.startsWith("/externo");
  const activeTab = getExternalTabByPath(location.pathname);

  const linkedProcess = processes.find(p=>p.preProtocol===remotePreProtocolNumber && p.isOfficial===false && (p.municipalityId??p.tenantId)===effectiveScopeId);
  const draftDisplay = remotePreProtocolNumber ? formatPreProtocolReference(remotePreProtocolNumber,linkedProcess?.preProtocolDisplayNumber) : "Rascunho ainda não protocolado";
  const protocolSummary = useMemo(
    () =>
      isHabiteSeMode
        ? [
            { label: remotePreProtocolNumber ? "Pré-protocolo" : "Situação", value: draftDisplay },
            { label: "Serviço", value: effectiveProcessType },
            { label: "Processo de aprovação", value: form.processoAprovacao || "Não informado" },
            { label: "Alvará de origem", value: form.numeroAlvara || "Não informado" },
            { label: "Responsável técnico", value: form.profissional || "Não preenchido" },
            { label: "Proprietário", value: form.proprietario || "Não preenchido" },
            { label: "Imóvel", value: form.endereco || "Não preenchido" },
          ]
        : [
            { label: remotePreProtocolNumber ? "Pré-protocolo" : "Situação", value: draftDisplay },
            { label: "Projeto", value: form.titulo || "Não preenchido" },
            { label: "Tipo de processo", value: form.tipo || "Não preenchido" },
            { label: "Natureza da obra", value: form.tipoObra || "Não preenchido" },
            { label: "Tipo da edificação", value: form.tipoEdificacao || "Não preenchido" },
            { label: "Responsável técnico", value: form.profissional || "Não preenchido" },
            { label: "Proprietário", value: form.proprietario || "Não preenchido" },
            { label: "Imóvel", value: form.endereco || "Não preenchido" },
          ],
    [
      draftDisplay,
      remotePreProtocolNumber,
      effectiveProcessType,
      form.endereco,
      form.numeroAlvara,
      form.processoAprovacao,
      form.profissional,
      form.proprietario,
      form.tipoEdificacao,
      form.tipoObra,
      form.titulo,
      form.tipo,
      isHabiteSeMode,
    ],
  );

  const statusCards = useMemo(
    () => [
      { label: "Obrigatórios enviados", value: `${requiredDocuments.length - missingRequired.length}/${requiredDocuments.length}` },
      { label: "Total anexado", value: String(uploadedDocumentCount) },
      showValidationIssues
        ? { label: "Pendências", value: String(pendingCount) }
        : { label: "Situação", value: validationAttempted ? "Preenchimento completo" : "Em preenchimento" },
    ],
    [missingRequired.length, requiredDocuments.length, uploadedDocumentCount, pendingCount, showValidationIssues, validationAttempted],
  );

  const sameOwnerAccount=Boolean(profile?.cpfCnpj && [11,14].includes(form.documento.replace(/\D/g,"").length) && profile.cpfCnpj.replace(/\D/g,"")===form.documento.replace(/\D/g,""));
  const completeAccountAddress=Boolean(sameOwnerAccount&&profile?.addressLine&&profile.addressNumber&&profile.zipCode&&profile.neighborhood&&profile.city&&profile.state);
  const appliedOwnerAccount=useRef("");
  const ownerDocDigits=form.documento.replace(/\D/g,"");
  useEffect(()=>{
    if(!sameOwnerAccount){appliedOwnerAccount.current="";return;}
    if(!profile||appliedOwnerAccount.current===ownerDocDigits)return;
    appliedOwnerAccount.current=ownerDocDigits;
    setForm(current=>{
      if(current.documento.replace(/\D/g,"")!==ownerDocDigits)return current;
      const hasManualAddress=[current.proprietarioEnderecoCobranca,current.proprietarioNumeroCobranca,current.proprietarioCepCobranca,current.proprietarioBairroCobranca,current.proprietarioCidadeCobranca,current.proprietarioUfCobranca].some(Boolean);
      return {...current,proprietarioEmail:current.proprietarioEmail||profile.email,
        ...(completeAccountAddress&&!hasManualAddress?{proprietarioEnderecoCobranca:profile.addressLine,proprietarioNumeroCobranca:profile.addressNumber,proprietarioCepCobranca:formatCep(profile.zipCode),proprietarioBairroCobranca:profile.neighborhood,proprietarioCidadeCobranca:profile.city,proprietarioUfCobranca:profile.state}:{})};
    });
  },[sameOwnerAccount,completeAccountAddress,ownerDocDigits,profile]);
  const findOwnerCep=()=>{
    const cep=form.proprietarioCepCobranca,doc=form.documento.replace(/\D/g,"");
    void billingCepLookup.lookup(cep,address=>setForm(current=>{
      if(current.documento.replace(/\D/g,"")!==doc||String(current.proprietarioCepCobranca||"").replace(/\D/g,"")!==cep.replace(/\D/g,""))return current;
      return {...current,proprietarioEnderecoCobranca:address.street||current.proprietarioEnderecoCobranca,proprietarioBairroCobranca:address.neighborhood||current.proprietarioBairroCobranca,proprietarioCidadeCobranca:address.city||current.proprietarioCidadeCobranca,proprietarioUfCobranca:address.state||current.proprietarioUfCobranca};
    }));
  };
  const setField = (field: keyof ProtocolDraftForm, value: string) => {
    setDuplicateReference(null);
    setForm((current) => ({
      ...current,
      ...(field === "documento" && current.documento.replace(/\D/g,"") !== value.replace(/\D/g,"") ? {
        proprietarioEmail:"",proprietarioEnderecoCobranca:"",proprietarioNumeroCobranca:"",proprietarioCepCobranca:"",
        proprietarioBairroCobranca:"",proprietarioCidadeCobranca:"",proprietarioUfCobranca:"",
      } : {}),
      [field]: value,
    }));
  };

  const findFilesForLabel = (label: string) =>
    getFilesForDocumentLabel(files, label);

  const linkHabiteSeSourceProcess = async (processId: string) => {
    setSourceProcessId(processId);
    setSourcePermitLabel("");
    if (!processId) return;

    const source = habiteSeSourceProcesses.find((process) => process.id === processId);
    if (!source) {
      setStatus("O processo selecionado não está disponível para este perfil.");
      return;
    }

    setSourceProcessLoading(true);
    setStatus("Conferindo o Alvará oficial do processo selecionado...");
    try {
      const permit = await getOfficialConstructionPermit(source.id);
      if (!permit || permit.status !== "emitido" || !permit.permitNumber) {
        throw new Error("Este processo ainda não possui Alvará oficial emitido e assinado.");
      }

      const permitData = permit.formData;
      setForm((current) => ({
        ...current,
        processoAprovacao: formatOfficialProcessNumber(source.protocol),
        numeroAlvara: permit.permitNumber,
        titulo: current.titulo || `Habite-se - ${source.title}`,
        endereco: permitData?.propertyAddress || source.address || current.endereco,
        iptu:
          permitData?.propertyRegistration ||
          source.property.iptu ||
          current.iptu,
        matricula:
          permitData?.propertyRegistryNumber ||
          source.property.registration ||
          current.matricula,
        lote: permitData?.lot || source.property.lot || current.lote,
        quadra: permitData?.block || source.property.block || current.quadra,
        area: permitData?.areaM2 || String(source.property.area || current.area || ""),
        uso: permitData?.usage || source.property.usage || current.uso,
        tipoEdificacao: source.property.buildingType || current.tipoEdificacao,
        tipoObra: "Conclusão da obra",
        padraoConstrutivo: "",
        ...((permitData?.ownerDocument || source.ownerDocument || current.documento).replace(/\D/g,"") !== current.documento.replace(/\D/g,"") ? {
          proprietarioEnderecoCobranca:"",proprietarioNumeroCobranca:"",proprietarioCepCobranca:"",
          proprietarioBairroCobranca:"",proprietarioCidadeCobranca:"",proprietarioUfCobranca:"",
        } : {}),
        proprietario: permitData?.ownerName || source.ownerName || current.proprietario,
        documento: permitData?.ownerDocument || source.ownerDocument || current.documento,
        proprietarioRg: source.ownerIdentityDocument || current.proprietarioRg,
        proprietarioTelefone: source.ownerPhone || current.proprietarioTelefone,
        proprietarioEmail: source.ownerEmail || current.proprietarioEmail,
        profissional: permitData?.technicalLead || source.technicalLead || current.profissional,
        registro: permitData?.technicalRegistration || current.registro,
      }));
      setSourcePermitLabel(`${formatOfficialProcessNumber(source.protocol)} • ${permit.permitNumber}`);
      setStatus(
        `Processo vinculado com sucesso. O Alvará ${permit.permitNumber} e os dados oficiais do imóvel foram preenchidos automaticamente.`,
      );
    } catch (error) {
      setSourceProcessId("");
      setStatus(
        error instanceof Error
          ? error.message
          : "Não foi possível carregar o Alvará do processo selecionado.",
      );
    } finally {
      setSourceProcessLoading(false);
    }
  };

  const persistDraft = async () => {
    if (!effectiveScopeId) {
      throw new Error("O perfil atual não está vinculado a uma Prefeitura.");
    }
    if (uploadBusyRef.current) {
      throw new Error("Aguarde o arquivo atual terminar de ser salvo antes de salvar o rascunho.");
    }

    const snapshot = filesRef.current;
    const persistedEntries = await Promise.all(
      Object.entries(snapshot).map(async ([label, items]) => {
        const persistedItems = await Promise.all(
          items.map(async (item) => {
            if (item.storagePath) return item;

            if (!item.file) {
              throw new Error(
                `O arquivo "${item.fileName}" pertence a um rascunho antigo e precisa ser selecionado uma única vez para migrar ao armazenamento permanente.`,
              );
            }

            const uploaded = await uploadFileToStorage({
              bucket: "process-documents",
              tenantId: effectiveScopeId,
              userId: session.id,
              file: item.file,
              folder: draftStorageFolder,
            });

            return {
              ...item,
              storagePath: uploaded.path,
              fileHash: uploaded.fileHash,
              fileSizeBytes: item.file.size,
              // Mantém o preview local já carregado. Trocar o src pelo URL remoto
              // logo após o upload fazia imagem/iframe recarregar e o card "piscar".
              previewUrl: item.previewUrl || uploaded.publicUrl,
            };
          }),
        );

        return [label, persistedItems] as const;
      }),
    );

    const persistedFiles = Object.fromEntries(persistedEntries) as Record<string, UploadedFileItem[]>;
    const saved = saveProtocolDraft(session.id, effectiveScopeId, {
      draftNumber,
      entryMode: draftEntryMode,
      form,
      files: toStoredUploadedFiles(persistedFiles),
      updatedAt: new Date().toISOString(),
    });

    if (!saved) {
      throw new Error("Não foi possível registrar o rascunho neste navegador.");
    }

    replaceFiles(persistedFiles);
    return persistedFiles;
  };

  const handleDocumentFilesSelected = async (label: string, selected: UploadedFileItem[]) => {
    const currentFiles = filesRef.current;
    const previous = getFilesForDocumentLabel(currentFiles, label);

    // Em uma abertura nova não há persistência remota imediata. A alteração é
    // síncrona e sempre parte do estado mais atual para não perder outro anexo.
    if (!isResumingDraft) {
      replaceFiles(replaceFilesForDocumentLabel(filesRef.current, label, selected));
      setStatus("");
      return;
    }

    // Um único upload por vez no rascunho evita conclusões fora de ordem
    // sobrescrevendo o estado de outro documento.
    if (uploadBusyRef.current) {
      setStatus("Aguarde o documento atual terminar de ser salvo antes de enviar outro arquivo.");
      return;
    }

    const feedback=beginActionFeedback(selected.length?"Preparando documento…":"Removendo documento…");
    uploadBusyRef.current = true;
    setUploadingLabels((current) => ({ ...current, [label]: true }));
    const newlyUploadedPaths: string[] = [];

    // Na substituição mostramos o arquivo novo imediatamente, mas mantemos o
    // preview local e a mesma geometria. Na exclusão mantemos o card antigo
    // até a confirmação para evitar sumir e reaparecer em caso de falha.
    if (selected.length > 0) {
      replaceFiles(replaceFilesForDocumentLabel(filesRef.current, label, selected));
    }

    try {
      if (!effectiveScopeId) {
        throw new Error("O perfil atual não está vinculado a uma Prefeitura.");
      }

      if (selected.length > 0) {
        setStatus(`Salvando "${selected[0].fileName}" no rascunho...`);
      } else {
        setStatus(`Removendo "${previous[0]?.fileName || label}" do rascunho...`);
      }

      const persistedSelected = await Promise.all(
        selected.map(async (item) => {
          if (item.storagePath) return item;

          if (!item.file) {
            throw new Error(`O arquivo "${item.fileName}" precisa ser selecionado novamente.`);
          }

          const uploaded = await uploadFileToStorage({
            bucket: "process-documents",
            tenantId: effectiveScopeId,
            userId: session.id,
            file: item.file,
            folder: draftStorageFolder,
          });
          newlyUploadedPaths.push(uploaded.path);

          return {
            ...item,
            storagePath: uploaded.path,
            fileHash: uploaded.fileHash,
            fileSizeBytes: item.file.size,
            // Não troca o preview já renderizado por outro URL durante a
            // persistência: isso eliminou reload visual e mudança de altura.
            previewUrl: item.previewUrl || uploaded.publicUrl,
          };
        }),
      );

      // Sempre mescla com o estado mais recente. Nunca usa a closure antiga de
      // "files", que podia apagar um upload concluído em outro card.
      const persistedFiles = replaceFilesForDocumentLabel(
        filesRef.current,
        label,
        persistedSelected,
      );
      const saved = remotePreProtocolNumber
        ? true
        : saveProtocolDraft(session.id, effectiveScopeId, {
            draftNumber,
            entryMode: draftEntryMode,
            form,
            files: toStoredUploadedFiles(persistedFiles),
            updatedAt: new Date().toISOString(),
          });

      if (!saved) {
        throw new Error("Não foi possível atualizar o rascunho neste navegador.");
      }

      const retainedPaths = new Set(
        persistedSelected.map((item) => item.storagePath).filter(Boolean) as string[],
      );
      const removedStoredFiles = previous.filter(
        (item) => item.storagePath && !retainedPaths.has(item.storagePath),
      );

      replaceFiles(persistedFiles);

      // Em um pré-protocolo remoto o banco ainda aponta para o arquivo anterior
      // até o usuário confirmar "Salvar alterações". Mantemos esse objeto no R2
      // até a gravação oficial para nunca deixar o rascunho com referência quebrada.
      if (!remotePreProtocolNumber) {
        await Promise.allSettled(
          removedStoredFiles.map((removed) =>
            deleteFileFromStorage({
              bucket: "process-documents",
              objectKey: removed.storagePath!,
            }),
          ),
        );
      }

      if (remotePreProtocolNumber) {
        feedback.complete("Alteração preparada","Salve as alterações para confirmar no pré-protocolo.");
        setStatus(
          persistedSelected.length > 0
            ? `Documento "${persistedSelected[0].fileName}" preparado. Clique em "Salvar alterações do rascunho" para atualizar o pré-protocolo.`
            : `Documento removido da edição. Clique em "Salvar alterações do rascunho" para confirmar.`,
        );
      } else if (persistedSelected.length > 0) {
        feedback.success("Rascunho atualizado neste navegador","Arquivo preservado no armazenamento.");
        setStatus(
          `${persistedSelected.length} arquivo(s) nesta categoria. Rascunho atualizado com sucesso.`,
        );
      } else {
        setStatus("Documento excluído do rascunho com sucesso.");
        feedback.success("Documento removido do rascunho");
      }
    } catch (error) {
      // Rollback visual em uma única troca estável. O arquivo anterior não é
      // removido do R2 antes de o novo estado estar confirmado.
      replaceFiles(
        replaceFilesForDocumentLabel(filesRef.current, label, previous),
      );

      await Promise.allSettled(
        newlyUploadedPaths.map((objectKey) =>
          deleteFileFromStorage({
            bucket: "process-documents",
            objectKey,
          }),
        ),
      );

      const message =
        error instanceof Error ? error.message : "Não foi possível atualizar o documento.";
      setStatus(`Não foi possível substituir/excluir o documento: ${message}. O arquivo anterior foi mantido.`);
      feedback.error("Alteração do documento não confirmada","O arquivo anterior foi mantido.");
    } finally {
      feedback.dismiss();
      uploadBusyRef.current = false;
      setUploadingLabels((current) => {
        const next = { ...current };
        delete next[label];
        return next;
      });
    }
  };

  const handleSaveDraft = async () => {
    if (savingDraft || submitting) return;
    if (uploadBusyRef.current) {
      setStatus("Aguarde o documento atual terminar de ser salvo antes de salvar o rascunho.");
      return;
    }

    const feedback=beginActionFeedback("Salvando rascunho e documentos…");
    setSavingDraft(true);
    setStatus("Salvando rascunho e preservando os documentos...");
    try {
      const persisted = await persistDraft();
      setLocalDraftSaved(true);
      const persistedCount = Object.values(persisted).reduce(
        (total, items) => total + items.filter((item) => Boolean(item.storagePath)).length,
        0,
      );
      setStatus(
        persistedCount > 0
          ? `Rascunho salvo com sucesso. ${persistedCount} documento(s) ficaram preservados.`
          : "Rascunho salvo com sucesso.",
      );
      feedback.success("Rascunho salvo neste navegador",persistedCount>0?persistedCount+" documento(s) preservado(s).":"Você pode continuar o preenchimento.");
      // Mantém exatamente a mesma tela, posição de rolagem e campos após
      // salvar. Apenas registra o identificador do rascunho na URL sem disparar
      // uma navegação/remontagem da página.
      if (!resumeDraftNumber && typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("rascunho", draftNumber);
        window.history.replaceState(window.history.state, "", url);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Não foi possível salvar o rascunho completo.";
      saveProtocolDraft(session.id, effectiveScopeId, {
        draftNumber,
        entryMode: draftEntryMode,
        form,
        files: toStoredUploadedFiles(filesRef.current),
        updatedAt: new Date().toISOString(),
      });
      setStatus(`O rascunho dos dados foi mantido, mas os documentos ainda não ficaram preservados: ${message}`);
      feedback.warning("Salvamento incompleto","Os dados do rascunho foram mantidos. Confira os documentos pendentes.");
    } finally {
      feedback.dismiss();
      setSavingDraft(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();

    if (submissionInFlight.current || submitting || savingDraft) return;
    if (remotePreProtocolNumber && !remoteDraftWritable) {
      setStatus("A edição permanece bloqueada enquanto o pré-protocolo não for confirmado como pendente pelo banco. Consulte o acompanhamento do processo.");
      return;
    }
    const remoteDraftAction = remotePreProtocolNumber
      ? remoteDraftActionRef.current
      : "payment";

    if (uploadBusyRef.current) {
      setStatus(
        isHabiteSeMode
          ? "Aguarde o documento atual terminar de ser salvo antes de protocolar o Habite-se."
          : "Aguarde o documento atual terminar de ser salvo antes de protocolar o projeto.",
      );
      return;
    }

    if (
      planEntitlements.maxProcesses != null &&
      activeProcessCount >= planEntitlements.maxProcesses
    ) {
      setStatus(
        `Limite do plano atingido: ${activeProcessCount}/${planEntitlements.maxProcesses} processos ativos. Solicite upgrade antes de abrir outro protocolo.`,
      );
      return;
    }

    const pendingUploadBytes = Object.values(filesRef.current)
      .flat()
      .reduce((total, item) => total + Number(item.file?.size || 0), 0);
    if (planEntitlements.maxStorageGb != null) {
      const maxStorageBytes = planEntitlements.maxStorageGb * 1024 * 1024 * 1024;
      if (knownStorageBytes + pendingUploadBytes > maxStorageBytes) {
        setStatus(
          `O envio ultrapassa o limite de armazenamento do plano (${planEntitlements.maxStorageGb} GB). Remova arquivos ou solicite upgrade.`,
        );
        return;
      }
    }
    setStatus("");

    if (!effectiveScopeId) {
      setStatus("O perfil atual não está vinculado a uma Prefeitura.");
      return;
    }

    // Expose validation only after an attempted submission. Never create a
    // guide or send an incomplete intake to the backend.
    if (!remotePreProtocolNumber && fieldIssues.length > 0) {
      setValidationAttempted(true);
      validationFeedback("Confira os campos obrigatórios indicados.");
      focusIssue(protocolFieldId(fieldIssues[0].field));
      return;
    }
    if (!isHabiteSeMode && isOccupancyPermitProcessType(form.tipo)) {
      setStatus("Habite-se é um protocolo independente. Use a opção Solicitar Habite-se para abrir esse serviço corretamente.");
      return;
    }
    if ((!remotePreProtocolNumber || remoteDraftAction === "payment") && missingRequired.length > 0) {
      setValidationAttempted(true);
      validationFeedback("Confira os documentos obrigatórios que ainda faltam.");
      focusIssue(protocolDocumentId(missingRequired[0].label));
      return;
    }

    setValidationAttempted(false);
    const detachedUploads = documentItems.filter((item) => {
      const selected = findFilesForLabel(item.label);
      return selected.length > 0 && selected.some((file) => !file.file && !file.storagePath);
    });

    if (detachedUploads.length > 0) {
      setStatus(
        `Alguns anexos pertencem a um rascunho antigo e ainda não estão no armazenamento permanente: ${detachedUploads.map((item) => item.label).join(", ")}. Selecione esses arquivos uma única vez e salve o rascunho novamente.`,
      );
      focusIssue(protocolDocumentId(detachedUploads[0].label));
      return;
    }

    let documents = documentItems.flatMap((item) =>
      findFilesForLabel(item.label).map((file) => ({
        uploadItemId: file.id,
        id: `doc-${crypto.randomUUID()}`,
        label: item.label,
        required: item.required,
        uploaded: true,
        signed: normalizeLabel(item.label).includes("projeto arquitetonico"),
        version: 1,
        source: "profissional" as const,
        fileName: file.fileName,
        mimeType: file.mimeType,
        sizeLabel: file.sizeLabel,
        fileSizeBytes: file.file?.size ?? file.fileSizeBytes,
        filePath: file.storagePath,
        fileHash: file.fileHash,
        previewUrl: file.storagePath ? undefined : file.previewUrl,
      })),
    );

    const feedback=beginActionFeedback(remoteDraftAction==="save"?"Salvando alterações do pré-protocolo…":"Validando pré-protocolo e documentos…");
    submissionInFlight.current = true;
    setDuplicateReference(null);
    setSubmitting(true);
    if (session.role === "profissional_externo" && !remotePreProtocolNumber) {
      try {
        await registerRemoteExternalAccount({
          tenantId: effectiveScopeId,
          fullName: form.profissional.trim(),
          email: form.email.trim(),
          cpfCnpj: form.profissionalDocumento.trim(),
          phone: form.telefone.trim(),
          professionalType: form.tipoProfissional.trim(),
          registrationNumber: form.registro.trim(),
          companyName: form.empresaProfissional.trim(),
          title: form.tipoProfissional.trim() || session.title || "Profissional externo",
          bio: profile?.bio || "",
        });
      } catch (accessError) {
        const message =
          accessError instanceof Error
            ? accessError.message
            : "Não foi possível validar o vínculo profissional com a Prefeitura.";
        setStatus(`Não foi possível validar seu acesso para protocolar: ${message}`);
        feedback.error("Acesso ao protocolo não confirmado");
        submissionInFlight.current = false;
      setSubmitting(false);
        return;
      }
    }

    const uploadedObjectKeys: string[] = [];
    // Persist each verified R2 identity before the transaction. A lost HTTP
    // response or a partial upload must not cause a second upload or guide.
    const preserveDocumentIdentity = (itemId: string, identity: {
      filePath: string; fileHash: string; fileSizeBytes: number;
    }) => {
      const next = Object.fromEntries(Object.entries(filesRef.current).map(([label, items]) => [
        label, items.map(item => item.id === itemId ? {...item, storagePath: identity.filePath,
          fileHash: identity.fileHash, fileSizeBytes: identity.fileSizeBytes} : item),
      ]));
      replaceFiles(next);
      if (!remotePreProtocolNumber) {
        saveProtocolDraft(session.id, effectiveScopeId, {
          draftNumber, entryMode: draftEntryMode, form,
          files: toStoredUploadedFiles(next), updatedAt: new Date().toISOString(),
        });
        setLocalDraftSaved(true);
      }
    };

    let remoteSeed:
      | {
          processId: string;
          protocol: string;
          preProtocol: string;
          guideNumber: string;
          dueDate: string;
          amount: number;
          issuedAt: string;
          expiresAt: string;
        }
      | undefined;

    if (hasBackendEnv) {
      try {
        documents = await Promise.all(
          documents.map(async (document) => {
            if (document.filePath) {
              if (/^[a-f0-9]{64}$/i.test(document.fileHash || "") && Number(document.fileSizeBytes) > 0) return document;
              const verified = await verifyRecoverableProcessFile({objectKey: document.filePath});
              const identity = {filePath: document.filePath, ...verified};
              preserveDocumentIdentity(document.uploadItemId, identity);
              return {...document, ...identity};
            }

            const originalFile = findFilesForLabel(document.label).find(
              (item) => item.id === document.uploadItemId && item.file,
            )?.file;

            if (!originalFile) return document;

            const uploaded = await uploadFileToStorage({
              bucket: "process-documents",
              tenantId: effectiveScopeId,
              userId: session.id,
              file: originalFile,
              folder: draftStorageFolder,
            });

            uploadedObjectKeys.push(uploaded.path);
            if (!uploaded.fileHash) throw new Error("O armazenamento não confirmou a identidade do documento.");
            preserveDocumentIdentity(document.uploadItemId, {filePath: uploaded.path, fileHash: uploaded.fileHash, fileSizeBytes: originalFile.size});
            return {
              ...document,
              filePath: uploaded.path,
              fileHash: uploaded.fileHash,
              fileSizeBytes: originalFile.size,
              previewUrl: uploaded.publicUrl,
            };
          }),
        );

        const documentsWithoutStorage = documents.filter((document) => !document.filePath);
        if (documentsWithoutStorage.length > 0) {
          throw new Error(
            `Falha ao persistir no armazenamento: ${documentsWithoutStorage.map((document) => document.label).join(", ")}.`,
          );
        }

        const remoteProcess = await createRemoteExternalProcessV2({
          tenantId: effectiveScopeId,
          createdBy: session.id,
          title: isHabiteSeMode
            ? (form.titulo.trim() || `${effectiveProcessType} - ${form.endereco.trim()}`)
            : form.titulo,
          type: effectiveProcessType,
          address: form.endereco,
          ownerName: form.proprietario,
          ownerDocument: form.documento,
          ownerIdentityDocument: form.proprietarioRg,
          ownerPhone: form.proprietarioTelefone,
          ownerEmail: form.proprietarioEmail,
          technicalLead: form.profissional,
          professionalDocument: form.profissionalDocumento,
          professionalRegistration: form.registro,
          professionalType: form.tipoProfissional,
          professionalPhone: form.telefone,
          professionalEmail: form.email,
          professionalCompany: form.empresaProfissional,
          tags: isHabiteSeMode
            ? ["habite-se", form.modalidadeHabiteSe, form.uso || "sem classificacao", tenantSettings?.secretariaResponsavel || "urbanismo"]
            : [form.uso || "sem classificacao", tenantSettings?.secretariaResponsavel || "urbanismo"],
          notes: isHabiteSeMode
            ? [
                "PROCESSO DE HABITE-SE INDEPENDENTE",
                `Processo de aprovação de origem: ${form.processoAprovacao.trim()}`,
                `Alvará de origem: ${form.numeroAlvara.trim()}`,
                `Modalidade: ${form.modalidadeHabiteSe === "parcial" ? "Habite-se parcial" : "Habite-se integral"}`,
                form.dataConclusaoObra.trim() ? `Conclusão informada: ${form.dataConclusaoObra.trim()}` : "",
                form.observacoes.trim(),
              ].filter(Boolean).join(" | ")
            : [
                form.observacoes,
                form.responsabilidadeProjeto ? "Responsabilidade projeto " + technicalResponsibilityLabel(form.conselhoProfissional || inferProfessionalCouncil(form.tipoProfissional)) + ": " + form.responsabilidadeProjeto : "",
                form.responsabilidadeExecucao ? "Responsabilidade execução: " + form.responsabilidadeExecucao : "",
                form.execucaoMesmoResponsavel === false ? "Responsável execução: " + form.execucaoNome + " / " + form.execucaoRegistro : "",
                form.protocolanteMesmoResponsavel === false ? "Protocolante: " + form.protocolanteNome : "",
              ].filter(Boolean).join(" | "),
          property: {
            registration: form.matricula,
            iptu: form.iptu,
            lot: form.lote,
            block: form.quadra,
            area: Number(String(form.area || 0).replace(",", ".")),
            usage: form.uso,
            buildingType: form.tipoEdificacao,
            workType: isHabiteSeMode ? "Conclusão da obra" : form.tipoObra,
            constructionStandard: isHabiteSeMode ? "" : form.padraoConstrutivo,
          },
          documents,
          guidePrefix: tenantSettings?.guiaPrefixo || "DAM",
          protocolPrefix: tenantSettings?.protocoloPrefixo || "PM",
          requestedProtocolNumber: remotePreProtocolNumber || null,
          clientDraftNumber: remotePreProtocolNumber ? null : draftNumber,
          draftForm: form as unknown as Record<string, unknown>,
          remote: {
            processId: "",
            protocol: "",
            guideNumber: "",
            amount: tenantSettings?.taxaProtocolo ?? 35.24,
            dueDate: "",
          },
        });

        if (remoteProcess.duplicate_in_progress) {
          const reference = remoteProcess.is_official ? remoteProcess.protocol_number : (remoteProcess.pre_protocol_number || remoteProcess.protocol_number);
          // Keep the new local copy with all uploads; never overwrite the existing
          // application with a different browser draft automatically.
          saveProtocolDraft(session.id, effectiveScopeId, {draftNumber, entryMode: draftEntryMode, linkedPreProtocol: remoteProcess.is_official ? undefined : reference, form, files: toStoredUploadedFiles(filesRef.current), updatedAt: new Date().toISOString()});
          setLocalDraftSaved(true);
          setDuplicateReference({reference, official: Boolean(remoteProcess.is_official)});
          feedback.warning("Já existe um processo em andamento","Nenhuma segunda guia foi criada. Confira a referência na tela.");
          setStatus("");
          submissionInFlight.current = false;
          setSubmitting(false);
          return;
        }
        if (!remoteProcess.draft_updated || Number(remoteProcess.documents_confirmed) !== documents.length) {
          throw new Error("O banco não confirmou todos os anexos na mesma transação. Seu rascunho foi preservado; tente novamente após a atualização.");
        }

        const issuedAt =
          remoteProcess.guide_created_at ||
          (remotePreProtocolNumber
            ? undefined
            : new Date().toISOString());

        remoteSeed = {
          processId: remoteProcess.process_id,
          protocol: remoteProcess.protocol_number,
          preProtocol:
            remoteProcess.pre_protocol_number || remoteProcess.protocol_number,
          guideNumber: remoteProcess.guide_number,
          dueDate: new Date(remoteProcess.due_date).toLocaleDateString("pt-BR"),
          amount: Number(remoteProcess.amount ?? 35.24),
          issuedAt: issuedAt || "",
          expiresAt: "",
        };
      } catch (remoteError) {
        const message =
          remoteError instanceof Error
            ? remoteError.message
            : "Não foi possível gravar o pré-protocolo no banco oficial.";
        feedback.error("Pré-protocolo não confirmado","Seu rascunho foi preservado; confira o motivo antes de repetir.");
        console.error("[ProtocolarProjeto] Falha na persistência remota", remoteError);

        if (uploadedObjectKeys.length > 0) {
          console.warn("[ProtocolarProjeto] Uploads preservados no R2 para recuperação segura.", {
            count: uploadedObjectKeys.length,
          });
        }

        setStatus(
          uploadedObjectKeys.length > 0
            ? `Não foi possível concluir o pré-protocolo: ${message}. Os arquivos enviados foram preservados no armazenamento e poderão ser recuperados sem novo upload.`
            : `Não foi possível concluir o pré-protocolo: ${message.replace(/\s*\|\s*[A-Z0-9]{5}$/, "")}. O rascunho permanece preservado; não é necessário começar novamente.`,
        );
        submissionInFlight.current = false;
      setSubmitting(false);
        return;
      }
    } else {
      setStatus("O banco oficial está indisponível. O pré-protocolo não foi criado para evitar divergência de dados.");
      feedback.error("Banco institucional indisponível");
      submissionInFlight.current = false;
      setSubmitting(false);
      return;
    }

    if (!remoteSeed) {
      setStatus("O pré-protocolo não recebeu confirmação do banco oficial. Nenhuma guia foi emitida.");
      feedback.error("Pré-protocolo não confirmado");
      submissionInFlight.current = false;
      setSubmitting(false);
      return;
    }

    feedback.success(remoteDraftAction==="save"?"Alterações do pré-protocolo salvas":"Pré-protocolo e guia inicial registrados","O pagamento deve seguir a situação exibida em Pagamentos.");
    if (resumeDraftNumber || localDraftSaved) {
      clearProtocolDraft(session.id, effectiveScopeId, session.tenantId, draftNumber);
    }

    try {
      await refreshRemoteStore();
    } catch (refreshError) {
      console.warn("[ProtocolarProjeto] Pré-protocolo criado, mas a atualização imediata da tela falhou.", refreshError);
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }

    if (remotePreProtocolNumber && remoteDraftAction === "save") {
      remoteDraftActionRef.current = "payment";
      setStatus(
        `Rascunho salvo com sucesso. A guia inicial permanece vinculada e você pode continuar editando ou prosseguir para o pagamento quando estiver pronto.`,
      );
      return;
    }

    remoteDraftActionRef.current = "payment";
    navigate(
      isCounterProtocol ? "/prefeitura/protocolos" : `/externo/pagamentos?preprotocolo=${encodeURIComponent(remoteSeed.preProtocol)}`,
      { replace: true },
    );
  };

  return (
    <PortalFrame
      eyebrow={isCounterProtocol ? "Atendimento presencial da Prefeitura" : isHabiteSeMode ? "Novo protocolo independente" : "Novo protocolo"}
      title={
        remotePreProtocolNumber
          ? (isHabiteSeMode ? "Editar rascunho do Habite-se" : "Editar rascunho do projeto")
          : (isCounterProtocol ? "Protocolar em balcão" : isHabiteSeMode ? "Solicitar Habite-se" : "Protocolar projeto")
      }
    >
      <PageShell>
        <form className="sig-page-shell space-y-5" onSubmit={handleSubmit} onInvalid={() => setValidationAttempted(true)}>
          {import.meta.env.VITE_SIGAPRO_NEON_ISOLATED === "true" ? (
            <div role="status" data-qa-protocol-sandbox="true" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold leading-6 text-amber-950 dark:border-[#d9ad65] dark:bg-[#553b10] dark:text-[#ffecb2]">
              HOMOLOGAÇÃO LOCAL — Os documentos anexados serão guardados somente neste computador, em ambiente isolado do repositório oficial.
              O pré-protocolo será registrado apenas no banco de testes SIGAPRO e a guia poderá ser visualizada como NÃO PAGÁVEL.
              Utilize documentos fictícios para os testes. Nenhum pagamento será cobrado ou confirmado.
            </div>
          ) : null}

          <section
            data-sigapro-protocol-intro="premium-v2"
            aria-label="Abertura de protocolo"
            className="relative flex min-w-0 flex-col gap-4 overflow-hidden rounded-[18px] border border-[#bad7e8] bg-[linear-gradient(112deg,#eaf5fc_0%,#f7fbfe_55%,#ffffff_100%)] px-4 py-4 shadow-[0_8px_22px_rgba(17,65,99,0.07)] sm:px-5 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3.5">
              <span data-protocol-intro-icon="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border border-[#b0d8ed] bg-[#d9edf9] text-[#12618c]">
                <FilePlus2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p data-protocol-intro-eyebrow="true" className="text-[10px] font-extrabold uppercase leading-4 tracking-[0.09em] text-[#436d88]">
                  {isCounterProtocol ? "Atendimento municipal" : isHabiteSeMode ? "Habite-se" : "Protocolo digital"}
                  <span className="mx-2 text-[#86a8bd]" aria-hidden="true">/</span>
                  {remotePreProtocolNumber ? "Rascunho em edição" : "Cadastro em andamento"}
                </p>
                <h1 data-protocol-intro-title="true" className="mt-1 text-[19px] font-bold leading-[1.3] tracking-[-0.025em] text-[#123d59] sm:text-[20px]">
                  {remotePreProtocolNumber
                    ? (isHabiteSeMode ? "Revisar rascunho do Habite-se" : "Revisar rascunho do projeto")
                    : isCounterProtocol ? "Novo protocolo no balcão"
                      : isHabiteSeMode ? "Solicitar Habite-se" : "Novo protocolo de projeto"}
                </h1>
                <p data-protocol-intro-description="true" className="mt-1.5 max-w-[680px] text-[12.5px] font-medium leading-[1.55] text-[#4b6c82]">
                  {remotePreProtocolNumber
                    ? "Confira e atualize as informações e os documentos antes de prosseguir."
                    : isCounterProtocol
                      ? "Identifique o requerente, confira a responsabilidade técnica e anexe os documentos exigidos."
                      : isHabiteSeMode
                        ? "Vincule o processo de aprovação, preencha os dados da obra e apresente os documentos exigidos."
                        : "Preencha os dados do projeto, reúna os anexos e confira as informações antes de enviar."}
                </p>
              </div>
            </div>
            <div data-protocol-intro-actions="true" className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 lg:justify-end">
              <Button type="button" variant="outline"
                className="h-9 rounded-[10px] border-[#bbd0df] bg-white px-3.5 text-xs font-semibold text-[#1e4e6c] shadow-sm hover:border-[#8fbbd3] hover:bg-[#f1f9fe] dark:border-[#879eb3] dark:bg-[#23394e] dark:text-[#edf4fb] dark:hover:bg-[#304b63]"
                disabled={savingDraft || submitting || hasPendingDocumentUpload}
                onClick={() => navigate(-1)}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Voltar
              </Button>
              <Button type="button" variant="outline"
                className="h-9 rounded-[10px] border-[#bbd0df] bg-white px-3.5 text-xs font-semibold text-[#1e4e6c] shadow-sm hover:border-[#8fbbd3] hover:bg-[#f1f9fe] dark:border-[#879eb3] dark:bg-[#23394e] dark:text-[#edf4fb] dark:hover:bg-[#304b63]"
                disabled={savingDraft || submitting || hasPendingDocumentUpload}
                onClick={() => navigate(isCounterProtocol ? "/prefeitura/protocolos" : "/externo/controle")}>
                <LogOut className="mr-1.5 h-4 w-4" />
                Sair do protocolo
              </Button>
            </div>
          </section>

          {isExternalFlow ? (
            <InternalTabs
              items={externalTabs.map(({ value, label, helper }) => ({ value, label, helper }))}
              value={activeTab.value}
              onChange={(value) => {
                const target = externalTabs.find((tab) => tab.value === value);
                if (target) navigate(target.route);
              }}
              className="mb-2 sig-service-navigation"
              persistInUrl={false}
              disabled={savingDraft || submitting || hasPendingDocumentUpload}
            />
          ) : null}

          <PageStatsRow className="xl:grid-cols-3">
            {statusCards.map((item, index) => (
              <StatCard
                key={item.label}
                label={item.label}
                value={item.value}
                description={
                  index === 0
                    ? "Progresso dos obrigatórios desta abertura"
                    : index === 1
                      ? "Arquivos enviados para compor o protocolo"
                      : showValidationIssues
                        ? "Itens ainda exigidos antes da confirmação"
                        : validationAttempted ? "Campos e anexos obrigatórios preenchidos" : "Preencha os dados e anexe os documentos"
                }
                icon={index === 0 ? CheckCircle2 : index === 1 ? UploadCloud : showValidationIssues ? AlertCircle : ClipboardList}
                tone={index === 0 ? "emerald" : index === 1 ? "blue" : showValidationIssues ? "amber" : "default"}
                valueClassName="text-xl md:text-2xl"
              />
            ))}
          </PageStatsRow>

          {showValidationIssues ? (
            <div role="alert" data-protocol-validation-feedback="true" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-400/10 dark:text-amber-100">
              <span>
                {fieldIssues.length > 0 ? <>Revise <strong>{fieldIssues.length} campo(s)</strong> obrigatório(s). </> : null}
                {missingRequired.length > 0 ? <>Faltam documentos obrigatórios: <strong>{missingRequired.length}</strong>. </> : null}
                O envio não foi concluído. Seus dados e anexos continuam no formulário.
                {isHabiteSeMode && remotePreProtocolNumber && missingRequired.length > 0 ? (
                  <> Enquanto faltarem os documentos obrigatórios, o pagamento não poderá transformar esta abertura em processo.</>
                ) : null}
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => {
                focusIssue(fieldIssues.length ? protocolFieldId(fieldIssues[0].field) : protocolDocumentId(missingRequired[0].label));
              }}>Corrigir primeira pendência</Button>
            </div>
          ) : null}
          {!isHabiteSeMode ? (
            <SectionCard
              title="1. Serviço municipal"
              description="Escolha a categoria do projeto ou acesse a numeração predial, que possui tramitação administrativa independente."
              icon={ClipboardList}
              contentClassName="space-y-5"
            >
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-service-category-catalog="true">
                {municipalServiceCategories.map((category) => {
                  const selected = selectedCategoryId === category.id;
                  const Icon = category.id === "projetos_alvaras" ? Building2
                    : category.id === "parcelamento_urbanizacao" ? MapPinned
                    : category.id === "certidoes_consultas" ? BadgeCheck
                    : category.id === "fiscalizacao" ? ClipboardList : Settings2;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      data-service-category={category.id}
                      aria-pressed={selected}
                      disabled={!category.available || serviceSelectionLocked}
                      onClick={() => selectProtocolCategory(category.id)}
                      className={`flex min-h-[122px] flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-colors duration-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:cursor-not-allowed ${selected
                        ? "border-sky-500 bg-sky-50 shadow-[0_10px_24px_rgba(14,116,144,0.08)] dark:border-sky-400 dark:bg-sky-400/10"
                        : "border-slate-200 bg-white hover:border-sky-300 dark:border-white/15 dark:bg-slate-900/60 dark:hover:border-sky-400/40"
                      } ${!category.available ? "opacity-65" : "disabled:opacity-75"}`}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <Icon className={`h-5 w-5 ${selected ? "text-sky-700 dark:text-sky-300" : "text-slate-500 dark:text-slate-300"}`} />
                        {!category.available
                          ? <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600 dark:bg-white/10 dark:text-slate-300">Em preparação</span>
                          : selected ? <CheckCircle2 className="h-4 w-4 text-sky-700 dark:text-sky-300" /> : null}
                      </span>
                      <span className="text-sm font-bold leading-5 text-slate-950 dark:text-white">{category.label}</span>
                      <span className="text-xs leading-5 text-slate-600 dark:text-slate-300">{category.description}</span>
                    </button>
                  );
                })}
                {!remotePreProtocolNumber&&<button
                  type="button"
                  data-service-category="numeracao_predial"
                  disabled={serviceSelectionLocked || uploadedDocumentCount > 0 || Boolean(resumeDraftNumber || localDraftSaved)}
                  onClick={()=>navigate(isCounterProtocol?"/prefeitura/servicos?novo=numeracao":"/externo/servicos?novo=numeracao")}
                  className="sig-predial-service-card flex min-h-[122px] flex-col items-start gap-2 rounded-2xl border border-border bg-card p-4 text-left transition-colors hover:border-sky-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:cursor-not-allowed disabled:opacity-65"
                ><span className="flex w-full items-center justify-between gap-2"><MapPinned className="h-5 w-5 text-primary"/><span className="sig-predial-service-label">Fluxo próprio</span></span><span className="text-sm font-bold leading-5 text-card-foreground">Numeração predial</span><span className="text-xs leading-5 text-muted-foreground">Requerimento, documentos e conferência cadastral, sem aprovação de projeto.</span></button>}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="sigapro-municipal-service">Serviço / atividade municipal *</Label>
                  <Select
                    value={currentService?.type ?? ""}
                    onValueChange={selectProtocolService}
                    disabled={!selectedCategoryId || serviceSelectionLocked || categoryServices.length === 0}
                  >
                    <SelectTrigger {...fieldProps("tipo")} className={`h-12 rounded-xl bg-white text-left dark:bg-slate-950 ${fieldProps("tipo").className}`}>
                      <SelectValue placeholder="Selecione o serviço da categoria" />
                    </SelectTrigger>
                    <SelectContent>
                      {categoryServices.map((service) => (
                        <SelectItem key={service.id} value={service.type}>{service.type}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-6 text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200">
                  {currentService
                    ? "Serviço definido. Os documentos exigidos seguem o checklist municipal deste tipo."
                    : form.tipo
                      ? "Tipo preservado de um rascunho anterior, sem conversão automática."
                      : "Escolha a categoria. Serviços em preparação não geram protocolo nem cobrança."}
                </div>
              </div>
              {remotePreProtocolNumber ? (
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium leading-5 text-amber-900 dark:border-amber-500/20 dark:bg-amber-400/10 dark:text-amber-200">
                  O serviço está vinculado à guia já emitida e não pode ser alterado. Os dados e documentos ainda podem ser corrigidos enquanto a guia estiver pendente.
                </p>
              ) : uploadedDocumentCount > 0 ? (
                <p role="note" className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-500/25 dark:bg-sky-400/10 dark:text-sky-100">
                  Você pode alterar o serviço deste rascunho. Todos os anexos serão mantidos; confira os novos documentos obrigatórios antes de prosseguir. A numeração predial é um fluxo independente.
                </p>
              ) : null}
            </SectionCard>
          ) : null}

          <SectionCard
            title="Resumo do protocolo"
            description="Visão consolidada do que será protocolado antes do envio final."
            icon={FilePlus2}
            contentClassName="grid gap-3 md:grid-cols-2 xl:grid-cols-3"
          >
            {protocolSummary.map((item) => (
              <SoftInfoCard key={item.label} label={item.label} value={item.value} />
            ))}
          </SectionCard>

          {isCounterProtocol ? (
            <div role="note" data-counter-employee-profile="true"
              className="flex flex-col gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 shadow-sm dark:border-sky-400/25 dark:bg-sky-400/10 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-sky-800 dark:text-sky-200">Servidor que realiza o atendimento em balcão</p>
                <p className="font-semibold text-slate-950 dark:text-white">{profileFullName || session.name} · {session.title || "Cargo / função não cadastrado"}</p>
                <p className="text-xs text-slate-700 dark:text-slate-200">{session.department || "Protocolo"} · Conta institucional autenticada</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">Os dados do servidor ficam no perfil funcional e não são copiados para o cadastro do responsável técnico.</p>
              </div>
              <Link to="/perfil" className="shrink-0 rounded-full border border-sky-300 bg-white px-4 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 dark:border-sky-400/30 dark:bg-slate-900 dark:text-sky-100">
                Meu perfil
              </Link>
            </div>
          ) : null}

          <SectionCard
            title={isCounterProtocol ? "Responsável técnico pelo projeto / obra" : "Dados do profissional responsável"}
            description={isCounterProtocol
              ? "Informe os dados do engenheiro, arquiteto ou técnico habilitado responsável pelo projeto ou obra. O servidor autenticado fica identificado separadamente no atendimento."
              : "Confira ou preencha os seus próprios dados. Eles identificam quem está protocolando e quem responde tecnicamente pelo projeto."}
            icon={UserSquare2}
            contentClassName="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            <div className="space-y-2">
              <Label htmlFor={protocolFieldId("profissional")}>Nome completo *</Label>
              <Input {...fieldProps("profissional")} value={form.profissional} onChange={(event) => setField("profissional", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={protocolFieldId("profissionalDocumento")}>CPF ou CNPJ *</Label>
              <Input {...fieldProps("profissionalDocumento")} value={form.profissionalDocumento} onChange={(event) => setField("profissionalDocumento", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={protocolFieldId("tipoProfissional")}>Atividade profissional{isCounterProtocol ? " *" : ""}</Label>
              <Select value={form.tipoProfissional || ""} onValueChange={(value)=>setForm((current)=>({
                ...current,tipoProfissional:value,conselhoProfissional:inferProfessionalCouncil(value)||current.conselhoProfissional
              }))}>
                <SelectTrigger {...fieldProps("tipoProfissional")} className={`bg-white dark:bg-slate-950 ${fieldProps("tipoProfissional").className}`}><SelectValue placeholder="Engenheiro, arquiteto ou técnico" /></SelectTrigger>
                <SelectContent>
                  {form.tipoProfissional && !professionalActivityOptions.some((x)=>x===form.tipoProfissional) ? <SelectItem value={form.tipoProfissional}>{form.tipoProfissional}</SelectItem> : null}
                  {professionalActivityOptions.map((role)=><SelectItem key={role} value={role}>{role}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Conselho profissional</Label>
              <Select value={form.conselhoProfissional || inferProfessionalCouncil(form.tipoProfissional) || ""} onValueChange={(v)=>setField("conselhoProfissional",v)}>
                <SelectTrigger className="bg-white dark:bg-slate-950"><SelectValue placeholder="CREA, CAU ou CFT/CRT" /></SelectTrigger>
                <SelectContent>{professionalCouncilOptions.map((o)=><SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={protocolFieldId("registro")}>Registro profissional{tenantSettings?.registroProfissionalObrigatorio ? " *" : ""}</Label>
              <Input {...fieldProps("registro")} value={form.registro} onChange={(event) => setField("registro", event.target.value)} placeholder="Número CREA, CAU ou CFT/CRT" />
            </div>
            <div className="space-y-2">
              <Label>Inscrição municipal do profissional</Label>
              <Input value={form.inscricaoMunicipalProfissional || ""} onChange={(e)=>setField("inscricaoMunicipalProfissional",e.target.value)} placeholder="Se exigida pela Prefeitura" />
            </div>
            <div className="space-y-2">
              <Label>Telefone</Label>
              <Input value={form.telefone} onChange={(event) => setField("telefone", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={protocolFieldId("email")}>E-mail *</Label>
              <Input {...fieldProps("email")} type="email" value={form.email} onChange={(event) => setField("email", event.target.value)} />
            </div>
            <div className="space-y-2 md:col-span-2 xl:col-span-3">
              <Label>Empresa / escritório</Label>
              <Input value={form.empresaProfissional} onChange={(event) => setField("empresaProfissional", event.target.value)} />
            </div>
          </SectionCard>

          <ProtocolTechnicalResponsibility
            counterMode={isCounterProtocol}
            clerkName={session.name}
            form={form}
            setField={setField}
            invalidFields={validationAttempted ? fieldIssues.map(issue => issue.field) : []}
            setToggle={(key,value)=>setForm((current)=>({...current,[key]:value}))}
          />

          <SectionCard
            title="Dados do proprietário"
            description="Cadastro cadastral do titular usado na conferência municipal. CPF/CNPJ identifica fiscalmente; RG/RNE é um documento de identidade separado."
            icon={UserSquare2}
            contentClassName="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            <div className="space-y-2">
              <Label htmlFor={protocolFieldId("proprietario")}>Nome do proprietário *</Label>
              <Input {...fieldProps("proprietario")} value={form.proprietario} onChange={(event) => setField("proprietario", event.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={protocolFieldId("documento")}>CPF ou CNPJ do proprietário *</Label>
              <Input
                {...fieldProps("documento")} value={form.documento}
                onChange={(event) => setField("documento", event.target.value)}
                placeholder="CPF para pessoa física ou CNPJ para pessoa jurídica"
                inputMode="numeric"
              />
            </div>
            <div className="space-y-2">
              <Label>RG / RNE / documento de identidade</Label>
              <Input
                value={form.proprietarioRg}
                onChange={(event) => setField("proprietarioRg", event.target.value)}
                placeholder="Ex.: RG 12.345.678-9"
              />
            </div>
            <div className="space-y-2">
              <Label>Telefone do proprietário</Label>
              <Input
                value={form.proprietarioTelefone}
                onChange={(event) => setField("proprietarioTelefone", event.target.value)}
                placeholder="(11) 99999-9999"
              />
            </div>
            <div className="space-y-2 md:col-span-2 xl:col-span-2">
              <Label>E-mail do proprietário</Label>
              <Input
                type="email"
                value={form.proprietarioEmail}
                onChange={(event) => setField("proprietarioEmail", event.target.value)}
                placeholder="titular@exemplo.com"
              />
            </div>
            <div className="md:col-span-2 xl:col-span-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-900/40" data-owner-billing-address="true">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="font-semibold text-sm">Endereço de correspondência do titular</p><p className="mt-1 text-xs text-muted-foreground">Cadastre uma única vez para receber o boleto preenchido. O Pix não exige endereço. Não confunda com o endereço da obra.</p></div>
                {completeAccountAddress&&profile&&<Button type="button" variant="outline" size="sm" onClick={()=>setForm(current=>({...current,proprietarioEmail:current.proprietarioEmail||profile.email,proprietarioEnderecoCobranca:profile.addressLine,proprietarioNumeroCobranca:profile.addressNumber,proprietarioCepCobranca:formatCep(profile.zipCode),proprietarioBairroCobranca:profile.neighborhood,proprietarioCidadeCobranca:profile.city,proprietarioUfCobranca:profile.state}))}>Usar meu endereço cadastrado</Button>}
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1"><Label htmlFor="proprietarioCepCobranca">CEP</Label><div className="flex gap-2"><Input id="proprietarioCepCobranca" inputMode="numeric" value={form.proprietarioCepCobranca||""} maxLength={9} placeholder="00000-000" onChange={e=>{billingCepLookup.reset();setField("proprietarioCepCobranca",formatCep(e.target.value));}}/><Button type="button" variant="outline" disabled={billingCepLookup.busy||String(form.proprietarioCepCobranca||"").replace(/\D/g,"").length!==8} onClick={findOwnerCep}>{billingCepLookup.busy?"Consultando…":"Buscar CEP"}</Button></div>{billingCepLookup.message&&<p role="status" className="text-xs text-muted-foreground">{billingCepLookup.message}</p>}</div>
                {([
                  ["proprietarioEnderecoCobranca","Rua ou avenida",100],["proprietarioNumeroCobranca","Número",10],
                  ["proprietarioBairroCobranca","Bairro",55],["proprietarioCidadeCobranca","Cidade",40],["proprietarioUfCobranca","UF",2],
                ] as const).map(([field,label,max])=><div key={field} className="space-y-1"><Label htmlFor={field}>{label}</Label><Input id={field} value={form[field]||""} maxLength={max} onChange={e=>setField(field,field==="proprietarioUfCobranca"?e.target.value.toUpperCase():e.target.value)}/></div>)}
              </div>
            </div>
          </SectionCard>

          {isHabiteSeMode ? (
            <SectionCard
              title="Vínculo com a aprovação anterior"
              description="O Habite-se nasce com protocolo próprio, mas deve apontar claramente para o processo e o Alvará que autorizaram a obra."
              icon={FileStack}
              contentClassName="space-y-5"
            >
              <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 text-sm leading-6 text-sky-950 dark:border-sky-400/25 dark:bg-sky-400/10 dark:text-sky-100">
                Este pedido não continua o processo de aprovação. O sistema criará um novo protocolo de Habite-se, com checklist, análise, exigências, histórico e decisão próprios.
              </div>
              <div
                data-habite-se-source-process-picker="true"
                className="rounded-[20px] border border-sky-200 bg-[linear-gradient(135deg,#f8fcff_0%,#eef8ff_100%)] p-4 shadow-[0_10px_26px_rgba(14,116,144,0.08)] dark:border-sky-500/30 dark:bg-[linear-gradient(135deg,#10283c_0%,#0b1f31_100%)]"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-sky-700 dark:text-sky-300" />
                      <Label className="font-bold text-slate-950 dark:text-white">
                        Puxar processo já aprovado no SIGAPRO
                      </Label>
                    </div>
                    <Select
                      value={sourceProcessId}
                      onValueChange={(value) => void linkHabiteSeSourceProcess(value)}
                      disabled={sourceProcessLoading}
                    >
                      <SelectTrigger className="h-11 bg-white dark:bg-slate-950">
                        <SelectValue placeholder={
                          habiteSeSourceProcesses.length > 0
                            ? "Selecione um processo com Alvará emitido"
                            : "Nenhum processo próprio disponível"
                        } />
                      </SelectTrigger>
                      <SelectContent>
                        {habiteSeSourceProcesses.map((process) => (
                          <SelectItem key={process.id} value={process.id}>
                            {formatOfficialProcessNumber(process.protocol)} — {process.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                      Ao selecionar, o SIGAPRO confere o Alvará oficial e preenche automaticamente processo de origem, Alvará, proprietário, imóvel, área e responsável técnico.
                    </p>
                  </div>
                  <div className="flex min-h-11 min-w-[220px] items-center rounded-xl border border-sky-100 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-sky-500/20 dark:bg-slate-950 dark:text-slate-200">
                    {sourceProcessLoading ? (
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                        Conferindo Alvará...
                      </span>
                    ) : sourcePermitLabel ? (
                      <span className="inline-flex items-center gap-2">
                        <Link2 className="h-4 w-4 text-emerald-600" />
                        {sourcePermitLabel}
                      </span>
                    ) : (
                      <span>Vínculo opcional, com validação oficial</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor={protocolFieldId("processoAprovacao")}>Processo de aprovação / regularização de origem *</Label>
                  <Input
                    {...fieldProps("processoAprovacao")} value={form.processoAprovacao}
                    onChange={(event) => setField("processoAprovacao", event.target.value)}
                    placeholder="Ex.: Processo nº 11150/2026"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={protocolFieldId("numeroAlvara")}>Número do Alvará de origem *</Label>
                  <Input
                    {...fieldProps("numeroAlvara")} value={form.numeroAlvara}
                    onChange={(event) => setField("numeroAlvara", event.target.value)}
                    placeholder="Informe o número do Alvará"
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Modalidade do pedido</Label>
                  <Select
                    value={form.modalidadeHabiteSe}
                    onValueChange={(value) =>
                      setField("modalidadeHabiteSe", value as ProtocolDraftForm["modalidadeHabiteSe"])
                    }
                  >
                    <SelectTrigger className="bg-white dark:bg-slate-950">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="integral">Habite-se integral</SelectItem>
                      <SelectItem value="parcial">Habite-se parcial</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Data de conclusão informada</Label>
                  <Input
                    type="date"
                    value={form.dataConclusaoObra}
                    onChange={(event) => setField("dataConclusaoObra", event.target.value)}
                  />
                </div>
              </div>
            </SectionCard>
          ) : null}

          <SectionCard
            title={isHabiteSeMode ? "Dados da edificação concluída" : "Dados do projeto e do imóvel"}
            description={isHabiteSeMode
              ? "Registre o imóvel e a área efetivamente concluída que serão objeto da análise do Habite-se."
              : "Preencha os dados essenciais para vincular o protocolo ao responsável, ao proprietário e ao imóvel."}
            icon={Landmark}
            contentClassName="space-y-5"
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor={protocolFieldId("titulo")}>Título do projeto{!isHabiteSeMode ? " *" : ""}</Label>
                <Input {...fieldProps("titulo")} value={form.titulo} onChange={(event) => setField("titulo", event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Tipo de processo</Label>
                {isHabiteSeMode ? (
                  <>
                    <Input value={effectiveProcessType} readOnly className="bg-slate-50 font-semibold dark:bg-slate-900" />
                    <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                      Tipo bloqueado para impedir que o Habite-se seja confundido com aprovação de projeto.
                    </p>
                  </>
                ) : (
                  <>
                    <Input
                      value={form.tipo}
                      readOnly
                      placeholder="Escolha a categoria e o serviço acima"
                      className="bg-slate-50 font-semibold dark:bg-slate-900"
                      aria-label="Tipo do processo escolhido no catálogo municipal"
                    />
                  </>
                )}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor={protocolFieldId("tipoObra")}>{isHabiteSeMode ? "Finalidade do protocolo" : "Natureza da obra *"}</Label>
                {isHabiteSeMode ? (
                  <Input value="Conclusão da obra / Habite-se" readOnly className="bg-slate-50 font-semibold dark:bg-slate-900" />
                ) : (
                  <Select value={form.tipoObra} onValueChange={(value) => setField("tipoObra", value)}>
                    <SelectTrigger {...fieldProps("tipoObra")} className={`bg-white dark:bg-slate-950 ${fieldProps("tipoObra").className}`}>
                      <SelectValue placeholder="Selecione: construção nova, reforma, ampliação..." />
                    </SelectTrigger>
                    <SelectContent>
                      {workTypeCatalog.map((type) => (
                        <SelectItem key={type} value={type}>{type}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                  {isHabiteSeMode
                    ? "Este processo trata exclusivamente da conclusão/ocupação da obra e não reabre a aprovação do projeto."
                    : "Esta informação acompanha o processo desde o protocolo e será conferida na Análise Urbanística."}
                </p>
              </div>
              <div className="space-y-2">
                <Label>Uso da edificação</Label>
                <Input
                  value={form.uso}
                  onChange={(event) => setField("uso", event.target.value)}
                  placeholder="Ex.: Residencial, Comercial, Industrial"
                />
                <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                  Define a finalidade de uso e continua sendo a referência do cálculo municipal.
                </p>
              </div>
              <div className="space-y-2">
                <Label>Tipo da edificação</Label>
                <Input
                  list="sigapro-building-types"
                  value={form.tipoEdificacao}
                  onChange={(event) => setField("tipoEdificacao", event.target.value)}
                  placeholder="Ex.: Casa térrea, Sobrado, Galpão"
                />
                <datalist id="sigapro-building-types">
                  {buildingTypeCatalog.map((type) => (
                    <option key={type} value={type} />
                  ))}
                </datalist>
                <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                  Classifica a tipologia física da edificação, separada do uso e da natureza da obra.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor={protocolFieldId("endereco")}>Endereço do imóvel *</Label>
              <Input {...fieldProps("endereco")} value={form.endereco} onChange={(event) => setField("endereco", event.target.value)} />
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor={protocolFieldId("iptu")}>IPTU *</Label>
                <Input {...fieldProps("iptu")} value={form.iptu} onChange={(event) => setField("iptu", event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor={protocolFieldId("matricula")}>Matrícula *</Label>
                <Input {...fieldProps("matricula")} value={form.matricula} onChange={(event) => setField("matricula", event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor={protocolFieldId("area")}>{isHabiteSeMode ? "Área concluída em m² *" : "Área em m²"}</Label>
                <Input {...fieldProps("area")} value={form.area} onChange={(event) => setField("area", event.target.value)} />
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label>Lote</Label>
                <Input value={form.lote} onChange={(event) => setField("lote", event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Quadra</Label>
                <Input value={form.quadra} onChange={(event) => setField("quadra", event.target.value)} />
              </div>
              <div className="space-y-2">
                {isHabiteSeMode ? (
                  <>
                    <Label>Modalidade</Label>
                    <Input
                      value={form.modalidadeHabiteSe === "parcial" ? "Habite-se parcial" : "Habite-se integral"}
                      readOnly
                      className="bg-slate-50 font-semibold dark:bg-slate-900"
                    />
                  </>
                ) : (
                  <>
                    <Label htmlFor="sigapro-construction-standard">Padrão construtivo</Label>
                    <Select
                      value={form.padraoConstrutivo || ""}
                      onValueChange={(value) => setField("padraoConstrutivo", value)}
                    >
                      <SelectTrigger id="sigapro-construction-standard" className="h-11 bg-white text-left dark:bg-slate-950">
                        <SelectValue placeholder="Selecione o padrão construtivo" />
                      </SelectTrigger>
                      <SelectContent>
                        {form.padraoConstrutivo && !["luxo", "primeira", "medio", "economico"].includes(form.padraoConstrutivo) ? (
                          <SelectItem value={form.padraoConstrutivo}>
                            {form.padraoConstrutivo} (rascunho anterior)
                          </SelectItem>
                        ) : null}
                        <SelectItem value="luxo">Luxo</SelectItem>
                        <SelectItem value="primeira">Primeira</SelectItem>
                        <SelectItem value="medio">Médio</SelectItem>
                        <SelectItem value="economico">Econômico</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                      Sem preenchimento automático. Escolha conforme o acabamento e a classificação adotada pela Prefeitura.
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Observações técnicas</Label>
              <Textarea rows={4} value={form.observacoes} onChange={(event) => setField("observacoes", event.target.value)} />
            </div>
          </SectionCard>

          <SectionCard
            title="Status do envio"
            description="Acompanhe o preenchimento e o envio de documentos obrigatórios."
            icon={ShieldCheck}
            contentClassName="space-y-4"
          >
            <div className="grid gap-3 md:grid-cols-3">
              {statusCards.map((item) => (
                <div key={item.label} className="rounded-2xl border border-slate-200/80 bg-slate-50 p-4 dark:border-white/12 dark:bg-white/[0.04]">
                  <p className="sig-label">{item.label}</p>
                  <p className="mt-2 text-xl font-semibold leading-8 text-slate-950 dark:text-white">{item.value}</p>
                </div>
              ))}
            </div>

            {showValidationIssues ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/12 dark:bg-white/[0.04]">
                <p className="sig-label">Pendências atuais · clique para corrigir</p>
                <div className="mt-3 space-y-2">
                  {fieldIssues.map(issue => (
                    <button type="button" key={issue.field} onClick={() => focusIssue(protocolFieldId(issue.field))}
                      className="flex w-full items-center gap-2 rounded-lg p-2 text-left text-sm font-medium text-amber-800 hover:bg-amber-50 focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-amber-200 dark:hover:bg-amber-400/10">
                      <AlertCircle className="h-4 w-4 shrink-0" />{issue.message}
                    </button>
                  ))}
                  {missingRequired.map((item) => (
                    <button type="button" key={item.label} onClick={() => focusIssue(protocolDocumentId(item.label))}
                        className="flex w-full items-center gap-2 rounded-lg p-2 text-left text-sm font-medium text-amber-800 hover:bg-amber-50 focus-visible:ring-2 focus-visible:ring-amber-500 dark:text-amber-200 dark:hover:bg-amber-400/10">
                        <AlertCircle className="h-4 w-4 shrink-0" />Anexo: {item.label}
                      </button>
                    ))}
                </div>
              </div>
            ) : null}
          </SectionCard>

          <SectionCard
            title="Upload de documentos"
            description="Adicione um ou vários arquivos por categoria. Cada documento mantém sua identificação individual."
            icon={UploadCloud}
            contentClassName="space-y-8"
          >
            <div className="rounded-2xl border border-slate-200 p-4 dark:border-white/12"><Label htmlFor="additional-technical-document">Adicionar categoria de projeto ou responsabilidade técnica</Label><div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><select id="additional-technical-document" className="min-w-0 w-full rounded-lg border bg-background px-3 py-2 text-sm text-foreground" value={technicalChoice} disabled={submitting||savingDraft||Boolean(remotePreProtocolNumber)&&!remoteDraftWritable} onChange={e=>setTechnicalChoice(e.target.value)}><option value="">Selecione uma disciplina técnica</option>{availableTechnicalLabels.filter(label=>!documentItems.some(item=>normalizeLabel(item.label)===normalizeLabel(label))).map(label=><option key={label} value={label}>{label}</option>)}</select><Button type="button" variant="outline" disabled={!technicalChoice||!technicalAttachmentLabels.some(label=>label===technicalChoice)||submitting||savingDraft||Boolean(remotePreProtocolNumber)&&!remoteDraftWritable} onClick={()=>{setAddedTechnicalLabels(old=>Array.from(new Set([...old,technicalChoice])));setTechnicalChoice("");}}>Adicionar categoria</Button></div><p className="mt-2 text-xs text-muted-foreground">Opcional: pranchas, projetos complementares de loteamento, ART/RRT/TRT e memoriais. Os requisitos municipais existentes não mudam.</p></div>
            {(Object.keys(groupedDocuments) as Array<keyof typeof groupedDocuments>).map((groupKey) => {
              const documents = groupedDocuments[groupKey];
              const meta = groupMeta[groupKey];

              return (
                <div key={groupKey} className="space-y-4">
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-[14px] border border-sky-200 bg-sky-50 text-sky-700 shadow-[0_8px_18px_rgba(15,23,42,0.05)] dark:border-sky-400/24 dark:bg-sky-400/12 dark:text-sky-200">
                      <meta.icon className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-lg font-semibold text-slate-950 dark:text-white">{meta.title}</p>
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-300">
                        {documents.length} {documents.length === 1 ? "item vinculado" : "itens vinculados"} para esta etapa do protocolo.
                      </p>
                    </div>
                  </div>

                <div className="grid gap-4 xl:grid-cols-2">
                  {documents.map((item) => {
                      const itemFiles = getFilesForDocumentLabel(files, item.label);
                      const itemStatus =
                        itemFiles.length > 0
                          ? "enviado"
                          : item.required && validationAttempted
                            ? "pendente"
                            : "nao_enviado";

                      return (
                        <div
                          key={item.label}
                          id={protocolDocumentId(item.label)}
                          tabIndex={-1}
                          className="scroll-mt-32 flex min-w-0 flex-col rounded-[24px] border border-slate-200 bg-white p-4 shadow-sm dark:border-white/12 dark:bg-white/[0.04] sm:p-5"
                        >
                          <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                {itemStatus === "enviado" ? (
                                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-300" />
                                ) : itemStatus === "pendente" ? (
                                  <AlertCircle className="h-4 w-4 text-amber-600 dark:text-amber-300" />
                                ) : (
                                  <CircleDashed className="h-4 w-4 text-slate-400 dark:text-sky-200" />
                                )}
                                <p className="min-w-0 break-words text-base font-semibold leading-6 text-slate-950 dark:text-white">{compatibleTechnicalDocumentLabel(item.label)}</p>
                              </div>
                              <p className="mt-2 break-words text-[15px] leading-6 text-slate-600 dark:text-slate-300">{item.description}</p>
                            </div>

                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {item.required ? (
                                <span
                                  data-required-document="true"
                                  className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-slate-700 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-200"
                                >
                                  Obrigatório
                                </span>
                              ) : null}
                              <span
                                className={`rounded-full px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] ${
                                  itemStatus === "enviado"
                                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-200"
                                    : itemStatus === "pendente"
                                      ? "bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-200"
                                      : "bg-slate-100 text-slate-500 dark:bg-white/[0.06] dark:text-slate-300"
                                }`}
                              >
                                {itemStatus === "enviado" ? "Enviado" : itemStatus === "pendente" ? "Pendente" : "Não enviado"}
                              </span>
                            </div>
                          </div>

                          <FileDropZone
                            title={compatibleTechnicalDocumentLabel(item.label)}
                            description="Selecione um ou vários PDFs ou imagens. Você pode adicionar, substituir ou excluir cada arquivo antes do protocolo final."
                            accept=".pdf,image/*"
                            multiple
                            appendMode
                            replaceIndividual
                            allowPreview
                            previewInitiallyCollapsed
                            busy={Boolean(uploadingLabels[item.label])}
                            disabled={
                              !effectiveScopeId ||
                              (Boolean(remotePreProtocolNumber) && !remoteDraftWritable) ||
                              savingDraft ||
                              submitting ||
                              (hasPendingDocumentUpload && !uploadingLabels[item.label])
                            }
                            files={itemFiles}
                            onFilesSelected={(selected) => handleDocumentFilesSelected(item.label, selected)}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </SectionCard>

          {duplicateReference && (
            <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-400/25 dark:bg-amber-400/10">
              <div className="flex flex-wrap items-start gap-3">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-amber-950 dark:text-amber-100">Já existe um processo em andamento</h3>
                  <p className="mt-1 text-sm leading-6 text-amber-900 dark:text-amber-200">Referência {duplicateReference.official?formatOfficialProcessNumber(duplicateReference.reference):formatPreProtocolReference(duplicateReference.reference,processes.find(p=>p.preProtocol===duplicateReference.reference)?.preProtocolDisplayNumber)}. Não foi criada outra guia. Seu rascunho e seus anexos permanecem preservados.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button asChild size="sm" className="rounded-full"><Link to={duplicateReference.official ? "/externo/controle" : isCounterProtocol ? "/prefeitura/protocolos" : `${isHabiteSeMode?"/externo/habite-se":"/externo/protocolar"}?preprotocolo=${encodeURIComponent(duplicateReference.reference)}`}>Continuar processo existente</Link></Button>
                    {!duplicateReference.official && !isCounterProtocol && <Button variant="outline" asChild size="sm" className="rounded-full"><Link to={`/externo/pagamentos?preprotocolo=${encodeURIComponent(duplicateReference.reference)}`}>Consultar guia existente</Link></Button>}
                  </div>
                </div>
              </div>
            </div>
          )}
          {status ? (
            <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200">
              {status}
            </div>
          ) : null}

          <SectionCard
            title="Ações finais"
            description={
              remotePreProtocolNumber
                ? "Salve sem sair da tela. Quando estiver tudo conferido, use Prosseguir para pagamento para abrir a guia inicial; o número oficial continua reservado somente após a compensação."
                : "Salve o rascunho para continuar depois ou gere a abertura com a guia inicial quando tudo estiver validado; o processo entra na Prefeitura somente depois da compensação do pagamento."
            }
            icon={ShieldCheck}
            contentClassName="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
          >
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => navigate(-1)}
                disabled={savingDraft || submitting || hasPendingDocumentUpload}
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Voltar
              </Button>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                onClick={() => navigate(isCounterProtocol ? "/prefeitura/protocolos" : "/externo/controle")}
                disabled={savingDraft || submitting || hasPendingDocumentUpload}
              >
                <LogOut className="mr-2 h-4 w-4" />
                Sair do protocolo
              </Button>
            </div>

            <div className="flex flex-col gap-3 md:flex-row">
              {!remotePreProtocolNumber ? (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => void handleSaveDraft()}
                  disabled={
                    savingDraft ||
                    submitting ||
                    remoteDraftLoading ||
                    hasPendingDocumentUpload
                  }
                >
                  {savingDraft ? "Salvando rascunho..." : "Salvar rascunho"}
                </Button>
              ) : null}
              <div className="flex flex-col items-end gap-2">
                {showValidationIssues ? (
                  <Button type="button" variant="outline" className="rounded-full" onClick={() => {
                    focusIssue(fieldIssues.length ? protocolFieldId(fieldIssues[0].field) : protocolDocumentId(missingRequired[0].label));
                  }}>Revisar {fieldIssues.length + missingRequired.length} pendência(s)</Button>
                ) : null}
                {remotePreProtocolNumber ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      type="submit"
                      variant="outline"
                      className="rounded-full"
                      data-remote-draft-action="save"
                      disabled={
                        submitting ||
                        remoteDraftLoading ||
                        !remoteDraftWritable ||
                        hasPendingDocumentUpload
                      }
                      onClick={() => {
                        remoteDraftActionRef.current = "save";
                      }}
                      title="Salva os dados e documentos sem sair desta tela."
                    >
                      {submitting && remoteDraftActionRef.current === "save"
                        ? "Salvando alterações..."
                        : "Salvar alterações"}
                    </Button>

                    <Button
                      type="submit"
                      data-protocol-primary-action="true"
                      className="sig-protocol-primary-action rounded-full px-5 font-bold shadow-[0_10px_24px_rgba(15,23,42,0.16)]"
                      data-remote-draft-action="payment"
                      disabled={
                        submitting ||
                        remoteDraftLoading ||
                        !remoteDraftWritable ||
                        hasPendingDocumentUpload
                      }
                      onClick={() => {
                        remoteDraftActionRef.current = "payment";
                      }}
                      title="Confere os documentos, salva o rascunho e abre a guia de pagamento."
                    >
                      {submitting && remoteDraftActionRef.current === "payment"
                        ? "Preparando pagamento..."
                        : "Prosseguir para pagamento"}
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="submit"
                    data-protocol-primary-action="true"
                    className="sig-protocol-primary-action rounded-full font-bold"
                    disabled={
                      submitting ||
                      remoteDraftLoading ||
                      hasPendingDocumentUpload
                    }
                  >
                    {remoteDraftLoading
                      ? "Carregando rascunho..."
                      : submitting
                        ? "Gerando pré-protocolo..."
                        : "Gerar guia e pré-protocolo"}
                  </Button>
                )}
              </div>
            </div>
          </SectionCard>
        </form>
      </PageShell>
    </PortalFrame>
  );
}
