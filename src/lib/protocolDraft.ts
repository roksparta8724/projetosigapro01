import type { UploadedFileItem } from "@/components/platform/FileDropZone";
import { getSignedUrlForObjectStrict } from "@/integrations/r2/client";

export interface ProtocolDraftForm {
  titulo: string;
  tipo: string;
  endereco: string;
  iptu: string;
  matricula: string;
  proprietario: string;
  documento: string;
  proprietarioRg: string;
  proprietarioTelefone: string;
  proprietarioEmail: string;
  proprietarioEnderecoCobranca: string;
  proprietarioNumeroCobranca: string;
  proprietarioCepCobranca: string;
  proprietarioBairroCobranca: string;
  proprietarioCidadeCobranca: string;
  proprietarioUfCobranca: string;
  lote: string;
  quadra: string;
  area: string;
  uso: string;
  tipoEdificacao: string;
  tipoObra: string;
  padraoConstrutivo: string;
  processoAprovacao: string;
  numeroAlvara: string;
  dataConclusaoObra: string;
  modalidadeHabiteSe: "integral" | "parcial";
  observacoes: string;
  profissional: string;
  profissionalDocumento: string;
  tipoProfissional: string;
  empresaProfissional: string;
  registro: string;
  conselhoProfissional: string;
  inscricaoMunicipalProfissional: string;
  responsabilidadeProjeto: string;
  responsabilidadeExecucao: string;
  execucaoMesmoResponsavel: boolean;
  execucaoNome: string;
  execucaoDocumento: string;
  execucaoTipoProfissional: string;
  execucaoConselho: string;
  execucaoRegistro: string;
  execucaoInscricaoMunicipal: string;
  execucaoTelefone: string;
  execucaoEmail: string;
  protocolanteMesmoResponsavel: boolean;
  protocolanteNome: string;
  protocolanteDocumento: string;
  protocolanteTipoProfissional: string;
  protocolanteConselho: string;
  protocolanteRegistro: string;
  protocolanteInscricaoMunicipal: string;
  protocolanteTelefone: string;
  protocolanteEmail: string;
  telefone: string;
  email: string;
}

export interface StoredUploadedFileItem {
  id: string;
  fileName: string;
  mimeType: string;
  sizeLabel: string;
  previewUrl?: string;
  storagePath?: string;
  fileSizeBytes?: number;
  fileHash?: string;
}

export type ProtocolDraftEntryMode = "projeto" | "habite-se";

export interface ProtocolDraftPayload {
  draftNumber: string;
  /** Reference returned by the bank-side duplicate detection (not user-entered). */
  linkedPreProtocol?: string;
  entryMode?: ProtocolDraftEntryMode;
  form: ProtocolDraftForm;
  files: Record<string, StoredUploadedFileItem[]>;
  updatedAt: string;
}

const STORAGE_PREFIX = "sigapro-protocol-draft";
const COLLECTION_PREFIX = "sigapro-protocol-drafts-v3";
const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_INLINE_PREVIEW_CHARS = 350_000;

export const defaultProtocolDraftForm: ProtocolDraftForm = {
  titulo: "",
  tipo: "",
  endereco: "",
  iptu: "",
  matricula: "",
  proprietario: "",
  documento: "",
  proprietarioRg: "",
  proprietarioTelefone: "",
  proprietarioEmail: "",
  proprietarioEnderecoCobranca: "",
  proprietarioNumeroCobranca: "",
  proprietarioCepCobranca: "",
  proprietarioBairroCobranca: "",
  proprietarioCidadeCobranca: "",
  proprietarioUfCobranca: "",
  lote: "",
  quadra: "",
  area: "",
  uso: "",
  tipoEdificacao: "",
  tipoObra: "",
  padraoConstrutivo: "",
  processoAprovacao: "",
  numeroAlvara: "",
  dataConclusaoObra: "",
  modalidadeHabiteSe: "integral",
  observacoes: "",
  profissional: "",
  profissionalDocumento: "",
  tipoProfissional: "",
  empresaProfissional: "",
  registro: "",
  conselhoProfissional: "",
  inscricaoMunicipalProfissional: "",
  responsabilidadeProjeto: "",
  responsabilidadeExecucao: "",
  execucaoMesmoResponsavel: true,
  execucaoNome: "",
  execucaoDocumento: "",
  execucaoTipoProfissional: "",
  execucaoConselho: "",
  execucaoRegistro: "",
  execucaoInscricaoMunicipal: "",
  execucaoTelefone: "",
  execucaoEmail: "",
  protocolanteMesmoResponsavel: true,
  protocolanteNome: "",
  protocolanteDocumento: "",
  protocolanteTipoProfissional: "",
  protocolanteConselho: "",
  protocolanteRegistro: "",
  protocolanteInscricaoMunicipal: "",
  protocolanteTelefone: "",
  protocolanteEmail: "",
  telefone: "",
  email: "",
};

function buildDraftStorageKey(sessionId: string, scopeId: string | null) {
  return `${STORAGE_PREFIX}:${scopeId || "sem-tenant"}:${sessionId}`;
}

function buildLegacyDraftStorageKey(sessionId: string, tenantId: string | null) {
  return `${STORAGE_PREFIX}:${tenantId || "sem-tenant"}:${sessionId}`;
}

function buildDraftCollectionKey(sessionId: string, scopeId: string | null) {
  return `${COLLECTION_PREFIX}:${scopeId || "sem-tenant"}:${sessionId}`;
}

export function inferProtocolDraftEntryMode(
  payload: Pick<ProtocolDraftPayload, "draftNumber" | "entryMode" | "form">,
): ProtocolDraftEntryMode {
  if (payload.entryMode === "habite-se" || payload.entryMode === "projeto") {
    return payload.entryMode;
  }

  const type = String(payload.form?.tipo || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");

  if (
    payload.draftNumber?.startsWith("HAB-") ||
    type.includes("habite-se") ||
    type.includes("habite se") ||
    Boolean(payload.form?.processoAprovacao?.trim()) ||
    Boolean(payload.form?.numeroAlvara?.trim())
  ) {
    return "habite-se";
  }

  return "projeto";
}

function normalizeDraft(payload: ProtocolDraftPayload): ProtocolDraftPayload {
  return {
    ...payload,
    entryMode: inferProtocolDraftEntryMode(payload),
  };
}

function isValidDraft(payload: ProtocolDraftPayload) {
  const updatedAt = Date.parse(payload.updatedAt);
  return Number.isFinite(updatedAt) && Date.now() - updatedAt <= DRAFT_TTL_MS;
}

function compactDraft(payload: ProtocolDraftPayload): ProtocolDraftPayload {
  return {
    ...payload,
    files: Object.fromEntries(
      Object.entries(payload.files).map(([label, items]) => [
        label,
        items.map((item) => ({
          ...item,
          previewUrl:
            item.previewUrl &&
            !item.previewUrl.startsWith("blob:") &&
            item.previewUrl.length <= MAX_INLINE_PREVIEW_CHARS
              ? item.previewUrl
              : undefined,
        })),
      ]),
    ),
  };
}

function writeDraftCollection(
  sessionId: string,
  scopeId: string | null,
  drafts: ProtocolDraftPayload[],
) {
  const key = buildDraftCollectionKey(sessionId, scopeId);
  const normalized = drafts
    .filter(isValidDraft)
    .map(normalizeDraft)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  try {
    window.localStorage.setItem(key, JSON.stringify(normalized));
    return true;
  } catch (error) {
    try {
      window.localStorage.setItem(key, JSON.stringify(normalized.map(compactDraft)));
      return true;
    } catch (compactError) {
      console.warn("[SIGAPRO][Rascunho] Não foi possível persistir a coleção de rascunhos.", {
        error,
        compactError,
      });
      return false;
    }
  }
}

export function createDraftNumber(
  entryMode: ProtocolDraftEntryMode = "projeto",
) {
  const now = new Date();
  const y = now.getFullYear();
  const m = `${now.getMonth() + 1}`.padStart(2, "0");
  const d = `${now.getDate()}`.padStart(2, "0");
  const h = `${now.getHours()}`.padStart(2, "0");
  const min = `${now.getMinutes()}`.padStart(2, "0");
  const sec = `${now.getSeconds()}`.padStart(2, "0");
  const prefix = entryMode === "habite-se" ? "HAB" : "PRE";
  return `${prefix}-${y}${m}${d}-${h}${min}${sec}-${crypto.randomUUID().slice(0,8)}`;
}

export function listProtocolDrafts(
  sessionId: string,
  scopeId: string | null,
  legacyTenantId?: string | null,
) {
  if (typeof window === "undefined") return [] as ProtocolDraftPayload[];

  const collectionKey = buildDraftCollectionKey(sessionId, scopeId);
  let drafts: ProtocolDraftPayload[] = [];

  try {
    const rawCollection = window.localStorage.getItem(collectionKey);
    if (rawCollection) {
      const parsed = JSON.parse(rawCollection);
      if (Array.isArray(parsed)) {
        drafts = (parsed as ProtocolDraftPayload[]).map(normalizeDraft);
      }
    }
  } catch {
    drafts = [];
  }

  // Migração transparente do formato antigo de rascunho único.
  const legacyKeys = Array.from(
    new Set([
      buildDraftStorageKey(sessionId, scopeId),
      buildLegacyDraftStorageKey(sessionId, legacyTenantId ?? scopeId),
    ]),
  );

  for (const legacyKey of legacyKeys) {
    const rawLegacy = window.localStorage.getItem(legacyKey);
    if (!rawLegacy) continue;

    try {
      const legacyDraft = normalizeDraft(
        JSON.parse(rawLegacy) as ProtocolDraftPayload,
      );
      if (
        legacyDraft?.draftNumber &&
        isValidDraft(legacyDraft) &&
        !drafts.some((item) => item.draftNumber === legacyDraft.draftNumber)
      ) {
        drafts.push(legacyDraft);
      }
    } catch {
      // Ignora rascunho legado inválido.
    }
  }

  const validDrafts = drafts
    .filter((draft) => draft?.draftNumber && isValidDraft(draft))
    .map(normalizeDraft)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  if (validDrafts.length !== drafts.length || legacyKeys.some((key) => window.localStorage.getItem(key))) {
    if (writeDraftCollection(sessionId, scopeId, validDrafts)) {
      legacyKeys.forEach((key) => window.localStorage.removeItem(key));
    }
  }

  return validDrafts;
}

export function readProtocolDraft(
  sessionId: string,
  scopeId: string | null,
  legacyTenantId?: string | null,
  draftNumber?: string | null,
  expectedEntryMode?: ProtocolDraftEntryMode,
) {
  const drafts = listProtocolDrafts(sessionId, scopeId, legacyTenantId);
  const matchingDrafts = expectedEntryMode
    ? drafts.filter(
        (draft) => inferProtocolDraftEntryMode(draft) === expectedEntryMode,
      )
    : drafts;

  if (!draftNumber) return matchingDrafts[0] ?? null;
  return (
    matchingDrafts.find((draft) => draft.draftNumber === draftNumber) ?? null
  );
}

export function saveProtocolDraft(
  sessionId: string,
  scopeId: string | null,
  payload: ProtocolDraftPayload,
) {
  if (typeof window === "undefined") return false;

  const drafts = listProtocolDrafts(sessionId, scopeId);
  const previous = drafts.find(draft => draft.draftNumber === payload.draftNumber);
  // Keep the server-confirmed association through ordinary local edits; a new
  // project identity must be evaluated independently instead of inheriting it.
  const identityFields: Array<keyof ProtocolDraftForm> = ["titulo","tipo","endereco","documento","iptu","matricula","lote","quadra","processoAprovacao","numeroAlvara","modalidadeHabiteSe"];
  const sameIdentity = previous && identityFields.every(field =>
    String(previous.form[field] ?? "").trim().toLocaleLowerCase("pt-BR") ===
    String(payload.form[field] ?? "").trim().toLocaleLowerCase("pt-BR"));
  const normalizedPayload = normalizeDraft({
    ...payload,
    linkedPreProtocol: payload.linkedPreProtocol ?? (sameIdentity ? previous?.linkedPreProtocol : undefined),
  });
  const next = [
    normalizedPayload,
    ...drafts.filter(
      (draft) => draft.draftNumber !== normalizedPayload.draftNumber,
    ),
  ];

  return writeDraftCollection(sessionId, scopeId, next);
}

export function clearProtocolDraft(
  sessionId: string,
  scopeId: string | null,
  legacyTenantId?: string | null,
  draftNumber?: string | null,
) {
  if (typeof window === "undefined") return;

  if (draftNumber) {
    const drafts = listProtocolDrafts(sessionId, scopeId, legacyTenantId).filter(
      (draft) => draft.draftNumber !== draftNumber,
    );
    writeDraftCollection(sessionId, scopeId, drafts);
    return;
  }

  window.localStorage.removeItem(buildDraftCollectionKey(sessionId, scopeId));
  window.localStorage.removeItem(buildDraftStorageKey(sessionId, scopeId));
  if (legacyTenantId && legacyTenantId !== scopeId) {
    window.localStorage.removeItem(buildLegacyDraftStorageKey(sessionId, legacyTenantId));
  }
}

export function toStoredUploadedFiles(files: Record<string, UploadedFileItem[]>) {
  return Object.fromEntries(
    Object.entries(files).map(([label, items]) => [
      label,
      items.map((item) => ({
        id: item.id,
        fileName: item.fileName,
        mimeType: item.mimeType,
        sizeLabel: item.sizeLabel,
        previewUrl:
          item.previewUrl &&
          !item.previewUrl.startsWith("blob:") &&
          item.previewUrl.length <= MAX_INLINE_PREVIEW_CHARS
            ? item.previewUrl
            : undefined,
        storagePath: item.storagePath,
        fileSizeBytes: item.fileSizeBytes ?? item.file?.size,
        fileHash: item.fileHash,
      })),
    ]),
  ) as Record<string, StoredUploadedFileItem[]>;
}

export async function restoreUploadedFiles(
  files: Record<string, StoredUploadedFileItem[]>,
): Promise<Record<string, UploadedFileItem[]>> {
  const entries = await Promise.all(
    Object.entries(files).map(async ([label, items]) => {
      const restoredItems = await Promise.all(
        items.map(async (item) => {
          if (item.storagePath) {
            try {
              const bucket =
                (import.meta.env.VITE_R2_BUCKET_DOCUMENTOS as string | undefined) ||
                "sigapro-documentos";
              const previewUrl = await getSignedUrlForObjectStrict({
                bucket,
                objectKey: item.storagePath,
                expiresIn: 3600,
              });
              return { ...item, previewUrl } as UploadedFileItem;
            } catch {
              return { ...item, previewUrl: undefined } as UploadedFileItem;
            }
          }

          if (!item.previewUrl?.startsWith("data:")) {
            return { ...item } as UploadedFileItem;
          }

          try {
            const response = await fetch(item.previewUrl);
            const blob = await response.blob();
            const file = new File([blob], item.fileName, { type: item.mimeType });
            return {
              ...item,
              file,
              fileSizeBytes: blob.size,
            } as UploadedFileItem;
          } catch {
            return { ...item } as UploadedFileItem;
          }
        }),
      );

      return [label, restoredItems] as const;
    }),
  );

  return Object.fromEntries(entries);
}

export function getProtocolFlowBasePath(
  pathname: string,
  entryMode: ProtocolDraftEntryMode = "projeto",
) {
  if (pathname.startsWith("/externo")) {
    return entryMode === "habite-se"
      ? "/externo/habite-se"
      : "/externo/protocolar";
  }
  return "/prefeitura/protocolos/novo";
}
