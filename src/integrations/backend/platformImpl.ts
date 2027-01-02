import { isConfirmedMunicipalPosition } from "@/lib/municipalPositionTitles";
import {isOwnProcessMarker,type ProcessMarkerIdentity} from "@/lib/processMarkerLimits";
import {callMunicipalRpc,municipalRpcMessage,readLicenseWorkspace} from "@/lib/municipalRpcRecovery";
import {transferMunicipalPdfWithToken} from "@/lib/municipalPdfTransfer";
import {transferMunicipalCommunicationPdfWithToken} from "@/lib/municipalCommunicationPdfTransfer";
import { municipalUnitSaveError } from "@/lib/municipalUnitName";
import { databaseClient as db, neonAuthUrl } from "@/integrations/backend/databaseClient";
import { isNeonBackend } from "@/integrations/backend/config";
import { collectCompleteScopedRows } from "@/lib/completeScopedRows";
import {parseAuthorityDesignations,parseMunicipalIdentityBadges,parseMunicipalAuthorityCapabilities} from "@/lib/municipalAuthorityDesignations";
import {parseMunicipalStaffStoreBatch,type MunicipalStaffStoreBatch} from "@/lib/municipalStaffStoreBatch";
import { isSwitchableMunicipalStaffRole, parseMunicipalStaffAssignments, type MunicipalStaffAssignment } from "@/lib/municipalStaffAssignments";
import { parseVerifiedMunicipalUserRegistry, reconcileVerifiedMunicipalUsers } from "@/lib/municipalUserRegistry";
import { getLegacyProfileAvatarOpenUrl, getObjectKeyFromPublicUrl, uploadFile } from "@/integrations/r2/client";
import { buildMunicipalityPortalUrl } from "@/lib/publicDomain";
import { hasPersistedProcessDocumentFile } from "@/lib/triageReadiness";
import {
  buildProcessDocuments,
  buildProcessRouteKey,
  parseProcessIdentityRouteKey,
  isOccupancyPermitProcessType,
  serializeMarker,
  type ClientPlanAssignment,
  type CreateProcessInput,
  type InstitutionAdminContact,
  type OwnerProfessionalMessage,
  type OwnerProjectLink,
  type OwnerProjectRequest,
  type PaymentGuideEntry,
  type PlanItem,
  type ProcessDocument,
  type ProcessRecord,
  type SessionUser,
  type Tenant,
  type TenantSettings,
  type UserProfile,
} from "@/lib/platform";


const PROFILE_ASSET_REF_PREFIX = "r2:";

// Data API rows span independently versioned municipal schemas. Normalize each
// public field at the read boundary; a dynamic value is necessary here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DatabaseRow = Record<string, any>;

async function resolveStoredProfileAvatar(value: string | null | undefined) {
  const raw = (value ?? "").trim();
  if (!raw) return "";

  // Perfis antigos ainda podem apontar para o bucket público legado do Supabase.
  // O SIGAPRO agora resolve esses avatares pelo endpoint próprio e faz cache no R2,
  // evitando depender diretamente do armazenamento antigo no navegador.
  if (/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/avatars\//i.test(raw)) {
    return getLegacyProfileAvatarOpenUrl(raw);
  }

  if (/^(data:|blob:)/i.test(raw)) return raw;

  // Algumas fotos antigas foram gravadas com URL pública de R2 contendo
  // o nome do bucket antes de "municipalities". Recuperar a chave real
  // permite reabrir essas imagens sem exigir novo upload do servidor.
  const publicPath = /^https?:/i.test(raw) ? getObjectKeyFromPublicUrl(raw) : "";
  const objectKeyFromUrl = publicPath.match(
    /(?:^|\/)(municipalities\/[0-9a-f-]+\/profiles\/avatars\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+)$/i,
  )?.[1] || "";
  const isProfileObjectKey = Boolean(objectKeyFromUrl);

  if (/^https?:/i.test(raw) && !isProfileObjectKey) return raw;

  const objectKey = raw.startsWith(PROFILE_ASSET_REF_PREFIX)
    ? raw.slice(PROFILE_ASSET_REF_PREFIX.length)
    : raw.startsWith("municipalities/")
      ? raw
      : isProfileObjectKey
        ? objectKeyFromUrl
        : "";

  if (!objectKey) return raw;

  // URL estável, sem expiração: o mesmo endpoint no Vite e no Vercel.
  // A referência definitiva permanece "r2:<objectKey>" no Neon. Não gerar
  // uma URL assinada por perfil a cada carga do store/refresh da aplicação.

  return `/api/profile-avatar-open?objectKey=${encodeURIComponent(objectKey)}`;
}

function isMissingRelationError(error: unknown, relationName: string) {
  if (!error || typeof error !== "object") return false;

  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  const details = "details" in error && typeof error.details === "string" ? error.details : "";
  const hint = "hint" in error && typeof error.hint === "string" ? error.hint : "";
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  const blob = `${message} ${details} ${hint}`.toLowerCase();

  return code === "PGRST205" || blob.includes(relationName.toLowerCase());
}

function isMissingColumnError(error: unknown) {
  if (!error || typeof error !== "object") return false;

  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  const details = "details" in error && typeof error.details === "string" ? error.details : "";
  const hint = "hint" in error && typeof error.hint === "string" ? error.hint : "";
  const blob = `${message} ${details} ${hint}`.toLowerCase();

  return blob.includes("could not find the") && blob.includes("column");
}

function getMissingColumnName(error: unknown) {
  if (!error || typeof error !== "object") return null;

  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  const details = "details" in error && typeof error.details === "string" ? error.details : "";
  const hint = "hint" in error && typeof error.hint === "string" ? error.hint : "";
  const blob = `${message} ${details} ${hint}`;
  const match = blob.match(/could not find the ['"]([^'"]+)['"] column/i);
  return match?.[1] ?? null;
}

function formatDatabaseError(error: unknown) {
  if (!error || typeof error !== "object") return "Erro desconhecido do banco oficial.";
  const message =
    "message" in error && typeof error.message === "string" ? error.message : "";
  const details =
    "details" in error && typeof error.details === "string" ? error.details : "";
  const hint =
    "hint" in error && typeof error.hint === "string" ? error.hint : "";
  const code =
    "code" in error && typeof error.code === "string" ? error.code : "";

  const normalized = `${message} ${details} ${hint} ${code}`.toLowerCase();
  if (
    code === "PGRST202" ||
    (normalized.includes("could not find the function") &&
      normalized.includes("schema cache"))
  ) {
    return "A rotina municipal ainda não estava disponível no banco oficial. Atualize a página e tente novamente. Se persistir, a equipe técnica deve sincronizar o schema do banco.";
  }

  const parts = [message, details, hint, code].filter(Boolean);
  return parts.length > 0 ? parts.join(" | ") : "Erro desconhecido do banco oficial.";
}

function normalizeUuid(value: string | null | undefined) {
  if (!value) return null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

async function upsertWithColumnRetry(
  table: string,
  payload: Record<string, unknown>,
  onConflict: string,
  options?: { ignoreDuplicates?: boolean },
) {
  const currentPayload: Record<string, unknown> = { ...payload };

  const firstResult = await db
    .from(table)
    .upsert(currentPayload, { onConflict, ignoreDuplicates: options?.ignoreDuplicates });

  if (!firstResult.error) {
    return firstResult;
  }

  // Neon é a fonte oficial. Divergência de schema deve falhar de forma explícita:
  // nunca remover campos silenciosamente e persistir um registro incompleto.
  if (isNeonBackend || !isMissingColumnError(firstResult.error)) {
    return firstResult;
  }

  let lastError: { message?: string } | null = firstResult.error;

  // Compatibilidade exclusiva do rollback Supabase legado.
  for (let attempt = 1; attempt < 8; attempt += 1) {
    const missingColumn = getMissingColumnName(lastError);
    if (!missingColumn || !(missingColumn in currentPayload)) break;

    console.warn(
      `[SIGAPRO][Legacy Supabase] Coluna ausente em ${table}; removendo somente no modo de rollback`,
      { missingColumn },
    );
    delete currentPayload[missingColumn];

    const result = await db
      .from(table)
      .upsert(currentPayload, { onConflict, ignoreDuplicates: options?.ignoreDuplicates });
    lastError = result.error;

    if (!lastError) {
      return result;
    }
    if (!isMissingColumnError(lastError)) break;
  }

  return { error: lastError };
}

function readGeneralString(general: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = general[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return "";
}

function readGeneralOptionalString(general: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = general[key];
    if (typeof value === "string") return value;
  }
  return "";
}

function readGeneralNumber(general: Record<string, unknown>, keys: string[], fallback: number) {
  for (const key of keys) {
    const value = general[key];
    if (typeof value === "number" && !Number.isNaN(value)) return value;
  }
  return fallback;
}

function withTimeout<T>(promise: Promise<T>, label: string, ms = 12000): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Timeout: ${label}`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function buildMunicipalitySlug(value: string | null | undefined) {
  if (!value) return null;
  const normalized = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || null;
}

function buildPlanCode(plan: Pick<PlanItem, "id" | "name" | "accountLevel">) {
  return (
    buildMunicipalitySlug(plan.id) ||
    buildMunicipalitySlug(plan.accountLevel) ||
    buildMunicipalitySlug(plan.name) ||
    `plan-${Date.now()}`
  );
}

function normalizeMunicipalityStatus(status: string | null | undefined) {
  if (status === "suspenso" || status === "inactive" || status === "blocked") {
    return "inactive";
  }
  if (status === "implantacao" || status === "implementation") {
    return "implementation";
  }
  return "active";
}

function resolveMunicipalityName(record: Record<string, unknown>) {
  return (
    (typeof record.display_name === "string" && record.display_name.trim()) ||
    (typeof record.official_name === "string" && record.official_name.trim()) ||
    (typeof record.name === "string" && record.name.trim()) ||
    ""
  );
}

function resolveMunicipalityCity(record: Record<string, unknown>, general?: Record<string, unknown>) {
  return (
    (typeof record.city === "string" && record.city.trim()) ||
    (typeof general?.city === "string" && general.city.trim()) ||
    resolveMunicipalityName(record)
  );
}

function resolveMunicipalityEmail(record: Record<string, unknown>) {
  return (
    (typeof record.email === "string" && record.email.trim()) ||
    (typeof record.contact_email === "string" && record.contact_email.trim()) ||
    ""
  );
}

function resolveMunicipalityPhone(record: Record<string, unknown>) {
  return (
    (typeof record.phone === "string" && record.phone.trim()) ||
    (typeof record.contact_phone === "string" && record.contact_phone.trim()) ||
    ""
  );
}

function normalizeAdminContacts(value: unknown): InstitutionAdminContact[] {
  if (!Array.isArray(value)) return [];

  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    .map((item) => {
      const email = typeof item.email === "string" ? item.email.trim().toLowerCase() : "";
      const fullName =
        typeof item.fullName === "string"
          ? item.fullName.trim()
          : typeof item.full_name === "string"
            ? item.full_name.trim()
            : "";
      const title = typeof item.title === "string" ? item.title.trim() : "";
      const rawLevel =
        typeof item.accessLevel === "number"
          ? item.accessLevel
          : typeof item.access_level === "number"
            ? item.access_level
            : 3;

      return {
        email,
        fullName,
        title,
        accessLevel: rawLevel >= 3 ? 3 : 2,
      } satisfies InstitutionAdminContact;
    })
    .filter((item) => item.email && item.fullName);
}

function roleToAccessLevel(role: string): 1 | 2 | 3 {
  if (role === "prefeitura_admin" || role === "master_admin" || role === "master_ops") return 3;
  if (role === "prefeitura_supervisor" || role === "analista" || role === "financeiro" || role === "setor_intersetorial") return 2;
  return 1;
}

function normalizeStoredRole(role: string | null | undefined): SessionUser["role"] {
  const raw = (role ?? "").trim().toLowerCase();
  if (raw === "admin_master" || raw === "master") return "master_admin";
  if (raw === "admin_municipality" || raw === "admin_prefeitura") return "prefeitura_admin";
  if (raw === "secretario" || raw === "diretor") return "prefeitura_supervisor";
  if (
    raw === "profissional" ||
    raw === "professional" ||
    raw === "professional_external"
  ) {
    return "profissional_externo";
  }
  if (raw === "analyst") return "analista";
  if (raw === "financial") return "financeiro";

  const supportedRoles: SessionUser["role"][] = [
    "master_admin",
    "master_ops",
    "prefeitura_admin",
    "prefeitura_supervisor",
    "analista",
    "financeiro",
    "setor_intersetorial",
    "fiscal",
    "profissional_externo",
    "property_owner",
    "proprietario_consulta",
  ];

  return supportedRoles.includes(raw as SessionUser["role"])
    ? (raw as SessionUser["role"])
    : "proprietario_consulta";
}

function resolveDepartmentBackedRole(
  role: string | null | undefined,
  department: string | null | undefined,
): SessionUser["role"] {
  const storedRole = normalizeStoredRole(role);
  // Neon already authorizes the role in the canonical profile/membership.
  // Never promote, demote or reinterpret it using a display label.
  if (isNeonBackend) return storedRole;
  const normalizedDepartment = (department ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  if (!normalizedDepartment || !["analista","financeiro","fiscal","setor_intersetorial"].includes(storedRole)) return storedRole;
  if (/(finance|financa|fazenda|tesour|arrecad|tribut)/.test(normalizedDepartment)) return "financeiro";
  if (/(fiscaliz|fiscal|postura)/.test(normalizedDepartment)) return "fiscal";
  if (/(analise|urbanis|obras|engenharia|planejamento|licenciamento|aprovacao|topografia)/.test(normalizedDepartment)) return "analista";
  return storedRole;
}

function storedAccessLevel(levelName: string | null | undefined, role: SessionUser["role"]): 1 | 2 | 3 {
  if (role === "master_admin" || role === "master_ops" || role === "prefeitura_admin") return 3;
  const level = Number(levelName?.match(/\b[123]\b/)?.[0]);
  return level === 1 || level === 2 || level === 3 ? level : roleToAccessLevel(role);
}

function municipalityResultData(value: unknown): DatabaseRow[] {
  return Array.isArray(value) ? (value as DatabaseRow[]) : [];
}

// The Neon Data API enforces row limits. Read a deterministic range of the
// same RLS-authorized query; stop on inconsistent or failed continuation.
type ScopedQuery = {
  order: (column: string, options: { ascending: boolean }) => {
    range: (from: number, to: number) => PromiseLike<{ data: DatabaseRow[] | null; error: unknown }>;
  };
};
function loadCompleteScopedRows(query: () => ScopedQuery) {
  return collectCompleteScopedRows<DatabaseRow>((offset, pageSize) =>
    query().order("id", { ascending: false }).range(offset, offset + pageSize - 1));
}

async function loadProcessRowsForStore(focusProcessRouteKey?: string | null) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const activeResult = await loadCompleteScopedRows(() => db
    .from("processes")
    .select("*")
    .is("archived_at", null)
    .order("created_at", { ascending: false }));

  if (!focusProcessRouteKey) {
    return activeResult;
  }

  let routeKey = focusProcessRouteKey.trim();
  try {
    routeKey = decodeURIComponent(routeKey);
  } catch {
    // Mantém a chave original quando a rota não estiver percent-encoded.
  }

  if (!routeKey) {
    return activeResult;
  }

  // The visible route includes the municipality-local number and the UUID.
  // Resolve by UUID first; the legacy number-only query remains for old links.
  const identityKey = parseProcessIdentityRouteKey(routeKey);
  const uuid = normalizeUuid(identityKey?.id ?? routeKey);
  const focusQuery = db.from("processes").select("*");
  const focusResult = uuid
    ? await focusQuery.eq("id", uuid).limit(1)
    : await focusQuery.eq("protocol_number", routeKey).limit(2);

  if (activeResult.error) return activeResult;
  if (focusResult.error) return focusResult;

  const merged = [...(activeResult.data ?? [])] as DatabaseRow[];
  const seen = new Set(merged.map((item) => String(item.id ?? "")));
  for (const item of focusResult.data ?? []) {
    const id = String(item.id ?? "");
    if (!id || seen.has(id)) continue;
    if (identityKey && (
      id.toLowerCase() !== identityKey.id.toLowerCase() ||
      buildProcessRouteKey(String(item.protocol_number ?? ""), id).toLocaleLowerCase("pt-BR") !==
        identityKey.protocolKey.toLocaleLowerCase("pt-BR")
    )) continue;
    seen.add(id);
    merged.unshift(item as DatabaseRow);
  }

  return { data: merged, error: null };
}

/**
 * Neon Data API / PostgREST can cap a SELECT at 1,000 rows. Without a
 * continuation the Master sees only the first 1,000 prefectures when the
 * client base grows. Read subsequent authorized pages without changing RLS.
 * Other departments typically receive fewer than the page size, so there
 * are no extra requests for normal municipal sessions.
 */
async function completeMunicipalityCatalog(firstResponse: {
  data?: DatabaseRow[] | null;
  error?: { message?: string } | null;
}): Promise<DatabaseRow[]> {
  if (firstResponse.error) throw new Error(firstResponse.error.message || "Não foi possível consultar o diretório municipal.");
  const first = Array.isArray(firstResponse.data) ? firstResponse.data : [];
  const pageSize = 1000;
  if (first.length < pageSize) return first;
  if (!db) throw new Error("Banco indisponível para continuar a carteira municipal.");
  const collected = [...first];
  const seen = new Set(first.map((row) => String(row.id ?? "")).filter(Boolean));
  for (let offset = pageSize; offset < 200000; offset += pageSize) {
    const { data, error } = await db.from("municipalities").select("*")
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message || "A leitura de uma página da carteira falhou.");
    const next = Array.isArray(data) ? data as DatabaseRow[] : [];
    let uniqueCount = 0;
    for (const row of next) {
      const id = String(row.id ?? "");
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      collected.push(row);
      uniqueCount += 1;
    }
    if (next.length < pageSize) return collected;
    // Fail explicitly on an adapter ignoring range(), rather than silently
    // looping over the same 1,000 municipalities forever.
    if (uniqueCount === 0) throw new Error("A paginação municipal não avançou. Atualize o Data API do SIGAPRO.");
  }
  throw new Error("A carteira excedeu a capacidade segura da leitura em páginas. Use busca paginada do servidor.");
}

export async function loadRemotePlatformStore(focusProcessRouteKey?: string | null, expectedAssignment?: MunicipalStaffAssignment, markerIdentity?:ProcessMarkerIdentity) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  // Batch exclusively for an authorized switch. Normal paginated queries
  // remain the fallback. Never reuse previous department data.
  let switchBatch:MunicipalStaffStoreBatch|null=null;
  if(isNeonBackend && expectedAssignment && expectedAssignment.role!=="prefeitura_supervisor" && !focusProcessRouteKey){
    try{
      const result=await db.rpc("municipal_staff_store_batch_v1",{_assignment_id:expectedAssignment.id});
      if(!result.error)switchBatch=parseMunicipalStaffStoreBatch(result.data,expectedAssignment);
    }catch{ /* fall back to original scoped reads */ }
  }
  const readSwitchRows=(key:keyof MunicipalStaffStoreBatch,load:()=>PromiseLike<unknown>)=>
    switchBatch ? Promise.resolve({data:switchBatch[key],error:null}) : load();

  const [
    tenantsResult,
    brandingResult,
    settingsResult,
    municipalitiesResult,
    municipalityBrandingResult,
    municipalitySettingsResult,
    profilesResult,
    membershipsResult,
    rolesResult,
    departmentsResult,
    processesResult,
    constructionPermitsResult,
    propertiesResult,
    initialGuidesResult,
    partiesResult,
    privatePartyDataResult,
    documentsResult,
    requirementsResult,
    auditResult,
    reopenResult,
    movementsResult,
    dispatchesResult,
    processMessagesResult,
    markersResult,
    ownerRequestsResult,
    ownerLinksResult,
    ownerMessagesResult,
    plansResult,
    planAssignmentsResult,
    lastAccessResult,
    municipalRegistryResult,
    dispatchAuthorsResult,
    eventAuthorsResult,
  ] = (await Promise.all([
    isNeonBackend
      ? Promise.resolve({ data: [], error: null })
      : db.from("tenants").select("*").order("created_at", { ascending: false }),
    isNeonBackend
      ? Promise.resolve({ data: [], error: null })
      : db.from("tenant_branding").select("*"),
    isNeonBackend
      ? Promise.resolve({ data: [], error: null })
      : db.from("tenant_settings").select("*"),
    readSwitchRows("municipalities",()=>db.from("municipalities").select("*").order("created_at", { ascending: false }).order("id", { ascending: false })),
    readSwitchRows("municipality_branding",()=>loadCompleteScopedRows(() => db.from("municipality_branding").select("*"))),
    readSwitchRows("municipality_settings",()=>loadCompleteScopedRows(() => db.from("municipality_settings").select("*"))),
    readSwitchRows("profiles",()=>loadCompleteScopedRows(() => db.from("profiles").select("*"))),
    readSwitchRows("tenant_memberships",()=>loadCompleteScopedRows(() => db.from("tenant_memberships").select("*").eq("is_active", true).is("deleted_at", null))),
    readSwitchRows("roles",()=>db.from("roles").select("*")),
    readSwitchRows("departments",()=>db.from("departments").select("*")),
    readSwitchRows("processes",()=>loadProcessRowsForStore(focusProcessRouteKey)),
    // A tabela interna do Alvará é RPC-only no Neon. Não faça SELECT
    // direto no bootstrap global, porque o papel authenticated não possui
    // permissão por desenho de segurança.
    Promise.resolve({ data: [], error: null }),
    readSwitchRows("properties",()=>loadCompleteScopedRows(() => db.from("properties").select("*"))),
    isNeonBackend
      ? loadCompleteScopedRows(() => db.from("payment_guides_operational_v279").select("*").not("process_id", "is", null).order("created_at", { ascending: false }))
      : loadCompleteScopedRows(() => db.from("payment_guides").select("*").order("created_at", { ascending: false })),
    readSwitchRows("process_parties",()=>loadCompleteScopedRows(() => db.from("process_parties").select("*"))),
    isNeonBackend
      ? db.rpc("list_visible_process_party_private_data_v1")
      : Promise.resolve({ data: [], error: null }),
    readSwitchRows("process_documents",()=>loadCompleteScopedRows(() => db.from("process_documents").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("process_requirements",()=>loadCompleteScopedRows(() => db.from("process_requirements").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("process_audit_entries",()=>loadCompleteScopedRows(() => db.from("process_audit_entries").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("process_reopen_history",()=>loadCompleteScopedRows(() => db.from("process_reopen_history").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("process_movements",()=>loadCompleteScopedRows(() => db.from("process_movements").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("interdepartmental_dispatches",()=>loadCompleteScopedRows(() => db.from("interdepartmental_dispatches").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("process_messages",()=>loadCompleteScopedRows(() => db.from("process_messages").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("process_markers",()=>loadCompleteScopedRows(() => db.from("process_markers").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("project_owner_requests",()=>loadCompleteScopedRows(() => db.from("project_owner_requests").select("*").order("requested_at", { ascending: false }))),
    readSwitchRows("project_owner_links",()=>loadCompleteScopedRows(() => db.from("project_owner_links").select("*").order("linked_at", { ascending: false }))),
    readSwitchRows("owner_professional_messages",()=>loadCompleteScopedRows(() => db.from("owner_professional_messages").select("*").order("created_at", { ascending: false }))),
    readSwitchRows("plans",()=>db.from("plans").select("*")),
    readSwitchRows("client_plan_assignments",()=>loadCompleteScopedRows(() => db.from("client_plan_assignments").select("*").order("updated_at", { ascending: false }))),
    isNeonBackend
      ? db.rpc("list_visible_user_last_access")
      : Promise.resolve({ data: [], error: null }),
    // Independent, scoped read path: a partial profiles/memberships SELECT must
    // never silently erase the municipality administrator\u0027s staff registry.
    isNeonBackend
      ? db.rpc("list_municipal_user_registry_v1")
      : Promise.resolve({ data: null, error: null }),
    isNeonBackend
      ? db.rpc("list_visible_dispatch_authors_v1")
      : Promise.resolve({ data: [], error: null }),
    isNeonBackend
      ? db.rpc("list_visible_process_event_authors_v1")
      : Promise.resolve({ data: [], error: null }),
  ])) as DatabaseRow[];

  if (profilesResult.error) {
    console.warn("SIGAPRO: falha ao carregar profiles.", profilesResult.error);
  }
  if (membershipsResult.error) {
    console.warn("SIGAPRO: falha ao carregar tenant_memberships.", membershipsResult.error);
  }

  const tolerateLegacyMissing = (error: unknown, relation: string) =>
    !isNeonBackend && isMissingRelationError(error, relation) ? null : error;

  // Processos são o núcleo operacional. Se o SELECT REST falhar ou voltar vazio
  // por uma inconsistência transitória de schema/cache, consulta a RPC canônica
  // escopada pelo mesmo has_process_access usado nas políticas do banco.
  let processRows = [...(processesResult.data ?? [])] as DatabaseRow[];
  let processLoadError: unknown = processesResult.error ?? null;

  if (isNeonBackend && (processLoadError || processRows.length === 0)) {
    const fallback = await db.rpc("list_visible_processes_v1");
    if (!fallback.error) {
      processRows = [...(fallback.data ?? [])] as DatabaseRow[];
      processLoadError = null;
    } else if (processLoadError) {
      console.error("[SIGAPRO][Processos] SELECT e fallback RPC falharam.", {
        selectError: processLoadError,
        rpcError: fallback.error,
      });
      processLoadError = fallback.error;
    } else {
      // An empty REST result plus an unavailable canonical RPC is not a verified empty dashboard.
      console.warn("[SIGAPRO][Processos] Não foi possível confirmar a lista vazia.", fallback.error);
      processLoadError = fallback.error;
    }
  }

  // Operational process visibility depends on the SAME authorized payment
  // guide snapshot as triage/technical review. Previously a guide API failure
  // was logged as non-critical and silently mapped paid records to "pendente",
  // removing valid processes from the analysis queue.
  let guidesResult = initialGuidesResult;
  if (isNeonBackend && guidesResult.error && processRows.length > 0) {
    const retryGuides = await loadCompleteScopedRows(() => db
      .from("payment_guides_operational_v279")
      .select("*")
      .not("process_id", "is", null)
      .order("created_at", { ascending: false }));
    if (!retryGuides.error) guidesResult = retryGuides;
  }
  if (processRows.length > 0 && guidesResult.error) {
    console.error("[SIGAPRO][Sincronismo] Guias oficiais indisponíveis; estado operacional não confirmado.");
    throw new Error("Não foi possível sincronizar as guias oficiais vinculadas aos processos. Tente atualizar novamente.");
  }

  const nonCriticalErrors = [
    profilesResult.error,
    membershipsResult.error,
    municipalRegistryResult.error,
    tolerateLegacyMissing(tenantsResult.error, "public.tenants"),
    tolerateLegacyMissing(brandingResult.error, "public.tenant_branding"),
    tolerateLegacyMissing(settingsResult.error, "public.tenant_settings"),
    tolerateLegacyMissing(municipalitiesResult.error, "public.municipalities"),
    tolerateLegacyMissing(municipalityBrandingResult.error, "public.municipality_branding"),
    tolerateLegacyMissing(municipalitySettingsResult.error, "public.municipality_settings"),
    rolesResult.error,
    departmentsResult.error,
    propertiesResult.error,
    guidesResult.error,
    partiesResult.error,
    privatePartyDataResult.error,
    documentsResult.error,
    requirementsResult.error,
    auditResult.error,
    reopenResult.error,
    movementsResult.error,
    dispatchesResult.error,
    processMessagesResult.error,
    markersResult.error,
    tolerateLegacyMissing(ownerRequestsResult.error, "public.project_owner_requests"),
    tolerateLegacyMissing(ownerLinksResult.error, "public.project_owner_links"),
    tolerateLegacyMissing(ownerMessagesResult.error, "public.owner_professional_messages"),
    tolerateLegacyMissing(plansResult.error, "public.plans"),
    tolerateLegacyMissing(planAssignmentsResult.error, "public.client_plan_assignments"),
  ].filter(Boolean);

  if (nonCriticalErrors.length > 0) {
    console.warn(
      "[SIGAPRO][Bootstrap] Dados auxiliares parcialmente indisponíveis; processos continuam preservados.",
      nonCriticalErrors,
    );
  }

  if (lastAccessResult.error) {
    console.warn("[SIGAPRO][Access] Telemetria de último acesso indisponível; login segue normalmente.", lastAccessResult.error);
  }

  if (processLoadError) {
    throw processLoadError;
  }

  // O Data API municipal nao precisa de SELECT direto na tabela interna de
  // Alvaras. Em ambientes onde essa leitura e bloqueada, usa a RPC oficial
  // SECURITY DEFINER, que valida o acesso de cada processo antes de retornar
  // o registro. Assim uma restricao de infraestrutura do Alvara nao derruba
  // todo o store oficial nem faz o fluxo visual regredir.
  const constructionPermitRows = [...(constructionPermitsResult.data ?? [])] as DatabaseRow[];
  if (isNeonBackend) {
    const visibleProcessIds = processRows
      .filter((process) => Boolean(process.officialized_at))
      .map((process) => String(process.id ?? "").trim())
      .filter(Boolean);

    // One bounded RPC per 100 IDs, not an HTTP request per process.
    // Old deployments retain the original per-process RPC fallback.
    let batchAvailable = true;
    for (let index = 0; index < visibleProcessIds.length; index += 100) {
      const { data, error } = await db.rpc("list_visible_construction_permits_v1", {
        _process_ids: visibleProcessIds.slice(index, index + 100),
      });
      if (error || !Array.isArray(data)) {
        batchAvailable = false;
        constructionPermitRows.length = 0;
        break;
      }
      constructionPermitRows.push(...data);
    }
    if (!batchAvailable) for (let index = 0; index < visibleProcessIds.length; index += 8) {
      const batch = visibleProcessIds.slice(index, index + 8);
      const permits = await Promise.all(
        batch.map(async (processId) => {
          const { data, error } = await db.rpc("get_construction_permit_v1", {
            _process_id: processId,
          });

          if (error) {
            console.warn("[SIGAPRO][Alvara] RPC escopada indisponivel para o processo.", {
              processId,
              error,
            });
            return null;
          }

          const payload = (data ?? {}) as { permit?: DatabaseRow | null };
          return payload.permit ?? null;
        }),
      );

      constructionPermitRows.push(...permits.filter(Boolean));
    }
  }

  const tenantRows = municipalityResultData(tenantsResult.data);
  const municipalityRows = await completeMunicipalityCatalog(municipalitiesResult);
  const brandingRows = municipalityResultData(brandingResult.data);
  const settingsRows = municipalityResultData(settingsResult.data);
  const municipalityBrandingRows = municipalityResultData(municipalityBrandingResult.data);
  const municipalitySettingsRows = municipalityResultData(municipalitySettingsResult.data);
  const roleRows = municipalityResultData(rolesResult.data);
  const departmentRows = municipalityResultData(departmentsResult.data);
  const profileRows = municipalityResultData(profilesResult.data);
  // The login gateway resolves the canonical Neon profile before this scoped read.
  // A 200 response without that profile can be a transient RLS/token race, not an empty city.
  if (isNeonBackend && markerIdentity?.profileId &&
      !profileRows.some(row => String(row.id) === markerIdentity.profileId)) {
    if (profilesResult.error) throw profilesResult.error;
    const pending = new Error("O banco ainda não confirmou o perfil autenticado.");
    pending.name = "RemoteStoreContextPendingError";
    throw pending;
  }
  const propertyRows = municipalityResultData(propertiesResult.data);
  const lastAccessRows = municipalityResultData(lastAccessResult.data);
  // Scoped, server-verified names for colleagues hidden by profiles RLS.
  // An unavailable migration degrades only this label, never the process store.
  const scopedDispatchAuthorById = new Map<string, DatabaseRow>(
    (dispatchAuthorsResult.data ?? []).map((entry: DatabaseRow) => [
      String(entry.dispatch_id ?? ""),
      entry,
    ] as const),
  );
  const scopedEventAuthorById = new Map<string, DatabaseRow>(
    (eventAuthorsResult.data ?? []).map((entry: DatabaseRow) => [
      `${String(entry.event_kind ?? "")}:${String(entry.event_id ?? "")}`,
      entry,
    ] as const),
  );

  const brandingByTenant = new Map<string, DatabaseRow>(
    brandingRows.map((item) => [String(item.tenant_id ?? ""), item] as const),
  );
  const settingsByTenant = new Map<string, DatabaseRow>(
    settingsRows.map((item) => [String(item.tenant_id ?? ""), item] as const),
  );
  const brandingByMunicipality = new Map<string, DatabaseRow>(
    municipalityBrandingRows.map((item) => [String(item.municipality_id ?? ""), item] as const),
  );
  const settingsByMunicipality = new Map<string, DatabaseRow>(
    municipalitySettingsRows.map((item) => [String(item.municipality_id ?? ""), item] as const),
  );
  const roleById = new Map<string, DatabaseRow>(
    roleRows.map((item) => [String(item.id ?? ""), item] as const),
  );
  const departmentById = new Map<string, DatabaseRow>(
    departmentRows.map((item) => [String(item.id ?? ""), item] as const),
  );
  const profileByUser = new Map<string, DatabaseRow>(
    profileRows
      .filter((item) => item.user_id)
      .map((item) => [String(item.user_id), item] as const),
  );
  const profileById = new Map<string, DatabaseRow>(
    profileRows.map((item) => [String(item.id ?? ""), item] as const),
  );
  const lastAccessByProfileId = new Map<string, string>(
    lastAccessRows
      .filter((item) => item?.profile_id)
      .map((item) => [String(item.profile_id), item.last_access_at ? String(item.last_access_at) : ""] as const),
  );
  const propertyById = new Map<string, DatabaseRow>(
    propertyRows.map((item) => [String(item.id ?? ""), item] as const),
  );
  const constructionPermitByProcess = new Map<string, DatabaseRow>(
    constructionPermitRows.map((item) => [String(item.process_id), item as DatabaseRow] as const),
  );
  const guidesByProcess = new Map<string, DatabaseRow[]>();
  const partiesByProcess = new Map<string, DatabaseRow[]>();
  const privatePartyDataByPartyId = new Map<string, DatabaseRow>(
    (privatePartyDataResult.data ?? []).map(
      (item: DatabaseRow) => [String(item.party_id ?? ""), item] as const,
    ),
  );
  const docsByProcess = new Map<string, DatabaseRow[]>();
  const requirementsByProcess = new Map<string, DatabaseRow[]>();
  const auditByProcess = new Map<string, DatabaseRow[]>();
  const reopenByProcess = new Map<string, DatabaseRow[]>();
  const movementsByProcess = new Map<string, DatabaseRow[]>();
  const dispatchesByProcess = new Map<string, DatabaseRow[]>();
  const messagesByProcess = new Map<string, DatabaseRow[]>();
  const markersByProcess = new Map<string, DatabaseRow[]>();
  for (const guide of guidesResult.data ?? []) {
    const list = guidesByProcess.get(guide.process_id) ?? [];
    list.push(guide);
    guidesByProcess.set(guide.process_id, list);
  }
  for (const item of partiesResult.data ?? []) {
    const list = partiesByProcess.get(item.process_id) ?? [];
    list.push(item);
    partiesByProcess.set(item.process_id, list);
  }
  for (const item of documentsResult.data ?? []) {
    const list = docsByProcess.get(item.process_id) ?? [];
    list.push(item);
    docsByProcess.set(item.process_id, list);
  }
  for (const item of requirementsResult.data ?? []) {
    const list = requirementsByProcess.get(item.process_id) ?? [];
    list.push(item);
    requirementsByProcess.set(item.process_id, list);
  }
  for (const item of auditResult.data ?? []) {
    const list = auditByProcess.get(item.process_id) ?? [];
    list.push(item);
    auditByProcess.set(item.process_id, list);
  }
  for (const item of reopenResult.data ?? []) {
    const list = reopenByProcess.get(item.process_id) ?? [];
    list.push(item);
    reopenByProcess.set(item.process_id, list);
  }
  for (const item of movementsResult.data ?? []) {
    const list = movementsByProcess.get(item.process_id) ?? [];
    list.push(item);
    movementsByProcess.set(item.process_id, list);
  }
  for (const item of dispatchesResult.data ?? []) {
    const list = dispatchesByProcess.get(item.process_id) ?? [];
    list.push(item);
    dispatchesByProcess.set(item.process_id, list);
  }
  for (const item of processMessagesResult.data ?? []) {
    const list = messagesByProcess.get(item.process_id) ?? [];
    list.push(item);
    messagesByProcess.set(item.process_id, list);
  }
  for (const item of markersResult.data ?? []) {
    if (!isOwnProcessMarker(item,markerIdentity)) continue;
    const list = markersByProcess.get(item.process_id) ?? [];
    list.push(item);
    markersByProcess.set(item.process_id, list);
  }

  const ownerRequests: OwnerProjectRequest[] = (ownerRequestsResult.data ?? []).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    ownerUserId: (isNeonBackend ? row.owner_profile_id : null) ?? row.owner_user_id,
    professionalUserId: (isNeonBackend ? row.professional_profile_id : null) ?? row.professional_user_id,
    status: row.status ?? "pending",
    requestedAt: row.requested_at ?? row.created_at ?? new Date().toISOString(),
    respondedAt: row.responded_at ?? null,
    respondedBy: (isNeonBackend ? row.responded_by_profile_id : null) ?? row.responded_by ?? null,
    notes: row.notes ?? undefined,
  }));

  const ownerLinks: OwnerProjectLink[] = (ownerLinksResult.data ?? []).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    ownerUserId: (isNeonBackend ? row.owner_profile_id : null) ?? row.owner_user_id,
    professionalUserId: (isNeonBackend ? row.professional_profile_id : null) ?? row.professional_user_id,
    chatEnabled: row.chat_enabled ?? true,
    linkedAt: row.linked_at ?? row.created_at ?? new Date().toISOString(),
    linkedBy: (isNeonBackend ? row.linked_by_profile_id : null) ?? row.linked_by ?? null,
  }));

  const ownerMessages: OwnerProfessionalMessage[] = (ownerMessagesResult.data ?? []).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    ownerUserId: (isNeonBackend ? row.owner_profile_id : null) ?? row.owner_user_id,
    professionalUserId: (isNeonBackend ? row.professional_profile_id : null) ?? row.professional_user_id,
    senderUserId: (isNeonBackend ? row.sender_profile_id : null) ?? row.sender_user_id,
    message: row.message,
    createdAt: row.created_at ?? new Date().toISOString(),
    readAt: row.read_at ?? null,
    isSystemMessage: row.is_system_message ?? false,
  }));

  const plans: PlanItem[] = (plansResult.data ?? []).map((row) => ({
    id: row.id,
    accountLevel: row.account_level ?? row.name ?? "Custom",
    name: row.name ?? "Plano",
    subtitle: row.subtitle ?? "",
    description: row.description ?? "",
    price: Number(row.price ?? 0),
    billingCycle:
      row.billing_cycle === "anual" || row.billing_cycle === "personalizado"
        ? row.billing_cycle
        : "mensal",
    badge: row.badge ?? "",
    badgeVariant: row.badge_variant ?? "default",
    featuresIncluded: Array.isArray(row.features_included) ? row.features_included : [],
    featuresExcluded: Array.isArray(row.features_excluded) ? row.features_excluded : [],
    modulesIncluded: Array.isArray(row.modules_included) ? row.modules_included : [],
    maxUsers: row.max_users ?? null,
    maxProcesses: row.max_processes ?? null,
    maxDepartments: row.max_departments ?? null,
    maxStorageGb: row.max_storage_gb ?? null,
    isFeatured: Boolean(row.is_featured ?? false),
    isActive: Boolean(row.is_active ?? row.is_enabled ?? true),
    isPublic: Boolean(row.is_public ?? false),
    isInternalOnly: Boolean(row.is_internal_only ?? false),
    isCustom: Boolean(row.is_custom ?? false),
    isVisibleInMaster: Boolean(row.is_visible_in_master ?? true),
    displayOrder: Number(row.display_order ?? 0),
    accentColor: row.accent_color ?? "#1d4ed8",
    notes: row.notes ?? "",
    createdAt: row.created_at ?? new Date().toISOString(),
    updatedAt: row.updated_at ?? row.created_at ?? new Date().toISOString(),
  }));

  const planAssignments: ClientPlanAssignment[] = (planAssignmentsResult.data ?? []).map((row) => ({
    id: row.id,
    municipalityId: row.municipality_id,
    planId: row.plan_id,
    contractStatus: row.contract_status ?? "rascunho",
    startsAt: row.starts_at ?? "",
    endsAt: row.ends_at ?? "",
    billingCycle:
      row.billing_cycle === "anual" || row.billing_cycle === "personalizado"
        ? row.billing_cycle
        : "mensal",
    billingNotes: row.billing_notes ?? "",
    customPrice: row.custom_price ?? null,
    isCustom: Boolean(row.is_custom ?? false),
    createdAt: row.created_at ?? new Date().toISOString(),
    updatedAt: row.updated_at ?? row.created_at ?? new Date().toISOString(),
  }));

  const mappedTenantsFromLegacy: Tenant[] = tenantRows.map((tenant) => {
    const branding = brandingByTenant.get(tenant.id);
    const tenantMemberships = (membershipsResult.data ?? []).filter((item) => item.tenant_id === tenant.id);
    const tenantProcesses = processRows.filter((item) => item.tenant_id === tenant.id);

    return {
      id: tenant.id,
      name: tenant.display_name,
      city: tenant.city,
      state: tenant.state,
      status: tenant.status === "encerrado" ? "suspenso" : tenant.status,
      plan:
        plans.find((plan) =>
          planAssignments.some((assignment) => assignment.municipalityId === tenant.id && assignment.planId === plan.id),
        )?.name ?? "Plano institucional",
      activeModules: [],
      users: tenantMemberships.length,
      processes: tenantProcesses.length,
      revenue: 0,
      subdomain: tenant.subdomain ?? "",
      theme: {
        primary: branding?.primary_color ?? "#123a58",
        accent: branding?.accent_color ?? "#5ee8d9",
      },
    };
  });

  const mappedSettingsFromLegacy: TenantSettings[] = tenantRows.map((tenant) => {
    const branding = brandingByTenant.get(tenant.id);
    const settings = settingsByTenant.get(tenant.id);
    const legacyExtra =
      settings && typeof settings === "object" ? (settings as Record<string, unknown>) : {};
    return {
      tenantId: tenant.id,
      cnpj: settings?.cnpj ?? tenant.cnpj ?? "",
      endereco: settings?.endereco ?? "",
      telefone: settings?.telefone ?? "",
      email: settings?.email ?? "",
      site: settings?.site ?? "",
      secretariaResponsavel: settings?.secretaria_responsavel ?? branding?.hero_subtitle ?? "",
      diretoriaResponsavel: settings?.diretoria_responsavel ?? "",
      diretoriaTelefone: settings?.diretoria_telefone ?? "",
      diretoriaEmail: settings?.diretoria_email ?? "",
      horarioAtendimento: settings?.horario_atendimento ?? "",
      brasaoUrl: settings?.brasao_url ?? "",
      bandeiraUrl: settings?.bandeira_url ?? "",
      logoUrl: settings?.logo_url ?? branding?.logo_url ?? "",
      imagemHeroUrl: settings?.imagem_hero_url ?? "",
      resumoPlanoDiretor: settings?.resumo_plano_diretor ?? "",
      resumoUsoSolo: settings?.resumo_uso_solo ?? "",
      leisComplementares: settings?.leis_complementares ?? "",
      linkPortalCliente:
        settings?.link_portal_cliente ??
        buildMunicipalityPortalUrl({
          subdomain: tenant.subdomain,
          customDomain: tenant.customDomain,
        }),
      protocoloPrefixo: settings?.protocolo_prefixo ?? "SIG",
      guiaPrefixo: settings?.guia_prefixo ?? "DAM",
      chavePix: settings?.chave_pix ?? "",
      beneficiarioArrecadacao: settings?.beneficiario_arrecadacao ?? tenant.display_name,
      contractNumber: settings?.contract_number ?? "",
      contractStart: settings?.contract_start ?? "",
      contractEnd: settings?.contract_end ?? "",
      monthlyFee: Number(settings?.monthly_fee ?? 0),
      setupFee: Number(settings?.setup_fee ?? 0),
      signatureMode: settings?.signature_mode ?? "eletronica",
      clientDeliveryLink:
        settings?.client_delivery_link ??
        buildMunicipalityPortalUrl({
          subdomain: tenant.subdomain,
          customDomain: tenant.customDomain,
        }),
      logoScale: Number(settings?.logo_scale ?? branding?.logo_scale ?? branding?.header_logo_scale ?? 1),
      logoOffsetX: Number(settings?.logo_offset_x ?? branding?.logo_offset_x ?? branding?.header_logo_offset_x ?? 0),
      logoOffsetY: Number(settings?.logo_offset_y ?? branding?.logo_offset_y ?? branding?.header_logo_offset_y ?? 0),
      headerLogoScale: Number(settings?.header_logo_scale ?? branding?.header_logo_scale ?? settings?.logo_scale ?? branding?.logo_scale ?? 1),
      headerLogoOffsetX: Number(settings?.header_logo_offset_x ?? branding?.header_logo_offset_x ?? settings?.logo_offset_x ?? branding?.logo_offset_x ?? 0),
      headerLogoOffsetY: Number(settings?.header_logo_offset_y ?? branding?.header_logo_offset_y ?? settings?.logo_offset_y ?? branding?.logo_offset_y ?? 0),
      footerLogoScale: Number(settings?.footer_logo_scale ?? branding?.footer_logo_scale ?? settings?.logo_scale ?? branding?.logo_scale ?? 1),
      footerLogoOffsetX: Number(settings?.footer_logo_offset_x ?? branding?.footer_logo_offset_x ?? settings?.logo_offset_x ?? branding?.logo_offset_x ?? 0),
      footerLogoOffsetY: Number(settings?.footer_logo_offset_y ?? branding?.footer_logo_offset_y ?? settings?.logo_offset_y ?? branding?.logo_offset_y ?? 0),
      logoAlt: settings?.logo_alt ?? branding?.logo_alt ?? `Logo institucional de ${tenant.display_name}`,
      logoUpdatedAt: settings?.logo_updated_at ?? branding?.logo_updated_at ?? "",
      logoUpdatedBy: normalizeUuid(settings?.logo_updated_by ?? branding?.logo_updated_by) ?? "",
      logoFrameMode: settings?.logo_frame_mode ?? branding?.logo_frame_mode ?? branding?.header_logo_frame_mode ?? "soft-square",
      logoFitMode: settings?.logo_fit_mode ?? branding?.logo_fit_mode ?? branding?.header_logo_fit_mode ?? "contain",
      headerLogoFrameMode: settings?.header_logo_frame_mode ?? branding?.header_logo_frame_mode ?? settings?.logo_frame_mode ?? branding?.logo_frame_mode ?? "soft-square",
      headerLogoFitMode: settings?.header_logo_fit_mode ?? branding?.header_logo_fit_mode ?? settings?.logo_fit_mode ?? branding?.logo_fit_mode ?? "contain",
      footerLogoFrameMode: settings?.footer_logo_frame_mode ?? branding?.footer_logo_frame_mode ?? settings?.logo_frame_mode ?? branding?.logo_frame_mode ?? "soft-square",
      footerLogoFitMode: settings?.footer_logo_fit_mode ?? branding?.footer_logo_fit_mode ?? settings?.logo_fit_mode ?? branding?.logo_fit_mode ?? "contain",
      planoDiretorArquivoNome: settings?.plano_diretor_arquivo_nome ?? "",
      planoDiretorArquivoUrl: settings?.plano_diretor_arquivo_url ?? "",
      usoSoloArquivoNome: settings?.uso_solo_arquivo_nome ?? "",
      usoSoloArquivoUrl: settings?.uso_solo_arquivo_url ?? "",
      leisArquivoNome: settings?.leis_arquivo_nome ?? "",
      leisArquivoUrl: settings?.leis_arquivo_url ?? "",
      adminContacts: normalizeAdminContacts(legacyExtra.admin_contacts),
      taxaProtocolo: Number(settings?.taxa_protocolo ?? 35.24),
      taxaIssPorMetroQuadrado: Number(settings?.taxa_iss_por_metro_quadrado ?? 0),
      issStageEnabled:
        typeof legacyExtra.iss_stage_enabled === "boolean"
          ? legacyExtra.iss_stage_enabled
          : true,
      issRateProfiles:
        Array.isArray(legacyExtra.iss_rate_profiles) && legacyExtra.iss_rate_profiles.length > 0
          ? (legacyExtra.iss_rate_profiles as TenantSettings["issRateProfiles"])
          : undefined,
      taxaAprovacaoFinal: Number(settings?.taxa_aprovacao_final ?? 0),
      approvalAliquotPercent:
        typeof legacyExtra.approval_aliquot_percent === "number"
          ? legacyExtra.approval_aliquot_percent
          : 5,
      finalApprovalFeeEnabled:
        typeof legacyExtra.final_approval_fee_enabled === "boolean"
          ? legacyExtra.final_approval_fee_enabled
          : true,
      constructionGuideIssuerMode:
        legacyExtra.construction_guide_issuer_mode === "financeiro" ||
        legacyExtra.construction_guide_issuer_mode === "ambos"
          ? (legacyExtra.construction_guide_issuer_mode as "financeiro" | "ambos")
          : "analise",
      approvalRateProfiles:
        Array.isArray(legacyExtra.approval_rate_profiles) && legacyExtra.approval_rate_profiles.length > 0
          ? (legacyExtra.approval_rate_profiles as TenantSettings["approvalRateProfiles"])
          : undefined,
      registroProfissionalObrigatorio: Boolean(settings?.registro_profissional_obrigatorio ?? true),
    };
  });

  // Avoid O(municipalities × profiles × processes) on the Master bootstrap.
  // Precompute the totals once; each Prefecture lookup becomes O(1).
  const profileCountByMunicipality = new Map<string, number>();
  for (const profile of profilesResult.data ?? []) {
    if (profile.deleted_at || !profile.municipality_id) continue;
    const key = String(profile.municipality_id);
    profileCountByMunicipality.set(key, (profileCountByMunicipality.get(key) ?? 0) + 1);
  }
  const processCountByMunicipality = new Map<string, number>();
  for (const process of processRows) {
    const key = String(process.municipality_id ?? process.tenant_id ?? "");
    if (key) processCountByMunicipality.set(key, (processCountByMunicipality.get(key) ?? 0) + 1);
  }

  const mappedTenantsFromMunicipalities: Tenant[] = municipalityRows.map((municipality) => {
    const branding = brandingByMunicipality.get(municipality.id);
    const settings = settingsByMunicipality.get(municipality.id);
    const general =
      settings?.general_settings && typeof settings.general_settings === "object"
        ? (settings.general_settings as Record<string, unknown>)
        : {};
    const municipalityName = resolveMunicipalityName(municipality);
    const municipalityCity = resolveMunicipalityCity(municipality, general);
    const municipalityUserCount = profileCountByMunicipality.get(String(municipality.id)) ?? 0;
    const municipalityProcessCount = processCountByMunicipality.get(String(municipality.id)) ?? 0;
    const activeModules =
      Array.isArray(general.legacy_modules_enabled)
        ? general.legacy_modules_enabled
            .filter(
              (item): item is { is_enabled?: boolean; module_id?: string } =>
                Boolean(item) && typeof item === "object" && !Array.isArray(item),
            )
            .filter((item) => item.is_enabled && typeof item.module_id === "string")
            .map((item) => item.module_id)
        : [];

    return {
      id: municipality.id,
      name: municipalityName,
      city: municipalityCity,
      state: municipality.state,
      status:
        municipality.status === "blocked" || municipality.status === "inactive"
          ? "suspenso"
          : municipality.status === "implementation"
            ? "implantacao"
            : "ativo",
      plan:
        plans.find((plan) =>
          planAssignments.some((assignment) => assignment.municipalityId === municipality.id && assignment.planId === plan.id),
        )?.name ?? "Plano institucional",
      activeModules,
      users: municipalityUserCount,
      processes: municipalityProcessCount,
      revenue: typeof general.monthly_fee === "number" ? general.monthly_fee : 0,
      subdomain: municipality.subdomain ?? municipality.slug ?? "",
      theme: {
        primary: branding?.primary_color ?? "#123a58",
        accent: branding?.accent_color ?? "#5ee8d9",
      },
    };
  });

  const mappedSettingsFromMunicipalities: TenantSettings[] = municipalityRows.map((municipality) => {
    const branding = brandingByMunicipality.get(municipality.id);
    const settings = settingsByMunicipality.get(municipality.id);
    const general =
      settings?.general_settings && typeof settings.general_settings === "object"
        ? (settings.general_settings as Record<string, unknown>)
        : {};
    const municipalityName = resolveMunicipalityName(municipality);

    return {
      tenantId: municipality.id,
      cnpj:
        (typeof general.cnpj === "string" && general.cnpj) ||
        (typeof municipality.cnpj === "string" ? municipality.cnpj : "") ||
        "",
      cep: typeof general.postal_code === "string" ? general.postal_code : "",
      endereco: municipality.address ?? "",
      telefone: resolveMunicipalityPhone(municipality),
      email: resolveMunicipalityEmail(municipality),
      site: municipality.custom_domain ?? (typeof general.site === "string" ? general.site : ""),
      secretariaResponsavel: municipality.secretariat_name ?? "",
      secretariaTelefone:
        typeof general.secretariat_phone === "string" ? general.secretariat_phone : "",
      secretariaEmail:
        typeof general.secretariat_email === "string" ? general.secretariat_email : "",
      diretoriaResponsavel: typeof general.directorship === "string" ? general.directorship : "",
      diretoriaTelefone: typeof general.directorship_phone === "string" ? general.directorship_phone : "",
      diretoriaEmail: typeof general.directorship_email === "string" ? general.directorship_email : "",
      departmentOwnership:
        general.department_ownership && typeof general.department_ownership === "object"
          ? (general.department_ownership as TenantSettings["departmentOwnership"])
          : undefined,
      footerContactSource:
        general.footer_contact_source === "secretaria" ? "secretaria" : "diretoria",
      horarioAtendimento: typeof general.office_hours === "string" ? general.office_hours : "",
      brasaoUrl: branding?.coat_of_arms_url ?? "",
      bandeiraUrl: typeof general.bandeira_url === "string" ? general.bandeira_url : "",
      logoUrl: branding?.logo_url ?? "",
      imagemHeroUrl: typeof general.imagem_hero_url === "string" ? general.imagem_hero_url : "",
      resumoPlanoDiretor: typeof general.resumo_plano_diretor === "string" ? general.resumo_plano_diretor : "",
      resumoUsoSolo: typeof general.resumo_uso_solo === "string" ? general.resumo_uso_solo : "",
      leisComplementares: typeof general.leis_complementares === "string" ? general.leis_complementares : "",
      linkPortalCliente:
        (typeof general.link_portal_cliente === "string" && general.link_portal_cliente) ||
        buildMunicipalityPortalUrl({
          subdomain: municipality.subdomain,
          customDomain: municipality.custom_domain ?? "",
        }),
      protocoloPrefixo: settings?.protocol_prefix ?? "SIG",
      guiaPrefixo: settings?.guide_prefix ?? "DAM",
      chavePix: readGeneralOptionalString(general, ["chave_pix", "pix_key"]),
      beneficiarioArrecadacao:
        readGeneralOptionalString(general, ["beneficiario_arrecadacao", "settlement_beneficiary"]) || municipalityName,
      pixEnabled:
        typeof general.pix_enabled === "boolean" ? general.pix_enabled : true,
      pixKeyType:
        typeof general.pix_key_type === "string" &&
        ["cpf", "cnpj", "email", "phone", "random"].includes(general.pix_key_type)
          ? (general.pix_key_type as TenantSettings["pixKeyType"])
          : "cnpj",
      pixMerchantCity: readGeneralOptionalString(general, ["pix_merchant_city"]),
      bankCode: readGeneralOptionalString(general, ["bank_code"]),
      bankName: readGeneralOptionalString(general, ["bank_name"]),
      bankAgency: readGeneralOptionalString(general, ["bank_agency"]),
      bankAgencyDigit: readGeneralOptionalString(general, ["bank_agency_digit"]),
      bankAccount: readGeneralOptionalString(general, ["bank_account"]),
      bankAccountDigit: readGeneralOptionalString(general, ["bank_account_digit"]),
      bankBeneficiaryDocument: readGeneralOptionalString(general, ["bank_beneficiary_document"]),
      bankCollectionMode:
        typeof general.bank_collection_mode === "string" &&
        ["manual", "agreement", "api"].includes(general.bank_collection_mode)
          ? (general.bank_collection_mode as TenantSettings["bankCollectionMode"])
          : "manual",
      bankAgreementCode: readGeneralOptionalString(general, ["bank_agreement_code"]),
      bankWallet: readGeneralOptionalString(general, ["bank_wallet"]),
      bankInstructions: readGeneralOptionalString(general, ["bank_instructions"]),
      paymentProvider:
        typeof general.payment_provider === "string" &&
        ["mercado_pago", "bank_direct", "manual"].includes(general.payment_provider)
          ? (general.payment_provider as TenantSettings["paymentProvider"])
          : "mercado_pago",
      paymentProviderEnvironment:
        typeof general.payment_provider_environment === "string" &&
        ["test", "production"].includes(general.payment_provider_environment)
          ? (general.payment_provider_environment as TenantSettings["paymentProviderEnvironment"])
          : "test",
      paymentAuthenticationMode:
        typeof general.payment_authentication_mode === "string" &&
        ["automatic", "manual"].includes(general.payment_authentication_mode)
          ? (general.payment_authentication_mode as TenantSettings["paymentAuthenticationMode"])
          : "automatic",
      contractNumber: typeof general.contract_number === "string" ? general.contract_number : "",
      contractStart: typeof general.contract_start === "string" ? general.contract_start : "",
      contractEnd: typeof general.contract_end === "string" ? general.contract_end : "",
      monthlyFee: typeof general.monthly_fee === "number" ? general.monthly_fee : 0,
      setupFee: typeof general.setup_fee === "number" ? general.setup_fee : 0,
      signatureMode:
        typeof general.signature_mode === "string" && ["eletronica", "manual", "icp_brasil"].includes(general.signature_mode)
          ? (general.signature_mode as TenantSettings["signatureMode"])
          : "eletronica",
      clientDeliveryLink:
        (typeof general.client_delivery_link === "string" && general.client_delivery_link) ||
        buildMunicipalityPortalUrl({
          subdomain: municipality.subdomain,
          customDomain: municipality.custom_domain ?? "",
        }),
      logoScale: typeof general.logo_scale === "number" ? general.logo_scale : 1,
      logoOffsetX: typeof general.logo_offset_x === "number" ? general.logo_offset_x : 0,
      logoOffsetY: typeof general.logo_offset_y === "number" ? general.logo_offset_y : 0,
      headerLogoScale: typeof general.header_logo_scale === "number" ? general.header_logo_scale : 1,
      headerLogoOffsetX: typeof general.header_logo_offset_x === "number" ? general.header_logo_offset_x : 0,
      headerLogoOffsetY: typeof general.header_logo_offset_y === "number" ? general.header_logo_offset_y : 0,
      footerLogoScale: typeof general.footer_logo_scale === "number" ? general.footer_logo_scale : 1,
      footerLogoOffsetX: typeof general.footer_logo_offset_x === "number" ? general.footer_logo_offset_x : 0,
      footerLogoOffsetY: typeof general.footer_logo_offset_y === "number" ? general.footer_logo_offset_y : 0,
      logoAlt: `Logo institucional de ${municipalityName}`,
      logoUpdatedAt: branding?.updated_at ?? "",
      logoUpdatedBy: "",
      logoFrameMode: "soft-square",
      logoFitMode: "contain",
      headerLogoFrameMode: "soft-square",
      headerLogoFitMode: "contain",
      footerLogoFrameMode: "soft-square",
      footerLogoFitMode: "contain",
      planoDiretorArquivoNome: readGeneralOptionalString(general, [
        "plano_diretor_arquivo_nome",
        "plan_file_name",
      ]),
      planoDiretorArquivoUrl: readGeneralOptionalString(general, ["plano_diretor_arquivo_url", "plan_file_url"]),
      usoSoloArquivoNome: readGeneralOptionalString(general, ["uso_solo_arquivo_nome"]),
      usoSoloArquivoUrl: readGeneralOptionalString(general, ["uso_solo_arquivo_url"]),
      zoneamentoArquivoNome: readGeneralOptionalString(general, [
        "zoneamento_arquivo_nome",
        "zoning_map_file_name",
      ]),
      zoneamentoArquivoUrl: readGeneralOptionalString(general, [
        "zoneamento_arquivo_url",
        "zoning_map_file_url",
      ]),
      leisArquivoNome: readGeneralOptionalString(general, ["leis_arquivo_nome", "complementary_laws_file_name"]),
      leisArquivoUrl: readGeneralOptionalString(general, ["leis_arquivo_url", "complementary_laws_file_url"]),
      adminContacts: normalizeAdminContacts(general.admin_contacts),
      taxaProtocolo: readGeneralNumber(general, ["taxa_protocolo", "fee_protocol"], 35.24),
      taxaIssPorMetroQuadrado: readGeneralNumber(general, ["taxa_iss_por_metro_quadrado", "fee_iss_m2"], 0),
      issStageEnabled:
        typeof general.iss_stage_enabled === "boolean" ? general.iss_stage_enabled : true,
      issRateProfiles:
        Array.isArray(general.iss_rate_profiles) && general.iss_rate_profiles.length > 0
          ? (general.iss_rate_profiles as TenantSettings["issRateProfiles"])
          : undefined,
      taxaAprovacaoFinal: readGeneralNumber(general, ["taxa_aprovacao_final", "fee_final_approval"], 0),
      approvalAliquotPercent: readGeneralNumber(general, ["approval_aliquot_percent"], 5),
      finalApprovalFeeEnabled:
        typeof general.final_approval_fee_enabled === "boolean"
          ? general.final_approval_fee_enabled
          : true,
      constructionGuideIssuerMode:
        general.construction_guide_issuer_mode === "financeiro" ||
        general.construction_guide_issuer_mode === "ambos"
          ? (general.construction_guide_issuer_mode as "financeiro" | "ambos")
          : "analise",
      approvalRateProfiles:
        Array.isArray(general.approval_rate_profiles) && general.approval_rate_profiles.length > 0
          ? (general.approval_rate_profiles as TenantSettings["approvalRateProfiles"])
          : undefined,
      registroProfissionalObrigatorio: settings?.require_professional_registration ?? true,
    };
  });

  // Municipalities is the canonical model. Legacy tenants are admitted only
  // for IDs that have not yet been migrated, preventing duplicate/conflicting
  // representations of the same Prefeitura during the transition.
  const municipalityIds = new Set(mappedTenantsFromMunicipalities.map((item) => item.id));
  const tenants: Tenant[] = [
    ...mappedTenantsFromMunicipalities,
    ...mappedTenantsFromLegacy.filter((item) => !municipalityIds.has(item.id)),
  ];

  const municipalitySettingsIds = new Set(
    mappedSettingsFromMunicipalities.map((item) => item.tenantId),
  );
  const tenantSettings: TenantSettings[] = [
    ...mappedSettingsFromMunicipalities,
    ...mappedSettingsFromLegacy.filter(
      (item) => !municipalitySettingsIds.has(item.tenantId),
    ),
  ];

  const userProfiles: UserProfile[] = await Promise.all((profilesResult.data ?? []).map(async (profile) => ({
    userId: (isNeonBackend ? profile.id : profile.user_id) ?? profile.id,
    fullName: profile.full_name ?? "",
    email: profile.email ?? "",
    phone: profile.phone ?? "",
    cpfCnpj: profile.cpf_cnpj ?? "",
    rg: profile.rg ?? "",
    birthDate: profile.birth_date ?? "",
    professionalType: profile.professional_type ?? "",
    registrationNumber: profile.registration_number ?? "",
    companyName: profile.company_name ?? "",
    addressLine: profile.address_line ?? "",
    addressNumber: profile.address_number ?? "",
    addressComplement: profile.address_complement ?? "",
    neighborhood: profile.neighborhood ?? "",
    city: profile.city ?? "",
    state: profile.state ?? "",
    zipCode: profile.zip_code ?? "",
    avatarUrl: await resolveStoredProfileAvatar(profile.avatar_url ?? ""),
    avatarStorageRef: profile.avatar_url ?? "",
    avatarScale: Number(profile.avatar_scale ?? 1),
    avatarOffsetX: Number(profile.avatar_offset_x ?? 0),
    avatarOffsetY: Number(profile.avatar_offset_y ?? 0),
    useAvatarInHeader: Boolean(profile.use_avatar_in_header ?? false),
    bio: profile.bio ?? "",
  })));

  const membershipUsers: SessionUser[] = (membershipsResult.data ?? []).map((membership) => {
    const role = roleById.get(membership.role_id);
    const profile =
      (membership.profile_id ? profileById.get(membership.profile_id) : null) ??
      (membership.user_id ? profileByUser.get(membership.user_id) : null);
    const canonicalUserId =
      (isNeonBackend ? membership.profile_id ?? profile?.id : membership.user_id) ??
      membership.profile_id ??
      profile?.id ??
      membership.user_id;
    const departmentName =
      (profile?.department_id ? departmentById.get(profile.department_id)?.name : "") ||
      membership.department || "";
    const roleCode = resolveDepartmentBackedRole(
      isNeonBackend && profile?.role ? profile.role : role?.code ?? profile?.role, departmentName);
    const accountStatus =
      profile?.account_status === "blocked" || membership.account_status === "blocked" || membership.blocked_at
        ? "blocked"
        : profile?.account_status === "inactive" || membership.account_status === "inactive" || membership.deleted_at
          ? "inactive"
          : "active";

    return {
      id: canonicalUserId,
      name: profile?.full_name ?? profile?.email ?? "Usuario",
      role: roleCode,
      accessLevel: storedAccessLevel(membership.level_name, roleCode),
      tenantId: membership.tenant_id,
      municipalityId: profile?.municipality_id ?? membership.tenant_id,
      title:
        ["prefeitura_admin", "prefeitura_supervisor", "analista", "financeiro", "fiscal", "setor_intersetorial"].includes(roleCode)
          ? (isConfirmedMunicipalPosition(membership.position_title) ? (membership.position_title || "").trim() : "")
          : membership.position_title || (
              ["profissional_externo", "property_owner", "proprietario_consulta"].includes(roleCode)
                ? profile?.professional_type || role?.label || ""
                : role?.label || membership.queue_name || ""
            ),
      profileLabel:
        membership.profile_label ||
        (
          ["profissional_externo", "property_owner", "proprietario_consulta"].includes(roleCode)
            ? profile?.professional_type || membership.department || role?.label || ""
            : ""
        ),
      email: profile?.email ?? "",
      accountStatus,
      userType:
        membership.user_type ??
        (roleCode === "profissional_externo" ||
        roleCode === "proprietario_consulta" ||
        roleCode === "property_owner"
          ? "Externo"
          : "Interno"),
      department: departmentName,
      createdAt: membership.created_at ? new Date(membership.created_at).toLocaleString("pt-BR") : "",
      lastAccessAt: (() => {
        const rawLastAccess =
          lastAccessByProfileId.get(String(profile?.id ?? membership.profile_id ?? "")) ||
          membership.last_access_at ||
          profile?.last_access_at ||
          "";
        return rawLastAccess ? new Date(rawLastAccess).toLocaleString("pt-BR") : "";
      })(),
      blockedAt: profile?.blocked_at ?? membership.blocked_at ?? null,
      blockedBy: normalizeUuid(profile?.blocked_by ?? membership.blocked_by) ?? null,
      blockReason: profile?.block_reason ?? membership.block_reason ?? null,
      deletedAt: membership.deleted_at ?? null,
    };
  });

  const sessionRoleRank = (role: SessionUser["role"]) => {
    if (role === "master_admin" || role === "master_ops") return 100;
    if (role === "prefeitura_admin") return 90;
    if (role === "prefeitura_supervisor") return 80;
    if (role === "analista" || role === "financeiro" || role === "setor_intersetorial" || role === "fiscal") return 60;
    if (role === "profissional_externo") return 30;
    if (role === "property_owner" || role === "proprietario_consulta") return 20;
    return 10;
  };

  const dedupedMembershipUsers = new Map<string, SessionUser>();
  for (const user of membershipUsers) {
    if (!user.id) continue;
    const scopeId = user.municipalityId ?? user.tenantId ?? "";
    const key = `${user.id}:${scopeId}`;
    const current = dedupedMembershipUsers.get(key);

    if (
      !current ||
      sessionRoleRank(user.role) > sessionRoleRank(current.role) ||
      (
        sessionRoleRank(user.role) === sessionRoleRank(current.role) &&
        user.accessLevel > current.accessLevel
      )
    ) {
      dedupedMembershipUsers.set(key, user);
    }
  }

  let sessionUsers: SessionUser[] = Array.from(dedupedMembershipUsers.values());

    const linkedUserIds = new Set(sessionUsers.map((user) => user.id));
  for (const profile of profilesResult.data ?? []) {
    const canonicalUserId = (isNeonBackend ? profile.id : profile.user_id) ?? profile.id;
    if (!canonicalUserId || linkedUserIds.has(canonicalUserId) || profile.deleted_at) continue;
    const departmentName =
      (profile.department_id ? departmentById.get(profile.department_id)?.name : "") ||
      "";
    const role = resolveDepartmentBackedRole(profile.role, departmentName);
    sessionUsers.push({
      id: canonicalUserId,
      name: profile.full_name ?? profile.email ?? "Usuário",
      role,
      accessLevel: roleToAccessLevel(role),
      tenantId: profile.municipality_id ?? null,
      municipalityId: profile.municipality_id ?? null,
      title: (rolesResult.data ?? []).find((item) => item.code === role)?.label ?? role,
      profileLabel: "",
      email: profile.email ?? "",
      accountStatus: profile.account_status === "blocked" || profile.account_status === "inactive" ? profile.account_status : "active",
      userType: ["profissional_externo", "property_owner", "proprietario_consulta"].includes(role) ? "Externo" : "Interno",
      department: departmentName,
      createdAt: profile.created_at ? new Date(profile.created_at).toLocaleString("pt-BR") : "",
      lastAccessAt: (() => {
        const rawLastAccess =
          lastAccessByProfileId.get(String(profile.id ?? "")) ||
          profile.last_access_at ||
          "";
        return rawLastAccess ? new Date(rawLastAccess).toLocaleString("pt-BR") : "";
      })(),
      blockedAt: profile.blocked_at ?? null,
      blockedBy: normalizeUuid(profile.blocked_by) ?? null,
      blockReason: profile.block_reason ?? null,
      deletedAt: null,
    });
  }

  // Server verifies the caller\u0027s municipal admin role and limits every
  // returned row to their one municipality. This is read-only display data,
  // never an authorization source for permitting routes or writes.
  if (isNeonBackend && !municipalRegistryResult.error && municipalRegistryResult.data) {
    try {
      const verified = parseVerifiedMunicipalUserRegistry(municipalRegistryResult.data);
      sessionUsers = reconcileVerifiedMunicipalUsers(sessionUsers, verified);
      if (verified) {
        for (const user of verified.users) {
          if (userProfiles.some((profile) => profile.userId === user.id)) continue;
          userProfiles.push({
            userId: user.id, fullName: user.name, email: user.email,
            phone: "", cpfCnpj: "", rg: "", birthDate: "", professionalType: "",
            registrationNumber: "", companyName: "", addressLine: "", addressNumber: "",
            addressComplement: "", neighborhood: "", city: "", state: "", zipCode: "",
            avatarUrl: "", avatarStorageRef: "", bio: "",
          });
        }
      }
    } catch (registryError) {
      console.warn("[SIGAPRO][CadastroMunicipal] Resposta protegida rejeitada.", registryError);
    }
  }

  const processes: ProcessRecord[] = processRows.map((process) => {
    const property = propertyById.get(process.property_id);
    const constructionPermit = constructionPermitByProcess.get(String(process.id));
    const constructionPermitStage = constructionPermit
      ? constructionPermit.status === "signed"
        ? "Alvará de Construção emitido"
        : constructionPermit.status === "manual_signature"
          ? "Alvará de Construção — assinatura manual"
          : constructionPermit.status === "awaiting_director"
            ? "Alvará de Construção — aguardando assinatura da Diretoria"
            : "Alvará de Construção — em preparação"
      : "";
    const guideRows = guidesByProcess.get(process.id) ?? [];
    // Cancelled attempts remain in the official ledger/audit, never as payable guides.
    const operationalGuideRows = guideRows.filter((item) =>
      !["cancelada", "cancelado", "canceled", "cancelled"].includes(String(item.status ?? "").trim().toLowerCase()) &&
      ["protocolo", "iss_obra", "aprovacao_final", "habite_se", "initial_protocol", "final_approval"].includes(
        String(item.guide_kind ?? ""),
      ),
    );
    const primaryGuide =
      operationalGuideRows.find((item) =>
        item.guide_kind === "protocolo" || item.guide_kind === "initial_protocol",
      );
    const parties = partiesByProcess.get(process.id) ?? [];
    const documents = docsByProcess.get(process.id) ?? [];
    const requirements = requirementsByProcess.get(process.id) ?? [];
    const auditEntries = auditByProcess.get(process.id) ?? [];
    const reopenEntries = reopenByProcess.get(process.id) ?? [];
    const movements = movementsByProcess.get(process.id) ?? [];
    const dispatches = dispatchesByProcess.get(process.id) ?? [];
    const processMessages = messagesByProcess.get(process.id) ?? [];
    const markers = markersByProcess.get(process.id) ?? [];
    const owner = parties.find((party) => party.party_type === "proprietario");
    const externalLead = parties.find((party) => party.party_type === "profissional_externo");
    const ownerPrivate = owner?.id
      ? privatePartyDataByPartyId.get(String(owner.id))
      : undefined;
    const externalLeadPrivate = externalLead?.id
      ? privatePartyDataByPartyId.get(String(externalLead.id))
      : undefined;
    const creatorProfile =
      (process.created_by_profile_id ? profileById.get(process.created_by_profile_id) : undefined) ??
      (process.created_by ? profileByUser.get(process.created_by) : undefined);
    // A municipal clerk is not an external architect. Internal creators were
    // previously copied into all professional IDs/emails and therefore every
    // clerk-created record looked like an online external application.
    const creatorIsExternalProfessional = [
      "profissional_externo", "professional_external", "professional", "profissional",
    ].includes(String(creatorProfile?.role ?? "").trim().toLowerCase());
    const ownerProfile =
      owner?.profile_id ? profileById.get(owner.profile_id) : undefined;
    const externalLeadProfile =
      (externalLead?.profile_id ? profileById.get(externalLead.profile_id) : undefined) ??
      (externalLead?.user_id ? profileByUser.get(externalLead.user_id) : undefined) ??
      (
        creatorIsExternalProfessional && process.created_by_profile_id
          ? profileById.get(process.created_by_profile_id)
          : undefined
      );

    return {
      id: process.id,
      activityUpdatedAt: process.updated_at ?? process.created_at ?? undefined,
      tenantId: process.tenant_id,
      municipalityId: process.municipality_id ?? process.tenant_id,
      protocol: process.protocol_number,
      externalProtocol: process.external_protocol_number ?? process.protocol_number,
      preProtocol: process.pre_protocol_number ?? undefined,
      preProtocolDisplayNumber: typeof process.preprotocol_display_number==="string" ? process.preprotocol_display_number : undefined,
      clientDraftNumber: typeof process.preprotocol_payload?.clientDraftNumber === "string" ? process.preprotocol_payload.clientDraftNumber : undefined,
      isOfficial: Boolean(process.officialized_at),
      officializedAt: process.officialized_at ?? undefined,
      title: process.title,
      type: process.process_type,
      // The process status is owned by the official workflow. A separately
      // signed construction permit is evidence of a signed artifact, NOT
      // authorization to silently rewrite a process still in technical review.
      // Keep the permit's state in processControl.checkpoint instead.
      status: process.status,
      ownerName: ownerProfile?.full_name ?? owner?.display_name ?? "Nao informado",
      ownerDocument:
        ownerPrivate?.document_number ??
        owner?.document_masked ??
        "***",
      ownerIdentityDocument: ownerPrivate?.identity_document_number ?? "",
      ownerPhone: ownerPrivate?.phone ?? "",
      ownerEmail: ownerPrivate?.email ?? "",
      technicalLead:
        externalLeadProfile?.full_name ??
        externalLead?.display_name ??
        (creatorIsExternalProfessional ? creatorProfile?.full_name : undefined) ??
        "Nao informado",
      ownerProfileId: owner?.profile_id ?? undefined,
      technicalProfileId:
        externalLead?.profile_id ??
        (creatorIsExternalProfessional ? process.created_by_profile_id : undefined),
      createdBy: (isNeonBackend ? process.created_by_profile_id : null) ?? process.created_by,
      createdByProfileId: process.created_by_profile_id ?? undefined,
      createdByUserId: process.created_by ?? creatorProfile?.user_id ?? undefined,
      createdByEmail: creatorProfile?.email ?? undefined,
      createdByRole: creatorProfile?.role ?? undefined,
      professionalProfileId: externalLead?.profile_id ??
        (creatorIsExternalProfessional ? process.created_by_profile_id : undefined),
      professionalUserId: externalLead?.user_id ??
        (creatorIsExternalProfessional ? (process.created_by ?? creatorProfile?.user_id) : undefined),
      professionalEmail: externalLeadProfile?.email ??
        (creatorIsExternalProfessional ? creatorProfile?.email : undefined),
      tags: markers.map((marker) =>
        serializeMarker(String(marker.label ?? "Marcador"), String(marker.color ?? "#2563eb")),
      ),
      address: property?.address ?? "Endereco nao informado",
      notes:
        process.preprotocol_payload &&
        typeof process.preprotocol_payload === "object" &&
        typeof process.preprotocol_payload.notes === "string"
          ? process.preprotocol_payload.notes
          : "",
      property: {
        registration: property?.registry_code ?? "",
        iptu: property?.iptu_code ?? "",
        lot: property?.lot ?? "",
        block: property?.block ?? "",
        area: Number(property?.area_m2 ?? 0),
        usage: property?.usage_type ?? "",
        buildingType: property?.building_type ?? "",
        workType: property?.work_type ?? "",
        constructionStandard: property?.construction_standard ?? "",
      },
      triage: {
        status: (process.triage_status ?? "recebido") as ProcessRecord["triage"]["status"],
        assignedTo: process.triage_assigned_to ?? undefined,
        notes: process.triage_notes ?? undefined,
      },
      analysis: {
        assignedTo:
          (process.analysis_assigned_to_profile_id
            ? profileById.get(String(process.analysis_assigned_to_profile_id))?.full_name
            : undefined) ??
          process.analysis_assigned_to ??
          undefined,
        assignedProfileId: process.analysis_assigned_to_profile_id ?? undefined,
        startedAt: process.analysis_started_at ?? undefined,
        supervisorOverrideProfileId: process.analysis_override_profile_id ?? undefined,
        supervisorOverrideReason: process.analysis_override_reason ?? undefined,
        supervisorOverrideStartedAt: process.analysis_override_started_at ?? undefined,
        supervisorOverrideExpiresAt: process.analysis_override_expires_at ?? undefined,
      },
      checklistType: process.checklist_type ?? process.process_type,
      sla: {
        currentStage: constructionPermitStage || process.sla_stage || "Fluxo em andamento",
        dueDate: process.sla_due_at ? new Date(process.sla_due_at).toLocaleDateString("pt-BR") : "",
        hoursRemaining: process.sla_hours_remaining ?? 0,
        breached: Boolean(process.sla_breached),
      },
      reopenHistory: reopenEntries.map((entry) => ({
        id: entry.id,
        reason: entry.reason,
        actor:
          scopedEventAuthorById.get(`reopen:${entry.id}`)?.actor_name ||
          (entry.actor_profile_id ? profileById.get(String(entry.actor_profile_id))?.full_name : undefined) ||
          ((entry.actor_profile_id || entry.actor_user_id) ? "Identificação não registrada" : "Sistema"),
        at: new Date(entry.created_at).toLocaleString("pt-BR"),
      })),
      documents: buildProcessDocuments(
        process.checklist_type ?? process.process_type,
        documents.map((document) => ({
          id: document.id,
          label: document.title,
          required: Boolean(document.is_required),
          uploaded: hasPersistedProcessDocumentFile(document),
          signed: false,
          reviewStatus: (document.review_status ?? "pendente") as "pendente" | "aprovado" | "rejeitado",
          // Identidade humana para exibicao; profile ID preservado separadamente para auditoria.
          reviewedBy: document.reviewed_by_profile_id
            ? (profileById.get(String(document.reviewed_by_profile_id))?.full_name ||
               profileById.get(String(document.reviewed_by_profile_id))?.email ||
               document.reviewed_by || undefined)
            : (document.reviewed_by ?? undefined),
          reviewedByProfileId: document.reviewed_by_profile_id ?? undefined,
          annotations: Array.isArray(document.annotations) ? document.annotations : [],
          version: document.version ?? 1,
          source: (document.source ?? "profissional") as "profissional" | "prefeitura" | "integracao",
          fileName: document.file_name ?? undefined,
          filePath: document.file_path ?? undefined,
          fileHash: document.file_hash ?? undefined,
          mimeType: document.mime_type ?? undefined,
          sizeLabel: document.size_label ?? undefined,
          fileSizeBytes: document.file_size_bytes == null ? undefined : Number(document.file_size_bytes),
          previewUrl: document.preview_url ?? undefined,
        })),
        process.tenant_id,
      ),
      requirements: requirements.map((item) => ({
        id: item.id,
        title: item.title,
        description: item.description,
        status: item.status,
        createdAt: new Date(item.created_at).toLocaleString("pt-BR"),
        dueDate: item.due_at ? new Date(item.due_at).toLocaleDateString("pt-BR") : "",
        createdBy: item.created_by ?? "Sistema",
        targetName: item.target_name ?? "",
        response: item.response ?? undefined,
        respondedAt: item.responded_at ? new Date(item.responded_at).toLocaleString("pt-BR") : undefined,
        responseBy: item.response_by ?? undefined,
        visibility: item.visibility,
      })),
      timeline: movements.map((movement) => ({
        id: movement.id,
        title: movement.movement_type,
        detail: movement.description,
        visibleToExternal: movement.visible_to_external === true,
        actor:
          scopedEventAuthorById.get(`movement:${movement.id}`)?.actor_name ||
          (movement.actor_profile_id
            ? profileById.get(movement.actor_profile_id)?.full_name ??
              profileById.get(movement.actor_profile_id)?.email
            : null) ||
          ((movement.actor_profile_id || movement.actor_user_id) ? "Identificação não registrada" : "Sistema"),
        at: new Date(movement.created_at).toLocaleString("pt-BR"),
      })),
      auditTrail: auditEntries.map((entry) => ({
        id: entry.id,
        category: entry.category,
        title: entry.title,
        detail: String(entry.detail || "").replace(/^\[documento:[0-9a-f-]{36}\]\s*/i, ""),
        documentId: /^\[documento:([0-9a-f-]{36})\]/i.exec(String(entry.detail || ""))?.[1],
        actorProfileId: entry.actor_profile_id ?? undefined,
        actor:
          scopedEventAuthorById.get(`audit:${entry.id}`)?.actor_name ||
          (entry.actor_profile_id
            ? profileById.get(entry.actor_profile_id)?.full_name ??
              profileById.get(entry.actor_profile_id)?.email
            : null) ||
          ((entry.actor_profile_id || entry.actor_user_id) ? "Identificação não registrada" : "Sistema"),
        visibleToExternal: Boolean(entry.visible_to_external),
        at: new Date(entry.created_at).toLocaleString("pt-BR"),
      })),
      processControl: {
        externalTransitView:
          process.external_transit_view === "restrito" ? "restrito" : "completo",
        currentFolder:
          constructionPermit
            ? "Alvará de Construção"
            : process.current_department ??
              process.current_queue ??
              process.sla_stage ??
              "Fluxo em andamento",
        checkpoint: constructionPermitStage || process.process_checkpoint || undefined,
        onHold: Boolean(process.is_on_hold),
        onHoldReason: process.hold_reason ?? undefined,
      },
      signatures: [],
      dispatches: dispatches.map((dispatch) => {
        // The database may record the signer as a profile ID or a user ID.
        // Resolve both against the official profile directory; do not infer
        // the signer from the assigned analyst or current session.
        const scopedAuthor = scopedDispatchAuthorById.get(String(dispatch.id));
        const recordedActorId = String(
          scopedAuthor?.author_profile_id ??
          dispatch.created_by_profile_id ??
          dispatch.created_by_user_id ??
          dispatch.actor_profile_id ??
          dispatch.actor_user_id ??
          "",
        ).trim();
        const recordedActorProfile = recordedActorId
          ? profileById.get(recordedActorId) ?? profileByUser.get(recordedActorId)
          : undefined;
        const recordedActorName = String(
          scopedAuthor?.author_name ??
          recordedActorProfile?.full_name ??
          recordedActorProfile?.email ??
          dispatch.requested_by_name ??
          dispatch.created_by_name ??
          "",
        ).trim();

        return {
        id: String(dispatch.id),
        from: String(dispatch.from_department ?? ""),
        to: String(dispatch.to_department ?? ""),
        subject: String(dispatch.subject ?? ""),
        dueDate: dispatch.due_at ? new Date(String(dispatch.due_at)).toLocaleDateString("pt-BR") : "",
        createdAt: dispatch.created_at ? new Date(String(dispatch.created_at)).toLocaleString("pt-BR") : "",
        status:
          dispatch.status === "respondido" ||
          dispatch.status === "concluido" ||
          dispatch.status === "devolvido" ||
          dispatch.status === "sobrestado"
            ? dispatch.status
            : "aguardando",
        visibility:
          dispatch.visibility === "externo" || dispatch.visibility === "misto"
            ? dispatch.visibility
            : "interno",
        priority:
          dispatch.priority === "baixa" ||
          dispatch.priority === "alta" ||
          dispatch.priority === "critica"
            ? dispatch.priority
            : "media",
        assignedTo: dispatch.assigned_to ? String(dispatch.assigned_to) : undefined,
        requestedByProfileId: scopedAuthor?.author_profile_id
          ? String(scopedAuthor.author_profile_id)
          : recordedActorProfile?.id
            ? String(recordedActorProfile.id)
            : (dispatch.created_by_profile_id ? String(dispatch.created_by_profile_id) : undefined),
        requestedBy: recordedActorName || undefined,
      };
      }),
      messages: processMessages.map((message) => ({
        id: String(message.id),
        senderName: String(message.sender_name ?? "Usuário"),
        senderRole: String(message.sender_role ?? "usuario"),
        audience:
          message.audience === "interno" || message.audience === "externo"
            ? message.audience
            : "misto",
        recipientName: message.recipient_name ? String(message.recipient_name) : undefined,
        message: String(message.message ?? ""),
        at: message.created_at ? new Date(String(message.created_at)).toLocaleString("pt-BR") : "",
      })),
      payment: {
        guideNumber: primaryGuide?.guide_number ?? "",
        amount: Number(primaryGuide?.amount ?? 0),
        status:
          primaryGuide?.status === "compensada" ||
          primaryGuide?.status === "confirmed" ||
          primaryGuide?.status === "paid" ||
          primaryGuide?.paid === true
            ? "compensada"
            : "pendente",
        dueDate: primaryGuide?.due_date ? String(primaryGuide.due_date).slice(0,10).split("-").reverse().join("/") : "",
        issuedAt: primaryGuide?.created_at ?? undefined,
        expiresAt: undefined,
        guides: operationalGuideRows.map((guide) => {
          const kind =
            guide.guide_kind === "iss_obra"
              ? "iss_obra"
              : guide.guide_kind === "habite_se"
                ? "habite_se"
                : guide.guide_kind === "aprovacao_final" || guide.guide_kind === "final_approval"
                  ? "aprovacao_final"
                  : "protocolo";

          return {
            kind,
            label:
              kind === "iss_obra"
                ? "Guia de Recolhimento de ISSQN da Obra"
                : kind === "habite_se"
                  ? "Guia de Pagamento do Habite-se"
                  : kind === "aprovacao_final"
                    ? "Guia de Pagamento - Aprovação / Alvará"
                    : "Guia de Recolhimento de Protocolo",
            code: String(guide.guide_number ?? ""),
            displayNumber: typeof guide.guide_display_number==="string" ? guide.guide_display_number : undefined,
            originalDisplayNumber: typeof guide.document_snapshot?.guia?.displayNumber==="string" ? guide.document_snapshot.guia.displayNumber : undefined,
            superseded: Boolean(guide.superseded_at),

            officialProcessReference: guide.official_process_reference
              ? String(guide.official_process_reference)
              : undefined,
            amountRestricted: guide.amount_restricted === true,
            amount: Number(guide.amount ?? 0),
            status:
              guide.superseded_at ? "vencida" : guide.status === "compensada" ||
              guide.status === "confirmed" ||
              guide.status === "paid" ||
              guide.paid === true
                ? "compensada"
                : "pendente",
            dueDate: guide.due_date ? String(guide.due_date).slice(0,10).split("-").reverse().join("/") : "",
            issuedAt: guide.created_at ?? undefined,
            paidAt: guide.paid_at ?? undefined,
            expiresAt: undefined,
            requestedBy: guide.requested_by_name ? String(guide.requested_by_name) : undefined,
            requestedAt: guide.requested_at ? String(guide.requested_at) : undefined,
            issuedBy: guide.issued_by_name ? String(guide.issued_by_name) : undefined,
            ownerName: guide.owner_name_snapshot ? String(guide.owner_name_snapshot) : undefined,
            ownerDocument: guide.owner_document_snapshot ? String(guide.owner_document_snapshot) : undefined,
            professionalName: guide.professional_name_snapshot ? String(guide.professional_name_snapshot) : undefined,
            areaM2: guide.area_m2_snapshot == null ? undefined : Number(guide.area_m2_snapshot),
            usage: guide.usage_snapshot ? String(guide.usage_snapshot) : undefined,
            constructionStandard: guide.construction_standard_snapshot
              ? String(guide.construction_standard_snapshot)
              : undefined,
            revision: Number(guide.reissue_count ?? 0),
            paymentMethod: guide.payment_method ? String(guide.payment_method) : undefined,
            providerIssueMethod: guide.provider_issue_method==="pix"||guide.provider_issue_method==="boleto" ? guide.provider_issue_method : undefined,
            collectionModeSnapshot: guide.collection_mode_snapshot==="municipal_system"||guide.collection_mode_snapshot==="sigapro" ? guide.collection_mode_snapshot : undefined,
            municipalExternalDocumentId: guide.municipal_external_document_id ? String(guide.municipal_external_document_id) : undefined,
            municipalExternalReference: guide.municipal_external_reference ? String(guide.municipal_external_reference) : undefined,
            pixPayload: guide.pix_code ? String(guide.pix_code) : undefined,
            barcode: guide.barcode ? String(guide.barcode) : undefined,
            digitableLine: guide.digitable_line ? String(guide.digitable_line) : undefined,
            bankReference: guide.bank_reference ? String(guide.bank_reference) : undefined,
            bankPaymentId: guide.bank_payment_id ? String(guide.bank_payment_id) : undefined,
            ticketUrl: guide.ticket_url ? String(guide.ticket_url) : undefined,
            bankStatus: guide.bank_status ? String(guide.bank_status) : undefined,
            bankStatusDetail: guide.bank_status_detail ? String(guide.bank_status_detail) : undefined,
            bankAuthenticatedAt: guide.bank_authenticated_at ? String(guide.bank_authenticated_at) : undefined,
            paymentProvider: guide.payment_provider ? String(guide.payment_provider) as PaymentGuideEntry["paymentProvider"] : undefined,
            providerEnvironment: guide.provider_environment ? String(guide.provider_environment) as PaymentGuideEntry["providerEnvironment"] : undefined,
          };
        }),
      },
    };
  });

  return {
    tenants,
    tenantSettings,
    sessionUsers,
    userProfiles,
    ownerRequests,
    ownerLinks,
    ownerMessages,
    processes,
    plans,
    planAssignments,
  };
}

interface RegisterExternalAccountInput {
  tenantId?: string;
  fullName?: string;
  email: string;
  cpfCnpj: string;
  phone: string;
  professionalType: string;
  registrationNumber: string;
  companyName: string;
  title?: string;
  bio?: string;
}

export async function registerRemoteExternalAccount(input: RegisterExternalAccountInput) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const scopeId = normalizeUuid(input.tenantId);
  if (!scopeId) {
    throw new Error("Prefeitura invalida para cadastro externo.");
  }

  const { data, error } = await db.rpc("register_external_account", {
    _tenant_id: scopeId,
    _full_name: input.fullName,
    _email: input.email,
    _cpf_cnpj: input.cpfCnpj || null,
    _phone: input.phone || null,
    _professional_type: input.professionalType || null,
    _registration_number: input.registrationNumber || null,
    _company_name: input.companyName || null,
    _title: input.title || null,
    _bio: input.bio || null,
  });

  if (error) {
    throw new Error(formatDatabaseError(error));
  }

  return data;
}

export async function registerRemoteOwnerAccount(input: {
  tenantId?: string;
  fullName?: string;
  email: string;
  cpfCnpj: string;
  phone: string;
  title?: string;
  bio?: string;
}) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const scopeId = normalizeUuid(input.tenantId);
  if (!scopeId) {
    throw new Error("Prefeitura invalida para cadastro externo.");
  }

  const { data, error } = await db.rpc("register_property_owner_account", {
    _tenant_id: scopeId,
    _full_name: input.fullName,
    _email: input.email,
    _cpf_cnpj: input.cpfCnpj || null,
    _phone: input.phone || null,
    _title: input.title || null,
    _bio: input.bio || null,
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function createRemoteOwnerRequestByProtocol(input: {
  protocol: string;
  ownerDocument: string;
  notes?: string;
}) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const { data, error } = await db.rpc("create_owner_request_by_protocol", {
    _protocol: input.protocol.trim(),
    _owner_document: input.ownerDocument.trim(),
    _notes: input.notes?.trim() || null,
  });

  if (error) throw error;

  const payload = data as DatabaseRow | null;
  const row = payload?.request ?? null;
  const processRow = payload?.process ?? null;
  if (!row?.id) {
    throw new Error("Falha ao registrar solicitação de acompanhamento.");
  }

  return {
    request: {
      id: row.id,
      projectId: row.project_id,
      ownerUserId: row.owner_profile_id ?? row.owner_user_id,
      professionalUserId: row.professional_profile_id ?? row.professional_user_id,
      status: row.status ?? "pending",
      requestedAt: row.requested_at ?? new Date().toISOString(),
      respondedAt: row.responded_at ?? null,
      respondedBy: row.responded_by_profile_id ?? row.responded_by ?? null,
      notes: row.notes ?? undefined,
    } as OwnerProjectRequest,
    process: processRow
      ? {
          id: String(processRow.id ?? ""),
          protocol: String(processRow.protocol ?? ""),
          title: String(processRow.title ?? "Processo"),
          status: String(processRow.status ?? ""),
        }
      : null,
  };
}

export async function respondRemoteOwnerRequest(input: {
  requestId: string;
  status: "pending" | "approved" | "rejected";
  professionalUserId: string;
  notes?: string;
}) {
  if (!db) {
    throw new Error("Conexão com o banco indisponível.");
  }

  if (isNeonBackend) {
    if (input.status === "pending") {
      throw new Error("Uma solicitação pendente não pode ser usada como resposta.");
    }

    const { data, error } = await db.rpc("respond_owner_request", {
      _request_id: input.requestId,
      _status: input.status,
      _notes: input.notes || null,
    });
    if (error) throw error;

    const payload = data as DatabaseRow | null;
    const row = payload?.request ?? null;
    const linkRow = payload?.link ?? null;
    if (!row?.id) throw new Error("Falha ao atualizar solicitação de responsável.");

    return {
      request: {
        id: row.id,
        projectId: row.project_id,
        ownerUserId: row.owner_profile_id ?? row.owner_user_id,
        professionalUserId: row.professional_profile_id ?? row.professional_user_id,
        status: row.status ?? input.status,
        requestedAt: row.requested_at ?? new Date().toISOString(),
        respondedAt: row.responded_at ?? null,
        respondedBy: row.responded_by_profile_id ?? row.responded_by ?? null,
        notes: row.notes ?? undefined,
      },
      link: linkRow
        ? {
            id: linkRow.id,
            projectId: linkRow.project_id,
            ownerUserId: linkRow.owner_profile_id ?? linkRow.owner_user_id,
            professionalUserId: linkRow.professional_profile_id ?? linkRow.professional_user_id,
            chatEnabled: linkRow.chat_enabled ?? true,
            linkedAt: linkRow.linked_at ?? new Date().toISOString(),
            linkedBy: linkRow.linked_by_profile_id ?? linkRow.linked_by ?? null,
          }
        : null,
    };
  }

  const { data: requestData, error: requestError } = await db
    .from("project_owner_requests")
    .update({
      status: input.status,
      responded_at: new Date().toISOString(),
      responded_by: input.professionalUserId,
      notes: input.notes || null,
    })
    .eq("id", input.requestId)
    .select("*")
    .limit(1);

  if (requestError) throw requestError;

  const requestRow = Array.isArray(requestData) ? requestData[0] : null;
  if (!requestRow) throw new Error("Falha ao atualizar solicitacao de responsavel.");

  let linkData: DatabaseRow | null = null;

  if (input.status === "approved") {
    const { data, error } = await db
      .from("project_owner_links")
      .insert({
        project_id: requestRow.process_id,
        owner_user_id: requestRow.owner_user_id,
        professional_user_id: requestRow.professional_user_id,
        chat_enabled: true,
        linked_at: new Date().toISOString(),
        linked_by: input.professionalUserId,
      })
      .select("*")
      .limit(1);

    if (error) throw error;
    linkData = Array.isArray(data) ? data[0] : null;
  }

  return {
    request: {
      id: requestRow.id,
      projectId: requestRow.process_id,
      ownerUserId: requestRow.owner_user_id,
      professionalUserId: requestRow.professional_user_id,
      status: requestRow.status ?? "pending",
      requestedAt: requestRow.requested_at ?? requestRow.created_at ?? new Date().toISOString(),
      respondedAt: requestRow.responded_at ?? null,
      respondedBy: requestRow.responded_by ?? null,
      notes: requestRow.notes ?? undefined,
    },
    link: linkData
      ? {
          id: linkData.id,
          projectId: linkData.project_id,
          ownerUserId: linkData.owner_user_id,
          professionalUserId: linkData.professional_user_id,
          chatEnabled: linkData.chat_enabled ?? true,
          linkedAt: linkData.linked_at ?? linkData.created_at ?? new Date().toISOString(),
          linkedBy: linkData.linked_by ?? null,
        }
      : null,
  };
}

export async function setRemoteOwnerChatEnabled(input: {
  linkId: string;
  enabled: boolean;
  actor: string;
}) {
  if (!db) {
    throw new Error("Conexão com o banco indisponível.");
  }

  if (isNeonBackend) {
    const { data, error } = await db.rpc("set_owner_chat_enabled", {
      _link_id: input.linkId,
      _enabled: input.enabled,
    });
    if (error) throw error;

    const row = data as DatabaseRow | null;
    if (!row?.id) throw new Error("Falha ao atualizar chat do responsável.");

    return {
      id: row.id,
      projectId: row.project_id,
      ownerUserId: row.owner_profile_id ?? row.owner_user_id,
      professionalUserId: row.professional_profile_id ?? row.professional_user_id,
      chatEnabled: row.chat_enabled ?? input.enabled,
      linkedAt: row.linked_at ?? new Date().toISOString(),
      linkedBy: row.linked_by_profile_id ?? row.linked_by ?? null,
    };
  }

  const { data, error } = await db
    .from("project_owner_links")
    .update({ chat_enabled: input.enabled })
    .eq("id", input.linkId)
    .select("*")
    .limit(1);

  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : null;
  if (!row) throw new Error("Falha ao atualizar chat do responsavel.");

  return {
    id: row.id,
    projectId: row.project_id,
    ownerUserId: row.owner_user_id,
    professionalUserId: row.professional_user_id,
    chatEnabled: row.chat_enabled ?? true,
    linkedAt: row.linked_at ?? row.created_at ?? new Date().toISOString(),
    linkedBy: row.linked_by ?? null,
  };
}

/** Read-only, participant-scoped inbox. Neon RLS is the primary authorization. */
export async function listRemoteOwnerAccessInbox(): Promise<{
  requests: OwnerProjectRequest[];
  links: OwnerProjectLink[];
}> {
  if (!db) throw new Error("Banco indisponível para consultar acompanhamentos.");
  const [requestsResult, linksResult] = await Promise.all([
    db.from("project_owner_requests").select("*").order("requested_at", { ascending: false }).limit(150),
    db.from("project_owner_links").select("*").order("linked_at", { ascending: false }).limit(150),
  ]);
  if (requestsResult.error) throw new Error(requestsResult.error.message || "Falha ao consultar solicitações.");
  if (linksResult.error) throw new Error(linksResult.error.message || "Falha ao consultar proprietários vinculados.");
  return {
    requests: (requestsResult.data ?? []).map((row) => ({
      id: row.id,
      projectId: row.project_id,
      ownerUserId: (isNeonBackend ? row.owner_profile_id : null) ?? row.owner_user_id,
      professionalUserId: (isNeonBackend ? row.professional_profile_id : null) ?? row.professional_user_id,
      status: row.status ?? "pending",
      requestedAt: row.requested_at ?? new Date().toISOString(),
      respondedAt: row.responded_at ?? null,
      respondedBy: (isNeonBackend ? row.responded_by_profile_id : null) ?? row.responded_by ?? null,
      notes: row.notes ?? undefined,
    })) as OwnerProjectRequest[],
    links: (linksResult.data ?? []).map((row) => ({
      id: row.id,
      projectId: row.project_id,
      ownerUserId: (isNeonBackend ? row.owner_profile_id : null) ?? row.owner_user_id,
      professionalUserId: (isNeonBackend ? row.professional_profile_id : null) ?? row.professional_user_id,
      chatEnabled: row.chat_enabled ?? false,
      linkedAt: row.linked_at ?? new Date().toISOString(),
      linkedBy: (isNeonBackend ? row.linked_by_profile_id : null) ?? row.linked_by ?? "",
    })) as OwnerProjectLink[],
  };
}

/** Load only the selected private chat, rather than reloading all processes.
 * Verifies RLS-visible link and its canonical participants before returning messages.
 */
export async function listRemoteOwnerConversationMessages(
  link: OwnerProjectLink,
): Promise<OwnerProfessionalMessage[]> {
  if (!db) throw new Error("Banco indisponível para atualizar a conversa.");
  const { data: linked, error: linkError } = await db
    .from("project_owner_links").select("*").eq("id", link.id).maybeSingle();
  if (linkError) throw new Error(linkError.message || "Não foi possível validar a conversa.");
  const storedOwner = (isNeonBackend ? linked?.owner_profile_id : null) ?? linked?.owner_user_id;
  const storedProfessional = (isNeonBackend ? linked?.professional_profile_id : null) ?? linked?.professional_user_id;
  if (!linked || linked.project_id !== link.projectId ||
      storedOwner !== link.ownerUserId || storedProfessional !== link.professionalUserId) {
    throw new Error("Conversa não encontrada ou sem permissão para este usuário.");
  }

  const query = db.from("owner_professional_messages").select("*")
    .eq("project_id", link.projectId)
    .eq(isNeonBackend ? "owner_profile_id" : "owner_user_id", link.ownerUserId)
    .eq(isNeonBackend ? "professional_profile_id" : "professional_user_id", link.professionalUserId)
    .order("created_at", { ascending: false })
    .limit(250);
  const { data, error } = await query;
  if (error) throw new Error(error.message || "Falha ao consultar mensagens da conversa.");
  return ((data ?? []).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    ownerUserId: (isNeonBackend ? row.owner_profile_id : null) ?? row.owner_user_id,
    professionalUserId: (isNeonBackend ? row.professional_profile_id : null) ?? row.professional_user_id,
    senderUserId: (isNeonBackend ? row.sender_profile_id : null) ?? row.sender_user_id,
    message: row.message,
    createdAt: row.created_at ?? new Date().toISOString(),
    readAt: row.read_at ?? null,
    isSystemMessage: row.is_system_message ?? false,
  })) as OwnerProfessionalMessage[]).reverse();
}

export async function markRemoteOwnerConversationRead(linkId: string): Promise<number> {
  if (!db) throw new Error("Banco indisponível para confirmar leitura.");
  if (!isNeonBackend) return 0; // Supabase legada não tem a RPC de leitura.
  const { data, error } = await db.rpc("mark_owner_conversation_read", { _link_id: linkId });
  if (error) throw new Error(error.message || "Não foi possível confirmar leitura.");
  return Number(data || 0);
}

export async function createRemoteOwnerMessage(input: {
  linkId?: string;
  projectId: string;
  ownerUserId: string;
  professionalUserId: string;
  senderUserId: string;
  message?: string;
  isSystemMessage?: boolean;
}) {
  if (!db) {
    throw new Error("Conexão com o banco indisponível.");
  }

  if (isNeonBackend) {
    if (!input.linkId) {
      throw new Error("Vínculo do chat não encontrado.");
    }
    const { data, error } = await db.rpc("send_owner_message", {
      _link_id: input.linkId,
      _message: input.message ?? "",
    });
    if (error) throw error;

    const row = data as DatabaseRow | null;
    if (!row?.id) throw new Error("Falha ao criar mensagem de responsável.");

    return {
      id: row.id,
      projectId: row.project_id,
      ownerUserId: row.owner_profile_id ?? row.owner_user_id,
      professionalUserId: row.professional_profile_id ?? row.professional_user_id,
      senderUserId: row.sender_profile_id ?? row.sender_user_id,
      message: row.message,
      createdAt: row.created_at ?? new Date().toISOString(),
      readAt: row.read_at ?? null,
      isSystemMessage: row.is_system_message ?? false,
    };
  }

  const { data, error } = await db
    .from("owner_professional_messages")
    .insert({
      project_id: input.projectId,
      owner_user_id: input.ownerUserId,
      professional_user_id: input.professionalUserId,
      sender_user_id: input.senderUserId,
      message: input.message,
      is_system_message: input.isSystemMessage ?? false,
      created_at: new Date().toISOString(),
    })
    .select("*")
    .limit(1);

  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : null;
  if (!row) throw new Error("Falha ao criar mensagem de responsavel.");

  return {
    id: row.id,
    projectId: row.project_id,
    ownerUserId: row.owner_user_id,
    professionalUserId: row.professional_user_id,
    senderUserId: row.sender_user_id,
    message: row.message,
    createdAt: row.created_at ?? new Date().toISOString(),
    readAt: row.read_at ?? null,
    isSystemMessage: row.is_system_message ?? false,
  };
}


export interface PendingPreprotocolPayment {
  amountRestricted?: boolean;
  processId: string;
  preProtocolNumber: string;
  title: string;
  processType: string;
  createdAt: string;
  guideId: string;
  guideNumber: string;
  amount: number;
  dueDate: string;
  guideStatus: string;
  submitterName: string;
}

export async function listRemotePendingPreprotocolPayments(): Promise<
  PendingPreprotocolPayment[]
> {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const { data, error } = await db.rpc("list_pending_preprotocol_payments_v1");
  if (error) {
    throw new Error(formatDatabaseError(error));
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    processId: String(row.process_id ?? ""),
    preProtocolNumber: String(row.pre_protocol_number ?? ""),
    title: String(row.title ?? "Pré-protocolo"),
    processType: String(row.process_type ?? ""),
    createdAt: String(row.created_at ?? ""),
    guideId: String(row.guide_id ?? ""),
    guideNumber: String(row.guide_number ?? ""),
    amountRestricted: row.amount == null,
    amount: Number(row.amount ?? 0),
    dueDate: row.due_date ? String(row.due_date) : "",
    guideStatus: String(row.guide_status ?? "pendente"),
    submitterName: String(row.submitter_name ?? "Profissional externo"),
  }));
}

export async function confirmRemotePreprotocolPayment(processId: string) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const normalizedProcessId = normalizeUuid(processId);
  if (!normalizedProcessId) {
    throw new Error("Pré-protocolo inválido para confirmação.");
  }

  const { data, error } = await db.rpc("confirm_preprotocol_payment_v1", {
    _process_id: normalizedProcessId,
  });

  if (error) {
    throw new Error(formatDatabaseError(error));
  }

  return data as {
    ok?: boolean;
    already_official?: boolean;
    process_id: string;
    protocol_number: string;
    pre_protocol_number?: string;
    officialized_at?: string;
    guide_number?: string;
  };
}

export interface RemoteExternalPreprotocolDraft {
  processId: string;
  preProtocolNumber: string;
  payload: Record<string, unknown>;
  guide: {
    id: string;
    number: string;
    amount: number;
    dueDate: string;
    issuedAt: string;
    status: string;
    paid: boolean;
    originalDueDate?: string;
    reissueCount: number;
    lastReissuedAt?: string;
  };
}

export async function getRemoteExternalPreprotocolDraft(
  preProtocolNumber: string,
): Promise<RemoteExternalPreprotocolDraft> {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const reference = String(preProtocolNumber || "").trim();
  if (!reference) {
    throw new Error("Pré-protocolo não informado.");
  }

  const { data, error } = await db.rpc("get_external_preprotocol_draft_v1", {
    _pre_protocol_number: reference,
  });

  if (error) {
    throw new Error(formatDatabaseError(error));
  }

  const row = (data ?? {}) as DatabaseRow;
  const guide = (row.guide ?? {}) as DatabaseRow;

  return {
    processId: String(row.process_id ?? ""),
    preProtocolNumber: String(row.pre_protocol_number ?? reference),
    payload: (row.payload ?? {}) as Record<string, unknown>,
    guide: {
      id: String(guide.id ?? ""),
      number: String(guide.number ?? ""),
      amount: Number(guide.amount ?? 0),
      dueDate: guide.due_date ? String(guide.due_date) : "",
      issuedAt: guide.issued_at ? String(guide.issued_at) : "",
      status: String(guide.status ?? "pendente"),
      paid: Boolean(guide.paid),
      originalDueDate: guide.original_due_date
        ? String(guide.original_due_date)
        : undefined,
      reissueCount: Number(guide.reissue_count || 0),
      lastReissuedAt: guide.last_reissued_at
        ? String(guide.last_reissued_at)
        : undefined,
    },
  };
}

export async function createRemoteExternalProcessV2(
  input: CreateProcessInput & {
    guidePrefix?: string;
    protocolPrefix?: string;
    requestedProtocolNumber?: string | null;
    draftForm?: Record<string, unknown> | null;
    clientDraftNumber?: string | null;
  },
) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const scopeId = normalizeUuid(input.tenantId);
  if (!scopeId) {
    throw new Error("Escopo municipal inválido para protocolar o processo.");
  }

  const primaryGuide = input.remote?.guides?.find((guide) => guide.kind === "protocolo");

  const payload = {
    title: input.title,
    type: input.type,
    address: input.address,
    iptu: input.property.iptu,
    registration: input.property.registration || null,
    lot: input.property.lot || null,
    block: input.property.block || null,
    area: input.property.area || null,
    usage: input.property.usage || null,
    buildingType: input.property.buildingType || null,
    workType: input.property.workType || null,
    constructionStandard: input.property.constructionStandard || null,
    ownerName: input.ownerName,
    ownerDocument: input.ownerDocument,
    ownerIdentityDocument: input.ownerIdentityDocument || null,
    ownerPhone: input.ownerPhone || null,
    ownerEmail: input.ownerEmail || null,
    technicalLead: input.technicalLead,
    professionalDocument: input.professionalDocument || null,
    professionalRegistration: input.professionalRegistration || null,
    professionalType: input.professionalType || null,
    professionalPhone: input.professionalPhone || null,
    professionalEmail: input.professionalEmail || null,
    professionalCompany: input.professionalCompany || null,
    notes: input.notes || null,
    amount: primaryGuide?.amount ?? input.remote?.amount ?? undefined,
    guideNumber: primaryGuide?.code ?? input.remote?.guideNumber ?? undefined,
    guidePrefix: input.guidePrefix || "DAM",
    draftForm: input.draftForm ?? null,
    clientDraftNumber: input.clientDraftNumber ?? null,
    documents: input.documents.map((document) => ({
      label: document.label,
      required: document.required,
      signed: document.signed,
      version: document.version,
      source: document.source,
      fileName: document.fileName,
      filePath: document.filePath,
      fileHash: document.fileHash,
      mimeType: document.mimeType,
      sizeLabel: document.sizeLabel,
      fileSizeBytes: document.fileSizeBytes,
      previewUrl: document.filePath ? undefined : document.previewUrl,
      reviewStatus: document.reviewStatus ?? "pendente",
      annotations: document.annotations ?? [],
    })),
  };

  if (isOccupancyPermitProcessType(input.type)) {
    const { error: preflightError } = await db.rpc(
      "validate_habite_se_submission_v1",
      {
        _tenant_id: scopeId,
        _payload: payload,
      },
    );

    if (preflightError) {
      throw new Error(formatDatabaseError(preflightError));
    }
  }

  const { data, error } = await db.rpc("create_external_process_v4", {
    _tenant_id: scopeId,
    _payload: payload,
    _protocol_prefix: input.protocolPrefix || "PM",
    _requested_protocol_number: input.requestedProtocolNumber || null,
  });

  if (error) {
    throw new Error(formatDatabaseError(error));
  }

  return data as {
    /** Backing id do pré-protocolo. Só vira processo municipal após o pagamento. */
    process_id: string;
    protocol_number: string;
    pre_protocol_number?: string;
    is_official?: boolean;
    guide_number: string;
    due_date: string;
    amount: number;
    reconciled?: boolean;
    existing?: boolean;
    draft_updated?: boolean;
    documents_confirmed?: number;
    duplicates_retired?: number;
    duplicate_in_progress?: boolean;
    guide_id?: string;
    guide_created_at?: string;
  };
}



async function callProcessRpc<T = Record<string, unknown>>(
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  if (!db) throw new Error("Banco oficial indisponível.");
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(formatDatabaseError(error));
  return data as T;
}

export async function upgradeRemoteQa04ArchitecturalPlanV2(
  processId: string, filePath: string, fileName: string, fileSizeBytes: number, fileHash: string,
): Promise<{ ok: boolean; already_upgraded?: boolean; document_id: string; version: number }> {
  return callProcessRpc("upgrade_qa04_architectural_plan_v2", {
    _process_id: processId,
    _file_path: filePath,
    _file_name: fileName,
    _file_size_bytes: fileSizeBytes,
    _file_hash: fileHash,
  });
}

export async function appendRemoteProcessDocuments(
  processId: string,
  documents: ProcessDocument[],
) {
  return callProcessRpc("append_process_documents", {
    _process_id: processId,
    _documents: documents.map((document) => ({
      label: document.label,
      required: document.required,
      signed: document.signed,
      version: document.version,
      source: document.source,
      fileName: document.fileName,
      filePath: document.filePath,
      fileHash: document.fileHash,
      mimeType: document.mimeType,
      sizeLabel: document.sizeLabel,
      fileSizeBytes: document.fileSizeBytes,
      previewUrl: document.filePath ? undefined : document.previewUrl,
      reviewStatus: document.reviewStatus ?? "pendente",
      annotations: document.annotations ?? [],
    })),
  });
}

export async function createRemoteProcessDispatch(input: {
  processId: string;
  from: string;
  to: string;
  subject: string;
  dueAt?: string | null;
  visibility?: "interno" | "externo" | "misto";
  priority?: "baixa" | "media" | "alta" | "critica";
  assignedTo?: string | null;
}) {
  return callProcessRpc("create_process_dispatch", {
    _process_id: input.processId,
    _from_department: input.from,
    _to_department: input.to,
    _subject: input.subject,
    _due_at: input.dueAt || null,
    _visibility: input.visibility || "interno",
    _priority: input.priority || "media",
    _assigned_to: input.assignedTo || null,
  });
}

export async function acknowledgeRemoteProcessDispatch(dispatchId: string, unit: string) {
  return callProcessRpc("acknowledge_process_dispatch", {
    _dispatch_id: dispatchId,
    _unit: unit,
  });
}

export async function completeRemoteProcessDispatch(dispatchId: string, unit: string) {
  return callProcessRpc("complete_process_dispatch", {
    _dispatch_id: dispatchId,
    _unit: unit,
  });
}

export async function returnRemoteProcessDispatch(
  dispatchId: string,
  unit: string,
  reason?: string | null,
) {
  return callProcessRpc("return_process_dispatch", {
    _dispatch_id: dispatchId,
    _unit: unit,
    _reason: reason || null,
  });
}

export async function removeRemoteProcessMarkerByLabel(processId: string, label: string, markerIdentity?:ProcessMarkerIdentity) {
  if (!db) throw new Error("Banco oficial indisponível.");

  const { data: rows, error: findError } = await db
    .from("process_markers")
    .select("id,label,created_by_profile_id,created_by")
    .eq("process_id", processId);

  if (findError) throw findError;
  const markerId = Array.isArray(rows) ? rows.find((row:DatabaseRow)=>isOwnProcessMarker(row,markerIdentity)&&String(row.label??"").trim().toLowerCase()===label.trim().toLowerCase())?.id : null;
  if (!markerId) return null;

  return callProcessRpc("remove_process_marker", {
    _marker_id: markerId,
  });
}

export async function createRemoteProcessRequirement(input: {
  processId: string;
  title: string;
  description: string;
  dueAt?: string | null;
  targetName?: string | null;
  visibility?: "interno" | "externo" | "misto";
}) {
  return callProcessRpc("create_process_requirement", {
    _process_id: input.processId,
    _title: input.title,
    _description: input.description,
    _due_at: input.dueAt || null,
    _target_name: input.targetName || null,
    _visibility: input.visibility || "misto",
  });
}

export async function respondRemoteProcessRequirement(requirementId: string, response: string) {
  return callProcessRpc("respond_process_requirement", {
    _requirement_id: requirementId,
    _response: response,
  });
}

export async function completeRemoteProcessRequirement(requirementId: string) {
  return callProcessRpc("complete_process_requirement", {
    _requirement_id: requirementId,
  });
}

export async function reviewRemoteProcessDocument(documentId: string, status: "aprovado" | "rejeitado") {
  if (status === "aprovado") {
    const session=(await db?.auth?.getSession?.())?.data?.session;
    const token=session?.access_token||session?.accessToken||session?.token;
    if(!token)throw Error("Sessão expirada. Entre novamente.");
    const response=await fetch("/api/r2?action=review-document",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},cache:"no-store",body:JSON.stringify({documentId})});
    const result=await response.json().catch(()=>null);
    if(!response.ok||!result?.document||!result?.audit)throw Error(result?.error||"Aprovação não confirmada pelo servidor.");
    return result as Record<string,unknown>;
  }
  return callProcessRpc("review_process_document", {
    _document_id: documentId,
    _status: status,
  });
}

export async function reopenRemoteProcessDocumentAnalysis(input: {
  documentId: string;
  reason: string;
}) {
  return callProcessRpc("reopen_process_document_analysis_v1", {
    _document_id: input.documentId,
    _reason: input.reason,
  });
}

export async function annotateRemoteProcessDocument(input: {
  documentId: string;
  kind: "text" | "highlight";
  page: number;
  x: number;
  y: number;
  width?: number;
  height?: number;
  note: string;
}) {
  return callProcessRpc("add_process_document_annotation_v2", {
    _document_id: input.documentId,
    _kind: input.kind,
    _page: input.page,
    _x: input.x,
    _y: input.y,
    _width: input.width ?? 0,
    _height: input.height ?? 0,
    _note: input.note,
  });
}

export async function sendRemoteProcessMessage(input: {
  processId: string;
  audience: "interno" | "externo" | "misto";
  recipientName?: string | null;
  message: string;
}) {
  return callProcessRpc("send_process_message", {
    _process_id: input.processId,
    _audience: input.audience,
    _recipient_name: input.recipientName || null,
    _message: input.message,
  });
}

export async function loadRemoteDocumentReviewCapabilities(processId: string) {
  return callProcessRpc<{ document_ids: string[]; reason: string }>("document_individual_review_capabilities_v1", { _process_id: processId });
}

export async function recordRemoteIndividualDocumentReview(documentId: string, action: "reabrir" | "aprovar" | "ressalvas", reason: string) {
  return callProcessRpc("record_individual_document_review_v1", { _document_id: documentId, _action: action, _reason: reason });
}

export async function reopenRemoteProcessForReview(processId: string, reason: string) {
  return callProcessRpc("reopen_process_for_review_v1", { _process_id: processId, _reason: reason });
}

export async function reopenRemoteProcess(processId: string, reason: string) {
  return callProcessRpc("reopen_process", {
    _process_id: processId,
    _reason: reason,
  });
}

export async function startRemoteProcessAnalysis(processId: string) {
  return callProcessRpc("start_process_analysis", {
    _process_id: processId,
  });
}

export async function setRemoteProcessStatus(input: {
  processId: string;
  status: string;
  detail: string;
  title?: string | null;
}) {
  return callProcessRpc("set_process_status", {
    _process_id: input.processId,
    _status_text: input.status,
    _detail: input.detail,
    _title: input.title || null,
  });
}

export async function setRemoteProcessTriage(input: {
  processId: string;
  status: "recebido" | "em_triagem" | "concluido";
  notes?: string | null;
}) {
  return callProcessRpc("set_process_triage", {
    _process_id: input.processId,
    _triage_status: input.status,
    _notes: input.notes || null,
  });
}

export async function reconcileRemoteProcessTriage(processId: string, reason: string) {
  return callProcessRpc("reconcile_unreleased_process_triage_v1", {
    _process_id: processId,
    _reason: reason,
  });
}

export async function setRemoteProcessCheckpoint(processId: string, checkpoint: string) {
  return callProcessRpc("set_process_checkpoint", {
    _process_id: processId,
    _checkpoint: checkpoint,
  });
}

export async function setRemoteProcessHold(input: {
  processId: string;
  onHold: boolean;
  reason?: string | null;
}) {
  return callProcessRpc("set_process_hold", {
    _process_id: input.processId,
    _on_hold: input.onHold,
    _reason: input.reason || null,
  });
}

export async function setRemoteProcessTransitVisibility(
  processId: string,
  visibility: "completo" | "restrito",
) {
  return callProcessRpc("set_process_transit_visibility", {
    _process_id: processId,
    _visibility: visibility,
  });
}

export async function upsertRemoteProcessMarker(
  processId: string,
  label: string,
  color: string,
) {
  return callProcessRpc("upsert_process_marker", {
    _process_id: processId,
    _label: label,
    _color: color,
  });
}

export async function updateRemoteProcessIssProjectData(input: {
  processId: string;
  areaM2: number;
  usage: string;
  workType: string;
}) {
  if (!db) throw new Error("Banco oficial indisponível.");

  if (!Number.isFinite(input.areaM2) || input.areaM2 <= 0) {
    throw new Error("Informe uma metragem válida para a obra.");
  }
  if (!input.usage.trim()) {
    throw new Error("Informe o uso da edificação.");
  }
  if (!input.workType.trim()) {
    throw new Error("Informe a natureza da obra.");
  }

  return callProcessRpc("update_process_iss_project_data_v1", {
    _process_id: input.processId,
    _area_m2: input.areaM2,
    _usage: input.usage.trim(),
    _work_type: input.workType.trim(),
  });
}

export async function reviseRemoteIssProjectGuide(input: {
  processId: string;
  areaM2: number;
  usage: string;
  workType: string;
  dueDate?: string | null;
}) {
  if (!db) throw new Error("Banco oficial indisponível.");

  const { data, error } = await db.rpc("revise_iss_project_guide_v1", {
    _process_id: input.processId,
    _area_m2: input.areaM2,
    _usage: input.usage.trim(),
    _work_type: input.workType.trim(),
    _due_date: input.dueDate || null,
  });

  if (error) throw error;
  return data as { process_id: string; guide: Record<string, unknown>; revision: number };
}

export async function shareRemoteIssProjectGuide(processId: string) {
  if (!db) throw new Error("Banco oficial indisponível.");

  const { data, error } = await db.rpc("share_iss_project_guide_v1", {
    _process_id: processId,
  });

  if (error) throw error;
  return data as { process_id: string; guide_number: string; already_shared?: boolean };
}

export async function requestRemoteHabiteSePaymentGuide(processId: string) {
  return callProcessRpc("request_habite_se_payment_guide_v1", {
    _process_id: processId,
  });
}

export async function issueRemoteHabiteSePaymentGuide(input: {
  processId: string;
  constructionStandard: string;
  dueDate?: string | null;
}) {
  return callProcessRpc("issue_habite_se_payment_guide_v2", {
    _process_id: input.processId,
    _construction_standard: input.constructionStandard.trim(),
    _due_date: input.dueDate || null,
  });
}


export async function shareRemoteHabiteSePaymentGuide(processId: string) {
  return callProcessRpc("share_habite_se_payment_guide_v1", {
    _process_id: processId,
  });
}

export async function requestRemoteConstructionPaymentGuide(processId: string) {
  return callProcessRpc("request_construction_payment_guide_v1", {
    _process_id: processId,
  });
}

export async function issueRemoteConstructionPaymentGuide(input: {
  processId: string;
  dueDate?: string | null;
}) {
  return callProcessRpc("issue_construction_payment_guide_v1", {
    _process_id: input.processId,
    _due_date: input.dueDate || null,
  });
}

export async function issueRemoteProcessPaymentGuide(input: {
  processId: string;
  guideKind: "iss_obra" | "aprovacao_final";
  dueDate?: string | null;
}) {
  if (!db) throw new Error("Banco oficial indisponível.");

  const { data, error } = await db.rpc("issue_process_payment_guide_v2", {
    _process_id: input.processId,
    _guide_kind: input.guideKind,
    _due_date: input.dueDate || null,
  });

  if (error) throw error;
  return data as { process_id: string; guide: Record<string, unknown>; existing?: boolean };
}

export async function confirmRemoteProcessPaymentGuide(input: {
  processId: string;
  guideKind: "protocolo" | "iss_obra" | "aprovacao_final" | "habite_se";
}) {
  if (!db) throw new Error("Banco oficial indisponível.");

  const { data, error } = await db.rpc("confirm_process_payment_guide", {
    _process_id: input.processId,
    _guide_kind: input.guideKind,
  });

  if (error) throw error;
  return data as {
    process_id: string;
    guide: Record<string, unknown>;
    from_status: string;
    to_status: string;
  };
}

export async function reissueRemoteProcessPaymentGuide(input: {
  processId: string;
  guideKind: "protocolo" | "iss_obra" | "aprovacao_final" | "habite_se";
  dueDate?: string | null;
}) {
  if (!db) throw new Error("Banco oficial indisponível.");

  const { data, error } = await db.rpc("reissue_process_payment_guide", {
    _process_id: input.processId,
    _guide_kind: input.guideKind,
    _due_date: input.dueDate || null,
  });

  if (error) throw error;
  return data as { process_id: string; guide: Record<string, unknown> };
}

export async function uploadInstitutionalBrandingAsset(input: {
  tenantId?: string;
  subdomain?: string;
  file: File;
  /** "header-logo" | "footer-logo" | "logo" */
  assetKey?: string;
}) {
  let scopeId = normalizeUuid(input.tenantId ?? "");

  if (!scopeId && input.subdomain && db) {
    const normalized = buildMunicipalitySlug(input.subdomain);
    if (normalized) {
      console.log("[SIGAPRO][R2] Resolvendo municipio por subdomain para upload", {
        subdomain: normalized,
      });
      const { data, error } = await db
        .from("municipalities")
        .select("id")
        .eq("subdomain", normalized)
        .maybeSingle();
      if (!error && data?.id) {
        scopeId = data.id;
      }
    }
  }

  if (!scopeId) {
    const msg =
      "Escopo municipal invalido para o branding institucional. " +
      `tenantId=${input.tenantId ?? ""} subdomain=${input.subdomain ?? ""}`;
    console.error("[SIGAPRO][R2] " + msg);
    throw new Error(msg);
  }

  const extension = input.file.name.split(".").pop()?.toLowerCase() || "png";
  const assetKey = input.assetKey ?? "logo";
  // Caminho: municipalities/{id}/branding/{header-logo|footer-logo|logo}.{ext}
  const objectKey = `municipalities/${scopeId}/branding/${assetKey}.${extension}`;
  const bucket =
    (import.meta.env.VITE_R2_BUCKET_LOGOS as string | undefined) ||
    "sigapro-logos";

  console.log("[SIGAPRO][R2] Iniciando upload do branding", {
    scopeId,
    assetKey,
    objectKey,
    bucket,
    fileName: input.file.name,
    fileSize: input.file.size,
    mimeType: input.file.type,
  });

  const uploaded = await uploadFile({
    bucket,
    objectKey,
    file: input.file,
  });

  const basePublicUrl = (uploaded.publicUrl || "").trim();
  const publicUrl = basePublicUrl ? `${basePublicUrl}?v=${Date.now()}` : "";

  console.log("[SIGAPRO][R2] Upload concluido", {
    scopeId,
    assetKey,
    objectKey: uploaded.objectKey,
    publicUrl,
  });

  return {
    path: uploaded.objectKey,
    publicUrl,
    bucket: uploaded.bucket,
    objectKey: uploaded.objectKey,
    fileName: input.file.name,
    mimeType: input.file.type || "application/octet-stream",
    fileSize: input.file.size,
  };
}

export async function uploadPlatformBrandingAsset(input: {
  file: File;
  /** "header-logo" | "footer-logo" | "logo" */
  assetKey?: string;
}) {
  const extension = input.file.name.split(".").pop()?.toLowerCase() || "png";
  const assetKey = input.assetKey ?? "master-logo";
  // Each revision gets a new object so a failed metadata save cannot overwrite the live logo.
  const objectKey = `platform/branding/${assetKey}/${crypto.randomUUID()}.${extension}`;
  const bucket =
    (import.meta.env.VITE_R2_BUCKET_LOGOS as string | undefined) ||
    "sigapro-logos";

  console.log("[SIGAPRO][R2] Iniciando upload do branding master", {
    assetKey,
    objectKey,
    bucket,
    fileName: input.file.name,
    fileSize: input.file.size,
    mimeType: input.file.type,
  });

  const uploaded = await uploadFile({
    bucket,
    objectKey,
    file: input.file,
  });

  const basePublicUrl = (uploaded.publicUrl || "").trim();
  const publicUrl = basePublicUrl ? `${basePublicUrl}?v=${Date.now()}` : "";

  console.log("[SIGAPRO][R2] Upload master concluido", {
    assetKey,
    objectKey: uploaded.objectKey,
    publicUrl,
  });

  return {
    path: uploaded.objectKey,
    publicUrl,
    bucket: uploaded.bucket,
    objectKey: uploaded.objectKey,
    fileName: input.file.name,
    mimeType: input.file.type || "application/octet-stream",
    fileSize: input.file.size,
  };
}

const PLATFORM_BRANDING_KEY = "sigapro";
let platformBrandingUnavailable = false;

export type PlatformBrandingRecord = {
  platformKey: string;
  headerLogoUrl: string;
  headerLogoObjectKey: string;
  headerLogoFileName: string;
  headerLogoMimeType: string;
  footerLogoUrl: string;
  footerLogoObjectKey: string;
  footerLogoFileName: string;
  footerLogoMimeType: string;
  logoAlt: string;
  footerText: string;
  headerLogoScale: number;
  headerLogoOffsetX: number;
  headerLogoOffsetY: number;
  headerLogoFrameMode: "soft-square" | "rounded";
  headerLogoFitMode: "contain" | "cover";
  footerLogoScale: number;
  footerLogoOffsetX: number;
  footerLogoOffsetY: number;
  footerLogoFrameMode: "soft-square" | "rounded";
  footerLogoFitMode: "contain" | "cover";
  updatedAt: string;
  updatedBy?: string;
};

function mapPlatformBranding(record: Record<string, unknown>): PlatformBrandingRecord {
  const readString = (key: string, fallback = "") =>
    typeof record[key] === "string" ? (record[key] as string) : fallback;

  return {
    platformKey: readString("platform_key", PLATFORM_BRANDING_KEY),
    headerLogoUrl: readString("header_logo_url"),
    headerLogoObjectKey: readString("header_logo_object_key"),
    headerLogoFileName: readString("header_logo_file_name"),
    headerLogoMimeType: readString("header_logo_mime_type"),
    footerLogoUrl: readString("footer_logo_url"),
    footerLogoObjectKey: readString("footer_logo_object_key"),
    footerLogoFileName: readString("footer_logo_file_name"),
    footerLogoMimeType: readString("footer_logo_mime_type"),
    logoAlt: readString("logo_alt", "Logo institucional do SIGAPRO"),
    footerText: readString("footer_text", "SIGAPRO — Sistema integrado de gestão e aprovação de projetos"),
    headerLogoScale: Number(record.header_logo_scale ?? 1),
    headerLogoOffsetX: Number(record.header_logo_offset_x ?? 0),
    headerLogoOffsetY: Number(record.header_logo_offset_y ?? 0),
    headerLogoFrameMode: record.header_logo_frame_mode === "rounded" ? "rounded" : "soft-square",
    headerLogoFitMode: record.header_logo_fit_mode === "cover" ? "cover" : "contain",
    footerLogoScale: Number(record.footer_logo_scale ?? 1),
    footerLogoOffsetX: Number(record.footer_logo_offset_x ?? 0),
    footerLogoOffsetY: Number(record.footer_logo_offset_y ?? 0),
    footerLogoFrameMode: record.footer_logo_frame_mode === "rounded" ? "rounded" : "soft-square",
    footerLogoFitMode: record.footer_logo_fit_mode === "cover" ? "cover" : "contain",
    updatedAt: readString("updated_at"),
    updatedBy: readString("updated_by"),
  };
}

export async function loadPlatformBranding(): Promise<PlatformBrandingRecord | null> {
  if (!db) return null;
  if (platformBrandingUnavailable) return null;
  const { data, error } = await db
    .from("platform_branding")
    .select("*")
    .eq("platform_key", PLATFORM_BRANDING_KEY)
    .limit(1);

  if (error) {
    if ("status" in error && error.status === 404) {
      platformBrandingUnavailable = true;
      return null;
    }
    if (isMissingRelationError(error, "public.platform_branding")) {
      platformBrandingUnavailable = true;
      return null;
    }
    console.warn("[PlatformBranding] Falha ao carregar", { error });
    return null;
  }

  if (!data || data.length === 0) return null;
  platformBrandingUnavailable = false;
  return mapPlatformBranding(data[0]);
}

export async function savePlatformBranding(input: {
  variant: "header" | "footer";
  objectKey: string;
  fileName: string;
  mimeType: string;
  publicUrl?: string;
  updatedBy?: string;
  logoAlt?: string;
  footerText?: string;
  headerLogoScale?: number;
  headerLogoOffsetX?: number;
  headerLogoOffsetY?: number;
  headerLogoFrameMode?: "soft-square" | "rounded";
  headerLogoFitMode?: "contain" | "cover";
  footerLogoScale?: number;
  footerLogoOffsetX?: number;
  footerLogoOffsetY?: number;
  footerLogoFrameMode?: "soft-square" | "rounded";
  footerLogoFitMode?: "contain" | "cover";
}) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const normalizedObjectKey = input.objectKey?.trim();
  if (!normalizedObjectKey) {
    throw new Error("Object key do logo da plataforma não informado.");
  }

  const layout = {
    logoAlt: input.logoAlt,
    footerText: input.footerText,
    headerLogoScale: input.headerLogoScale,
    headerLogoOffsetX: input.headerLogoOffsetX,
    headerLogoOffsetY: input.headerLogoOffsetY,
    headerLogoFrameMode: input.headerLogoFrameMode,
    headerLogoFitMode: input.headerLogoFitMode,
    footerLogoScale: input.footerLogoScale,
    footerLogoOffsetX: input.footerLogoOffsetX,
    footerLogoOffsetY: input.footerLogoOffsetY,
    footerLogoFrameMode: input.footerLogoFrameMode,
    footerLogoFitMode: input.footerLogoFitMode,
  };

  if (isNeonBackend) {
    const { data, error } = await db.rpc("save_platform_branding_variant", {
      _variant: input.variant,
      _url: input.publicUrl ?? "",
      _object_key: normalizedObjectKey,
      _file_name: input.fileName,
      _mime_type: input.mimeType,
      _layout: layout,
    });

    if (error) {
      throw new Error(error.message || "Não foi possível salvar o branding da plataforma.");
    }

    platformBrandingUnavailable = false;
    return data ? mapPlatformBranding(data as Record<string, unknown>) : null;
  }

  // Rollback Supabase: mantém o caminho legado de escrita direta.
  const payload: Record<string, unknown> = {
    platform_key: PLATFORM_BRANDING_KEY,
    updated_at: new Date().toISOString(),
    updated_by: input.updatedBy ?? null,
    logo_alt: input.logoAlt,
    footer_text: input.footerText,
    header_logo_scale: input.headerLogoScale,
    header_logo_offset_x: input.headerLogoOffsetX,
    header_logo_offset_y: input.headerLogoOffsetY,
    header_logo_frame_mode: input.headerLogoFrameMode,
    header_logo_fit_mode: input.headerLogoFitMode,
    footer_logo_scale: input.footerLogoScale,
    footer_logo_offset_x: input.footerLogoOffsetX,
    footer_logo_offset_y: input.footerLogoOffsetY,
    footer_logo_frame_mode: input.footerLogoFrameMode,
    footer_logo_fit_mode: input.footerLogoFitMode,
  };

  if (input.variant === "header") {
    payload.header_logo_url = input.publicUrl ?? null;
    payload.header_logo_object_key = normalizedObjectKey;
    payload.header_logo_file_name = input.fileName;
    payload.header_logo_mime_type = input.mimeType;
  } else {
    payload.footer_logo_url = input.publicUrl ?? null;
    payload.footer_logo_object_key = normalizedObjectKey;
    payload.footer_logo_file_name = input.fileName;
    payload.footer_logo_mime_type = input.mimeType;
  }

  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) delete payload[key];
  }

  const result = await upsertWithColumnRetry("platform_branding", payload, "platform_key");
  if (result.error) {
    if (isMissingRelationError(result.error, "public.platform_branding")) {
      throw new Error("Tabela platform_branding inexistente.");
    }
    throw result.error;
  }

  platformBrandingUnavailable = false;
  return result.data ?? null;
}

export async function getMunicipalityBrandingSafe(municipalityId: string) {
  if (!db) return null;

  try {
    const { data, error } = await db
      .from("municipality_branding")
      .select("*")
      .eq("municipality_id", municipalityId)
      .limit(1);

    if (error) {
      console.error("[SIGAPRO][Branding] Falha ao carregar branding municipal", {
        municipalityId,
        error,
      });
      return null;
    }

    return data?.[0] ?? null;
  } catch (error) {
    console.error("[SIGAPRO][Branding] Erro inesperado ao carregar branding municipal", {
      municipalityId,
      error,
    });
    return null;
  }
}

export async function saveRemoteProfile(profile: UserProfile) {
  if (!db) {
    throw new Error("Conexao com o banco indisponivel.");
  }

  const profileFields: Record<string, unknown> = {
    full_name: profile.fullName,
    email: profile.email,
    phone: profile.phone || null,
    cpf_cnpj: profile.cpfCnpj || null,
    rg: profile.rg || null,
    birth_date: profile.birthDate || null,
    professional_type: profile.professionalType || null,
    registration_number: profile.registrationNumber || null,
    company_name: profile.companyName || null,
    address_line: profile.addressLine || null,
    address_number: profile.addressNumber || null,
    address_complement: profile.addressComplement || null,
    neighborhood: profile.neighborhood || null,
    city: profile.city || null,
    state: profile.state || null,
    zip_code: profile.zipCode || null,
    avatar_url: profile.avatarStorageRef || profile.avatarUrl || null,
    avatar_scale: profile.avatarScale ?? 1,
    avatar_offset_x: profile.avatarOffsetX ?? 0,
    avatar_offset_y: profile.avatarOffsetY ?? 0,
    use_avatar_in_header: profile.useAvatarInHeader ?? false,
    bio: profile.bio || null,
  };

  if (isNeonBackend) {
    const { data, error } = await db.rpc("update_current_profile", {
      _payload: profileFields,
    });

    if (error) {
      throw new Error(error.message || "Falha ao salvar o perfil no banco.");
    }
    if (!data || typeof data !== "object") {
      throw new Error("O banco não confirmou a atualização do perfil.");
    }

    const row = data as Record<string, unknown>;
    const profileId = String(row.profile_id || profile.userId || "");
    if (!profileId) {
      throw new Error("Perfil Neon autenticado nao encontrado.");
    }

    const savedAvatarValue = row.avatar_url;
    const requestedR2Ref = String(profile.avatarStorageRef || "").trim();
    // Não confirmar uma foto apenas porque existe preview local. A RPC precisa
    // devolver a mesma chave persistida; caso contrário, o upload não concluiu.
    if (requestedR2Ref.startsWith(PROFILE_ASSET_REF_PREFIX) &&
        String(savedAvatarValue || "").trim() !== requestedR2Ref) {
      throw new Error("O banco não confirmou a gravação permanente da foto de perfil. Tente novamente.");
    }
    const storedAvatar = String(savedAvatarValue || "").trim();
    const expectsRemoval = !String(profile.avatarStorageRef || "").trim() &&
      !String(profile.avatarUrl || "").trim();
    if (expectsRemoval && storedAvatar) {
      throw new Error("O banco não confirmou a remoção da foto. A imagem anterior foi preservada.");
    }
    // A exibição da foto é automática quando existe imagem salva.
    // Perfis legados podem devolver false em use_avatar_in_header mesmo com
    // avatar_url válido; isso não pode bloquear um upload R2 já confirmado.
    // A confirmação obrigatória continua sendo a referência permanente
    // e o enquadramento realmente devolvidos pelo Neon.
    const persistedScale = Number(row.avatar_scale);
    const persistedOffsetX = Number(row.avatar_offset_x);
    const persistedOffsetY = Number(row.avatar_offset_y);
    if (
      !Number.isFinite(persistedScale) ||
      !Number.isFinite(persistedOffsetX) ||
      !Number.isFinite(persistedOffsetY) ||
      Math.abs(persistedScale - Number(profile.avatarScale ?? 1)) > 0.01 ||
      Math.abs(persistedOffsetX - Number(profile.avatarOffsetX ?? 0)) > 0.25 ||
      Math.abs(persistedOffsetY - Number(profile.avatarOffsetY ?? 0)) > 0.25
    ) {
      throw new Error("O banco não confirmou o enquadramento da foto. Tente salvar novamente.");
    }

    return {
      userId: profileId,
      fullName: String(row.full_name ?? profile.fullName ?? ""),
      email: String(row.email ?? profile.email ?? ""),
      phone: String(row.phone ?? ""),
      cpfCnpj: String(row.cpf_cnpj ?? ""),
      rg: String(row.rg ?? ""),
      birthDate: String(row.birth_date ?? ""),
      professionalType: String(row.professional_type ?? ""),
      registrationNumber: String(row.registration_number ?? ""),
      companyName: String(row.company_name ?? ""),
      addressLine: String(row.address_line ?? ""),
      addressNumber: String(row.address_number ?? ""),
      addressComplement: String(row.address_complement ?? ""),
      neighborhood: String(row.neighborhood ?? ""),
      city: String(row.city ?? ""),
      state: String(row.state ?? ""),
      zipCode: String(row.zip_code ?? ""),
      avatarUrl: await resolveStoredProfileAvatar(storedAvatar),
      avatarStorageRef: storedAvatar,
      avatarScale: Number(row.avatar_scale ?? 1),
      avatarOffsetX: Number(row.avatar_offset_x ?? 0),
      avatarOffsetY: Number(row.avatar_offset_y ?? 0),
      useAvatarInHeader: Boolean(storedAvatar),
      bio: String(row.bio ?? ""),
    } satisfies UserProfile;
  }

  const payload: Record<string, unknown> = {
    id: profile.userId,
    user_id: profile.userId,
    ...profileFields,
  };

  const currentPayload = { ...payload };
  let error: { message?: string } | null = null;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const result = await db.from("profiles").upsert(currentPayload, { onConflict: "user_id" });
    error = result.error;

    if (!error) {
      return profile;
    }

    if (!isMissingColumnError(error)) {
      break;
    }

    const missingColumn = getMissingColumnName(error);
    if (!missingColumn || !(missingColumn in currentPayload)) {
      break;
    }

    delete currentPayload[missingColumn];
  }

  if (error) {
    throw new Error(error.message || "Falha ao salvar o perfil no banco.");
  }
}

export async function linkExistingUserToMunicipalityAdmin(input: {
  email: string;
  municipalityId: string;
  fullName?: string;
  title?: string;
  accessLevel?: 2 | 3;
}) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const municipalityId = normalizeUuid(input.municipalityId);
  if (!normalizedEmail) {
    throw new Error("Informe um e-mail válido para vincular o administrador da prefeitura.");
  }
  if (!municipalityId) {
    throw new Error("Prefeitura inválida para vincular o administrador.");
  }

  const { data: profileRows, error: profileError } = await db
    .from("profiles")
    .select("id, user_id, full_name, email, municipality_id, deleted_at")
    .eq("email", normalizedEmail)
    .is("deleted_at", null)
    .limit(2);

  if (profileError) {
    throw new Error(profileError.message || "Falha ao localizar o usuário pelo e-mail informado.");
  }

  const profileRecord = (profileRows ?? [])[0];
  const targetUserId =
    profileRecord
      ? ((isNeonBackend ? profileRecord.id : profileRecord.user_id) ??
          profileRecord.id ??
          profileRecord.user_id)
      : null;

  if (!targetUserId) {
    return {
      email: normalizedEmail,
      linked: false,
      reason: "not_found" as const,
    };
  }

  const saved = await manageRemoteUserAccess({
    userId: targetUserId,
    municipalityId,
    role: "prefeitura_admin",
    name: input.fullName?.trim() || profileRecord.full_name || normalizedEmail,
    title: input.title?.trim() || "Administrador da Prefeitura",
    accessLevel: 3,
    accountStatus: "active",
  });

  return {
    email: normalizedEmail,
    linked: true,
    userId: targetUserId,
    municipalityId,
    role: saved.role,
  };
}

export type MunicipalDepartmentRecord = {
  id: string;
  municipalityId: string;
  code: string;
  name: string;
  description: string;
  email: string;
  phone: string;
  isActive: boolean;
  parentDepartmentId: string | null;
  unitType: string;
  sortOrder: number;
};

function mapMunicipalDepartment(row: Record<string, unknown>): MunicipalDepartmentRecord {
  return {
    id: String(row.id),
    municipalityId: String(row.municipality_id),
    code: String(row.code ?? ""),
    name: String(row.name ?? ""),
    description: String(row.description ?? ""),
    email: String(row.email ?? ""),
    phone: String(row.phone ?? ""),
    isActive: row.is_active !== false,
    parentDepartmentId: row.parent_department_id ? String(row.parent_department_id) : null,
    unitType: String(row.unit_type ?? "departamento"),
    sortOrder: Number(row.sort_order ?? 100),
  };
}

export async function listRemoteMunicipalDepartments(municipalityId: string) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  // A estrutura ativa é institucional e acompanha qualquer usuário autenticado
  // que tenha vínculo ou acesso a um processo desta Prefeitura.
  const { data, error } = await db.rpc("list_public_municipal_departments_v1", {
    _municipality_id: municipalityId,
  });
  if (error) throw new Error(error.message || "Não foi possível carregar o organograma.");
  return (data ?? []).map((row) => mapMunicipalDepartment(row as Record<string, unknown>));
}

export async function listRemoteInternalMunicipalDepartments(municipalityId: string) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("list_internal_municipal_departments_v1", {
    _municipality_id: municipalityId,
  });
  if (error) throw new Error(error.message || "Não foi possível carregar o organograma interno.");
  return (data ?? []).map((row) => mapMunicipalDepartment(row as Record<string, unknown>));
}

function notifyMunicipalOrganogramChanged(municipalityId:string){
  if(typeof window==="undefined")return;
  window.dispatchEvent(new CustomEvent("sigapro:municipal-organogram-updated",{detail:{municipalityId}}));
  try{window.localStorage.setItem("sigapro:municipal-organogram:revision:"+municipalityId,Date.now()+":"+Math.random());}catch{/* refresh on focus remains available */}
  window.dispatchEvent(new CustomEvent("sigapro:data-changed"));
}
export async function upsertRemoteMunicipalDepartment(input: {
  municipalityId: string;
  departmentId?: string | null;
  name: string;
  code?: string;
  description?: string;
  email?: string;
  phone?: string;
  parentDepartmentId?: string | null;
  unitType?: string;
  sortOrder?: number;
  isActive?: boolean;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("upsert_municipal_department_v1", {
    _municipality_id: input.municipalityId,
    _department_id: input.departmentId ?? null,
    _name: input.name,
    _code: input.code ?? null,
    _description: input.description ?? null,
    _email: input.email ?? null,
    _phone: input.phone ?? null,
    _parent_department_id: input.parentDepartmentId ?? null,
    _unit_type: input.unitType ?? "departamento",
    _sort_order: input.sortOrder ?? 100,
    _is_active: input.isActive ?? true,
  });
  if (error) throw new Error(municipalUnitSaveError(error.message));
  const saved=mapMunicipalDepartment((data ?? {}) as Record<string, unknown>);
  if(!saved.id||saved.municipalityId!==input.municipalityId)throw Error("Unidade não confirmada pelo banco.");
  notifyMunicipalOrganogramChanged(input.municipalityId);
  return saved;
}

export async function assignRemoteProfileDepartment(input: {
  municipalityId: string;
  profileId: string;
  departmentId: string | null;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("assign_profile_department_v1", {
    _municipality_id: input.municipalityId,
    _profile_id: input.profileId,
    _department_id: input.departmentId,
  });
  if (error) throw new Error(error.message || "Não foi possível vincular o usuário ao departamento.");
  return data as {
    profile_id: string;
    municipality_id: string;
    department_id: string | null;
    department_name: string | null;
  };
}


export type MunicipalStaffAssignmentRecord = {
  id: string;
  municipalityId: string;
  profileId: string;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  role: "analista" | "financeiro" | "fiscal" | "setor_intersetorial";
  isCurrent: boolean;
  isActive: boolean;
};

/** Read-only authoritative registry for the authenticated municipal administrator. */
export async function listRemoteMunicipalUserRegistry() {
  if (!db || !isNeonBackend) {
    throw new Error("Cadastro oficial municipal indisponível neste ambiente.");
  }
  const { data, error } = await db.rpc("list_municipal_user_registry_v1");
  if (error) throw error;
  return parseVerifiedMunicipalUserRegistry(data);
}

export async function listRemoteMunicipalStaffAssignments(profileId?: string | null) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("list_municipal_staff_assignments_v1", {
    _profile_id: profileId ?? null,
  });
  if (error) throw new Error(error.message || "Não foi possível carregar as lotações autorizadas.");
  return parseMunicipalStaffAssignments(data);
}

export async function setRemoteMunicipalStaffDepartment(input: {
  municipalityId: string;
  profileId: string;
  departmentId: string;
  enabled: boolean;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("set_municipal_staff_department_v1", {
    _municipality_id: input.municipalityId,
    _profile_id: input.profileId,
    _department_id: input.departmentId,
    _enabled: input.enabled,
  });
  if (error) throw new Error(error.message || "Não foi possível salvar o vínculo com a unidade.");
  if (!data || data.ok !== true || String(data.profileId) !== input.profileId ||
      String(data.municipalityId) !== input.municipalityId) {
    throw new Error("O banco não confirmou a alteração da lotação.");
  }
  return data as { ok: true; profileId: string; municipalityId: string };
}

export async function activateRemoteMunicipalStaffAssignment(assignmentId: string) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("activate_municipal_staff_assignment_v1", {
    _assignment_id: assignmentId,
  });
  if (error) throw new Error(error.message || "A troca de departamento foi negada pelo banco.");
  if (!data || data.ok !== true ||
      !isSwitchableMunicipalStaffRole(String(data.role || ""))) {
    throw new Error("O banco não confirmou o novo contexto operacional.");
  }
  return {
    profileId: String(data.profileId),
    municipalityId: String(data.municipalityId),
    departmentId: String(data.departmentId),
    departmentName: String(data.departmentName),
    role: data.role as MunicipalStaffAssignmentRecord["role"],
  };
}

export async function beginRemoteAnalysisSupervisorIntervention(input: {
  processId: string;
  reason: string;
  minutes?: number;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("begin_analysis_supervisor_intervention", {
    _process_id: input.processId,
    _reason: input.reason,
    _minutes: input.minutes ?? 30,
  });
  if (error) throw new Error(error.message || "Não foi possível iniciar a intervenção da Diretoria.");
  return data as {
    process_id: string;
    profile_id: string;
    reason: string;
    started_at: string;
    expires_at: string;
    minutes: number;
  };
}

export async function endRemoteAnalysisSupervisorIntervention(processId: string) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("end_analysis_supervisor_intervention", {
    _process_id: processId,
  });
  if (error) throw new Error(error.message || "Não foi possível encerrar a intervenção da Diretoria.");
  return data;
}

export async function assignRemoteProcessAnalysis(input: {
  processId: string;
  targetProfileId: string;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("assign_process_analysis", {
    _process_id: input.processId,
    _target_profile_id: input.targetProfileId,
  });
  if (error) throw new Error(error.message || "Não foi possível distribuir a análise.");
  return data as {
    process_id: string;
    assigned_profile_id: string;
    assigned_to: string;
    status: string;
    existing?: boolean;
  };
}

export async function reassignRemoteProcessAnalysis(input: {
  processId: string;
  targetProfileId: string;
  reason: string;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");
  const { data, error } = await db.rpc("reassign_process_analysis", {
    _process_id: input.processId,
    _target_profile_id: input.targetProfileId,
    _reason: input.reason,
  });
  if (error) throw new Error(error.message || "Não foi possível redistribuir a análise.");
  return data as {
    process_id: string;
    previous_profile_id?: string | null;
    assigned_profile_id: string;
    assigned_to: string;
  };
}


async function provisionRemoteMunicipalStaffAccount(input: {
  email: string;
  municipalityId: string;
  role: SessionUser["role"];
  name: string;
  title: string;
  accessLevel: 1 | 2 | 3;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");

  // Esta RPC já existe no Data API há bastante tempo e, por isso, não depende
  // de atualização de schema cache para o cadastro municipal funcionar.
  // O corpo SQL foi ampliado para também criar o perfil municipal quando a
  // identidade Neon Auth já existe.
  const { data, error } = await db.rpc("link_municipal_user_by_email", {
    _email: input.email.trim().toLowerCase(),
    _municipality_id: input.municipalityId,
    _role_code: input.role,
    _full_name: input.name.trim(),
    _title: input.title.trim(),
    _access_level: input.accessLevel,
  });

  if (error) {
    throw new Error(error.message || "Não foi possível criar a conta do servidor.");
  }

  const saved = data as Record<string, unknown> | null;
  const access =
    saved?.access && typeof saved.access === "object"
      ? (saved.access as Record<string, unknown>)
      : saved;

  return {
    ready: Boolean(saved?.ready ?? saved?.linked),
    reason: saved?.reason ? String(saved.reason) : "",
    userId: saved?.profile_id
      ? String(saved.profile_id)
      : access?.profile_id
        ? String(access.profile_id)
        : access?.user_id
          ? String(access.user_id)
          : "",
    email: saved?.email ? String(saved.email) : input.email.trim().toLowerCase(),
    name: access?.full_name ? String(access.full_name) : input.name.trim(),
    role: (access?.role ?? input.role) as SessionUser["role"],
    title: access?.title ? String(access.title) : input.title.trim(),
    profileLabel: access?.profile_label ? String(access.profile_label) : "",
    accessLevel: Number(access?.access_level ?? input.accessLevel) as 1 | 2 | 3,
    accountStatus: (access?.account_status ?? "active") as SessionUser["accountStatus"],
    userType: access?.user_type ? String(access.user_type) : "Interno",
    blockedAt: access?.blocked_at ? String(access.blocked_at) : null,
    blockedBy: access?.blocked_by ? String(access.blocked_by) : null,
    blockReason: access?.block_reason ? String(access.block_reason) : null,
  };
}

async function createDetachedNeonEmailAccount(input: {
  email: string;
  name: string;
  password: string;
}) {
  if (!neonAuthUrl) {
    throw new Error("Serviço Neon Auth indisponível para criar a nova conta.");
  }

  const response = await fetch(`${neonAuthUrl}/sign-up/email`, {
    method: "POST",
    credentials: "omit",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      password: input.password,
    }),
  });

  const payload = await response.clone().json().catch(() => null) as
    | { message?: string; error?: string; code?: string }
    | null;

  if (response.ok) return;

  const message =
    payload?.message ||
    payload?.error ||
    `Falha ao criar a conta de autenticação (HTTP ${response.status}).`;

  // E-mail já existente não deve trocar senha nem sessão. O passo seguinte
  // somente confirma/vincula o perfil à Prefeitura atual.
  if (/already|exists|registered|email.*taken|user.*exist/i.test(message)) return;

  throw new Error(message);
}

/** All TI actions are authorized against the canonical municipal identity in Neon. */
export async function municipalItCommand<T=unknown>(municipalityId:string,action:string,payload:Record<string,unknown>={}):Promise<T>{
 if(!db||!isNeonBackend)throw Error("Departamento de TI exige o banco Neon.");
 const {data,error}=await callMunicipalRpc("municipal_it_command_v1",action,()=>db.rpc("municipal_it_command_v1",{_municipality_id:municipalityId,_action:action,_payload:payload}));
 if(error)throw Error(municipalRpcMessage(error,"Operação TI não autorizada."));
 if(!data||typeof data!=="object")throw Error("O banco não confirmou a operação TI.");
 return data as T;
}
export async function provisionMunicipalItStaff(input:{municipalityId:string;requestId:string;temporaryPassword:string}){
 const provision=()=>municipalItCommand<{ready:boolean;reason?:string;email?:string;name?:string;profileId?:string}>(input.municipalityId,"provision",{requestId:input.requestId});
 let saved=await provision();
 if(!saved.ready&&saved.reason==="auth_missing"){
  if(!saved.email||!saved.name)throw Error("Identidade do memorando não confirmada.");
  if(!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(input.temporaryPassword))throw Error("Senha provisória: mínimo de oito caracteres, maiúscula, minúscula, número e símbolo.");
  await createDetachedNeonEmailAccount({email:saved.email,name:saved.name,password:input.temporaryPassword});
  for(const delay of [0,150,350,800]){if(delay)await new Promise(resolve=>setTimeout(resolve,delay));saved=await provision();if(saved.ready)break;}
 }
 if(!saved.ready||!saved.profileId)throw Error("O Neon não confirmou a criação da conta e lotação. Retome o mesmo memorando.");
 return saved;
}

/** Onboard a platform operator only after canonical Master authorization in Neon.
 * sign-up/email uses credentials:omit, so the current Master login is untouched.
 */
export async function createRemotePlatformStaffAccount(input: {
  email: string;
  fullName: string;
  temporaryPassword: string;
}): Promise<{ profileId: string; email: string }> {
  if (!db || !isNeonBackend) throw new Error("Cadastro de funcionários SIGAPRO exige Neon Auth.");
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("E-mail institucional inválido.");
  if (fullName.length < 3 || fullName.length > 120) throw new Error("Informe o nome completo do funcionário.");
  if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/.test(input.temporaryPassword)) {
    throw new Error("A senha exige oito caracteres, maiúscula, minúscula, número e símbolo.");
  }

  const provision = async () => {
    const { data, error } = await db.rpc("provision_platform_staff_account", {
      _email: email, _full_name: fullName,
    });
    if (error) throw new Error(error.message || "Não foi possível autorizar a conta na plataforma.");
    return data as { ready?: boolean; reason?: string; profile_id?: string; email?: string } | null;
  };

  // Master authorization is checked in the database BEFORE any detached signup.
  let saved = await provision();
  if (!saved?.ready && saved?.reason === "auth_missing") {
    await createDetachedNeonEmailAccount({
      email, name: fullName, password: input.temporaryPassword,
    });
    for (const delayMs of [0, 150, 350, 800]) {
      if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
      saved = await provision();
      if (saved?.ready) break;
    }
  }
  if (!saved?.ready || !saved.profile_id) {
    throw new Error("O Neon Auth não confirmou o vínculo do funcionário. Confira a conta antes de repetir.");
  }
  return { profileId: saved.profile_id, email: saved.email || email };
}

export async function manageRemoteUserAccess(input: {
  userId: string;
  municipalityId: string;
  role?: SessionUser["role"];
  name?: string;
  title?: string;
  profileLabel?: string;
  accessLevel?: 1 | 2 | 3;
  accountStatus?: SessionUser["accountStatus"];
  reason?: string;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");

  const encodedTitlePayload = JSON.stringify({
    positionTitle: input.title ?? null,
    profileLabel: input.profileLabel ?? null,
  });

  const { data, error } = await db.rpc("manage_municipal_user_access", {
    _user_id: input.userId,
    _municipality_id: input.municipalityId,
    _role_code: input.role ?? null,
    _full_name: input.name ?? null,
    _title: encodedTitlePayload,
    _access_level: input.accessLevel ?? null,
    _account_status: input.accountStatus ?? null,
    _reason: input.reason ?? null,
  });
  if (error) throw new Error(error.message || "Não foi possível salvar o acesso no banco.");

  const saved = data as Record<string, unknown> | null;
  if (!saved || saved.user_id !== input.userId || saved.municipality_id !== input.municipalityId) {
    throw new Error("O banco não confirmou a alteração do acesso.");
  }

  return {
    name: String(saved.full_name),
    role: saved.role as SessionUser["role"],
    title: String(saved.title),
    profileLabel: saved.profile_label ? String(saved.profile_label) : "",
    accessLevel: Number(saved.access_level) as 1 | 2 | 3,
    accountStatus: saved.account_status as SessionUser["accountStatus"],
    userType: String(saved.user_type),
    blockedAt: saved.blocked_at ? String(saved.blocked_at) : null,
    blockedBy: saved.blocked_by ? String(saved.blocked_by) : null,
    blockReason: saved.block_reason ? String(saved.block_reason) : null,
  };
}

export async function linkExistingMunicipalStaff(input: {
  email: string;
  municipalityId: string;
  role: SessionUser["role"];
  name: string;
  title: string;
  accessLevel: 1 | 2 | 3;
  temporaryPassword?: string;
}) {
  if (!db) throw new Error("Conexão com o banco indisponível.");

  const email = input.email.trim().toLowerCase();

  if (isNeonBackend) {
    let saved = await provisionRemoteMunicipalStaffAccount({
      email,
      municipalityId: input.municipalityId,
      role: input.role,
      name: input.name,
      title: input.title,
      accessLevel: input.accessLevel,
    });

    if (!saved.ready && saved.reason === "auth_missing") {
      const temporaryPassword = input.temporaryPassword?.trim() ?? "";
      if (!temporaryPassword) {
        throw new Error(
          "Informe uma senha provisória para criar a conta do servidor.",
        );
      }

      await createDetachedNeonEmailAccount({
        email,
        name: input.name,
        password: temporaryPassword,
      });

      for (const delayMs of [0, 120, 320, 700]) {
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        saved = await provisionRemoteMunicipalStaffAccount({
          email,
          municipalityId: input.municipalityId,
          role: input.role,
          name: input.name,
          title: input.title,
          accessLevel: input.accessLevel,
        });
        if (saved.ready) break;
      }
    }

    if (!saved.ready || !saved.userId) {
      throw new Error(
        "A conta de autenticação foi criada, mas o vínculo municipal ainda não foi confirmado. Tente salvar novamente.",
      );
    }

    return saved;
  }

  const { data, error } = await db
    .from("profiles")
    .select("id, user_id, municipality_id")
    .eq("email", email)
    .is("deleted_at", null)
    .limit(2);
  if (error) throw new Error(error.message || "Não foi possível localizar a conta.");
  if (data?.length !== 1) {
    throw new Error("Conta não encontrada. Crie e confirme o acesso antes de vincular a equipe municipal.");
  }
  if (data[0].municipality_id !== input.municipalityId) {
    throw new Error("A conta não está vinculada a esta Prefeitura.");
  }

  const targetUserId =
    (isNeonBackend ? data[0].id : data[0].user_id) ??
    data[0].id ??
    data[0].user_id;

  if (!targetUserId) {
    throw new Error("A conta não possui um perfil válido para vinculação.");
  }

  const saved = await manageRemoteUserAccess({
    userId: targetUserId,
    municipalityId: input.municipalityId,
    role: input.role,
    name: input.name,
    title: input.title,
    accessLevel: input.accessLevel,
    accountStatus: "active",
  });
  return { userId: targetUserId as string, email, ...saved };
}

export async function upsertRemoteInstitution(input: {
  institutionId?: string;
  tenantId?: string;
  name: string;
  city: string;
  state: string;
  status: string;
  subdomain?: string;
  cnpj: string;
  primaryColor: string;
  accentColor: string;
  secretariat: string;
}) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const normalizedName = input.name.trim();
  const normalizedCity = input.city.trim();
  const normalizedState = input.state.trim().toUpperCase();
  const normalizedSubdomain = buildMunicipalitySlug(input.subdomain);

  if (!normalizedName) {
    throw new Error("O nome da prefeitura é obrigatório para sincronizar com o banco oficial.");
  }

  if (!normalizedCity) {
    throw new Error("A cidade da prefeitura é obrigatória para sincronizar com o banco oficial.");
  }

  if (!normalizedState) {
    throw new Error("O estado da prefeitura é obrigatório para sincronizar com o banco oficial.");
  }

  const tenantId = normalizeUuid(input.institutionId ?? input.tenantId) ?? crypto.randomUUID();
  const municipalitySlug = buildMunicipalitySlug(input.subdomain || input.city || input.name);

  // Neon usa a RPC master com authorization server-side. UPSERT direto em
  // municipalities exige INSERT que nao e concedido ao usuario autenticado.
  if (isNeonBackend) {
    const { data, error } = await db.rpc("upsert_municipality_master", {
      _id: normalizeUuid(input.institutionId ?? input.tenantId),
      _name: normalizedName,
      _city: normalizedCity,
      _state: normalizedState,
      _slug: municipalitySlug,
      _subdomain: normalizedSubdomain,
      _status: normalizeMunicipalityStatus(input.status),
      _secretariat_name: input.secretariat.trim() || null,
      _primary_color: input.primaryColor,
      _accent_color: input.accentColor,
      _cnpj: input.cnpj || null,
    });
    if (error) throw new Error(formatDatabaseError(error));
    const savedId = normalizeUuid(String(data?.id ?? ""));
    if (!savedId) throw new Error("O banco nao confirmou o identificador da Prefeitura salva.");
    return { id: savedId };
  }

  const municipalityPayload: Record<string, unknown> = {
    id: tenantId,
    name: normalizedName,
    official_name: normalizedName,
    display_name: normalizedName,
    city: normalizedCity,
    state: normalizedState,
    slug: municipalitySlug,
    subdomain: normalizedSubdomain,
    status: normalizeMunicipalityStatus(input.status),
    ...(input.secretariat.trim() ? { secretariat_name: input.secretariat.trim() } : {}),
    updated_at: new Date().toISOString(),
  };

  const { error: municipalityError } = await upsertWithColumnRetry(
    "municipalities",
    municipalityPayload,
    "id",
  );

  if (!municipalityError) {
    const { error: municipalityBrandingError } = await upsertWithColumnRetry(
      "municipality_branding",
      {
        municipality_id: tenantId,
        primary_color: input.primaryColor,
        accent_color: input.accentColor,
        official_header_text: normalizedName,
      },
      "municipality_id",
    );

    const { error: municipalitySettingsError } = await upsertWithColumnRetry(
      "municipality_settings",
      {
        municipality_id: tenantId,
        protocol_prefix: "PM",
        guide_prefix: "DAM",
      },
      "municipality_id",
      { ignoreDuplicates: true },
    );

    const municipalityErrors = [
      isMissingRelationError(municipalityBrandingError, "public.municipality_branding") ? null : municipalityBrandingError,
      isMissingRelationError(municipalitySettingsError, "public.municipality_settings") ? null : municipalitySettingsError,
    ].filter(Boolean);

    if (municipalityErrors.length === 0) {
      return { id: tenantId };
    }

    throw municipalityErrors[0];
  }

  if (!isMissingRelationError(municipalityError, "public.municipalities")) {
    throw municipalityError;
  }

  if (isNeonBackend) {
    throw new Error(
      "Schema Neon incompleto: a tabela municipalities é obrigatória e o fallback tenant legado foi desativado.",
    );
  }

  const { error: tenantError } = await db.from("tenants").upsert(
    {
      id: tenantId,
      legal_name: normalizedName,
      display_name: normalizedName,
      cnpj: input.cnpj,
      city: normalizedCity,
      state: normalizedState,
      status: input.status,
      subdomain: normalizedSubdomain || municipalitySlug,
    },
    { onConflict: "id" },
  );
  if (tenantError) throw tenantError;

  const { error: brandingError } = await db.from("tenant_branding").upsert(
    {
      tenant_id: tenantId,
      primary_color: input.primaryColor,
      accent_color: input.accentColor,
      hero_title: input.name,
      hero_subtitle: input.secretariat || null,
    },
    { onConflict: "tenant_id" },
  );
  if (brandingError) throw brandingError;

  return { id: tenantId };
}


export async function saveRemoteInstitutionSettings(
  settings: TenantSettings & {
    institutionId?: string | null;
    // campos extras injetados pelo fluxo de branding
    headerLogoUrl?: string;
    footerLogoUrl?: string;
    headerLogoObjectKey?: string;
    footerLogoObjectKey?: string;
    headerLogoFileName?: string;
    footerLogoFileName?: string;
    headerLogoMimeType?: string;
    footerLogoMimeType?: string;
  },
  options?: {
    saveMasterFeeFields?: boolean;
    masterCommercialOnly?: boolean;
    skipMunicipalityUpdate?: boolean;
    skipMunicipalitySettings?: boolean;
    skipMunicipalityBranding?: boolean;
    brandingVariant?: "header" | "footer";
    municipalityCity?: string;
    municipalityState?: string;
    municipalityFields?: Array<"secretariat" | "email" | "phone" | "address" | "site">;
  },
) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const remoteTenantId = normalizeUuid(
    settings.institutionId ?? settings.tenantId,
  );
  if (!remoteTenantId) {
    console.error(
      "[SIGAPRO][Database] saveRemoteInstitutionSettings: tenantId invalido",
      {
        institutionId: settings.institutionId,
        tenantId: settings.tenantId,
      },
    );
    throw new Error("Tenant inválido para salvar o branding institucional.");
  }

  // The Master contract form has no authority to replay operational snapshots.
  // A separate, scoped, atomic RPC accepts only commercial/contact fields.
  if (options?.masterCommercialOnly) {
    if (!isNeonBackend) throw new Error("O cadastro comercial requer o banco oficial.");
    const { data, error } = await db.rpc("save_municipality_commercial_settings_v270", {
      _municipality_id: remoteTenantId,
      _contact: {
        secretariat: settings.secretariaResponsavel || null,
        email: settings.email || null,
        phone: settings.telefone || null,
        address: settings.endereco || null,
        site: settings.site || null,
      },
      _commercial: {
        admin_contacts: settings.adminContacts ?? [],
        cnpj: settings.cnpj || null,
        site: settings.site || null,
        directorship: settings.diretoriaResponsavel || null,
        directorship_phone: settings.diretoriaTelefone || null,
        directorship_email: settings.diretoriaEmail || null,
        contract_number: settings.contractNumber || null,
        contract_start: settings.contractStart || null,
        contract_end: settings.contractEnd || null,
        monthly_fee: settings.monthlyFee ?? 0,
        setup_fee: settings.setupFee ?? 0,
        signature_mode: settings.signatureMode || "eletronica",
        client_delivery_link: settings.clientDeliveryLink || null,
      },
    });
    if (error) throw new Error(formatDatabaseError(error));
    if (String(data?.municipality_id ?? "") !== remoteTenantId) {
      throw new Error("O banco não confirmou o cadastro comercial desta Prefeitura.");
    }
    return;
  }

  console.log("[SIGAPRO][Database] Salvando branding institucional", {
    remoteTenantId,
    logoUrl: settings.logoUrl,
    headerLogoUrl: settings.headerLogoUrl,
    footerLogoUrl: settings.footerLogoUrl,
    logoStorageProvider: settings.logoStorageProvider,
    headerLogoObjectKey: settings.headerLogoObjectKey,
    footerLogoObjectKey: settings.footerLogoObjectKey,
  });

  // ------------------------------------------------------------------
  // 1. municipality_branding — inclui header/footer logo separados
  // ------------------------------------------------------------------
  const municipalityBrandingPayload: Record<string, unknown> = {
    municipality_id: remoteTenantId,
    updated_at: new Date().toISOString(),
  };
  // Ao salvar só a variante do cabeçalho ou do rodapé, não tocar nos
  // demais espaços nem no brasão. Um upload nunca deve apagar a outra imagem.
  if (!options?.brandingVariant || options.brandingVariant === "header") {
    municipalityBrandingPayload.logo_url = settings.logoUrl || null;
  }
  if (!options?.brandingVariant) {
    municipalityBrandingPayload.coat_of_arms_url = settings.brasaoUrl || null;
  }
  // Não sobrescrever com NULL um logo de variante que não participou desta
  // atualização. undefined = campo não enviado; "" = remoção explícita.
  const optionalBrandingFields = {
    header_logo_url: settings.headerLogoUrl,
    header_logo_object_key: settings.headerLogoObjectKey,
    header_logo_file_name: settings.headerLogoFileName,
    header_logo_mime_type: settings.headerLogoMimeType,
    footer_logo_url: settings.footerLogoUrl,
    footer_logo_object_key: settings.footerLogoObjectKey,
    footer_logo_file_name: settings.footerLogoFileName,
    footer_logo_mime_type: settings.footerLogoMimeType,
  };
  for (const [column, value] of Object.entries(optionalBrandingFields)) {
    if (
      options?.brandingVariant === "header" && column.startsWith("footer_") ||
      options?.brandingVariant === "footer" && column.startsWith("header_")
    ) continue;
    if (value !== undefined) municipalityBrandingPayload[column] = value || null;
  }

  // ------------------------------------------------------------------
  // 2. municipality_settings — geral_settings inclui escalas por variante
  // ------------------------------------------------------------------
  const municipalitySettingsPayload = {
    municipality_id: remoteTenantId,
    protocol_prefix: settings.protocoloPrefixo || null,
    guide_prefix: settings.guiaPrefixo || null,
    timezone: "America/Sao_Paulo",
    locale: "pt-BR",
    require_professional_registration:
      settings.registroProfissionalObrigatorio ?? true,
    allow_digital_protocol: true,
    allow_walkin_protocol: false,
    general_settings: {
      admin_contacts: settings.adminContacts ?? [],
      cnpj: settings.cnpj || null,
      postal_code: settings.cep || null,
      city: options?.municipalityCity?.trim() || null,
      state: options?.municipalityState?.trim().toUpperCase() || null,
      site: settings.site || null,
      bandeira_url: settings.bandeiraUrl || null,
      imagem_hero_url: settings.imagemHeroUrl || null,
      resumo_plano_diretor: settings.resumoPlanoDiretor || null,
      resumo_uso_solo: settings.resumoUsoSolo || null,
      leis_complementares: settings.leisComplementares || null,
      link_portal_cliente: settings.linkPortalCliente || null,
      secretariat_phone: settings.secretariaTelefone || null,
      secretariat_email: settings.secretariaEmail || null,
      directorship: settings.diretoriaResponsavel || null,
      directorship_phone: settings.diretoriaTelefone || null,
      directorship_email: settings.diretoriaEmail || null,
      department_ownership: settings.departmentOwnership ?? null,
      footer_contact_source: settings.footerContactSource || "diretoria",
      office_hours: settings.horarioAtendimento || null,
      pix_key: settings.chavePix || null,
      chave_pix: settings.chavePix || null,
      settlement_beneficiary: settings.beneficiarioArrecadacao || null,
      beneficiario_arrecadacao: settings.beneficiarioArrecadacao || null,
      pix_enabled: settings.pixEnabled ?? true,
      pix_key_type: settings.pixKeyType || "cnpj",
      pix_merchant_city: settings.pixMerchantCity || null,
      bank_code: settings.bankCode || null,
      bank_name: settings.bankName || null,
      bank_agency: settings.bankAgency || null,
      bank_agency_digit: settings.bankAgencyDigit || null,
      bank_account: settings.bankAccount || null,
      bank_account_digit: settings.bankAccountDigit || null,
      bank_beneficiary_document: settings.bankBeneficiaryDocument || null,
      bank_collection_mode: settings.bankCollectionMode || "manual",
      bank_agreement_code: settings.bankAgreementCode || null,
      bank_wallet: settings.bankWallet || null,
      bank_instructions: settings.bankInstructions || null,
      payment_provider: settings.paymentProvider || "mercado_pago",
      payment_provider_environment: settings.paymentProviderEnvironment || "test",
      payment_authentication_mode: settings.paymentAuthenticationMode || "automatic",
      contract_number: settings.contractNumber || null,
      contract_start: settings.contractStart || null,
      contract_end: settings.contractEnd || null,
      monthly_fee: settings.monthlyFee ?? 0,
      setup_fee: settings.setupFee ?? 0,
      signature_mode: settings.signatureMode || "eletronica",
      client_delivery_link: settings.clientDeliveryLink || null,
      plan_file_name: settings.planoDiretorArquivoNome || null,
      plan_file_url: settings.planoDiretorArquivoUrl || null,
      plano_diretor_arquivo_nome: settings.planoDiretorArquivoNome || null,
      plano_diretor_arquivo_url: settings.planoDiretorArquivoUrl || null,
      uso_solo_arquivo_nome: settings.usoSoloArquivoNome || null,
      uso_solo_arquivo_url: settings.usoSoloArquivoUrl || null,
      zoneamento_arquivo_nome: settings.zoneamentoArquivoNome || null,
      zoneamento_arquivo_url: settings.zoneamentoArquivoUrl || null,
      zoning_map_file_name: settings.zoneamentoArquivoNome || null,
      zoning_map_file_url: settings.zoneamentoArquivoUrl || null,
      complementary_laws_file_name: settings.leisArquivoNome || null,
      complementary_laws_file_url: settings.leisArquivoUrl || null,
      leis_arquivo_nome: settings.leisArquivoNome || null,
      leis_arquivo_url: settings.leisArquivoUrl || null,
      // Never replay a stale financial snapshot from an unrelated branding save.
      ...(!isNeonBackend || options?.saveMasterFeeFields ? {
      fee_protocol: settings.taxaProtocolo ?? 35.24,
      taxa_protocolo: settings.taxaProtocolo ?? 35.24,
      fee_iss_m2: settings.taxaIssPorMetroQuadrado ?? 0,
      taxa_iss_por_metro_quadrado: settings.taxaIssPorMetroQuadrado ?? 0,
      iss_rate_profiles: settings.issRateProfiles ?? null,
      fee_final_approval: settings.taxaAprovacaoFinal ?? 0,
      taxa_aprovacao_final: settings.taxaAprovacaoFinal ?? 0,
      approval_aliquot_percent: settings.approvalAliquotPercent ?? 5,
      approval_rate_profiles: settings.approvalRateProfiles ?? null,
      } : {}),
      iss_stage_enabled: settings.issStageEnabled ?? true,
      final_approval_fee_enabled: settings.finalApprovalFeeEnabled ?? true,
      construction_guide_issuer_mode: settings.constructionGuideIssuerMode ?? "analise",
      // escalas por variante no general_settings para leitura futura
      logo_scale: settings.logoScale ?? 1,
      logo_offset_x: settings.logoOffsetX ?? 0,
      logo_offset_y: settings.logoOffsetY ?? 0,
      header_logo_scale: settings.headerLogoScale ?? settings.logoScale ?? 1,
      header_logo_offset_x:
        settings.headerLogoOffsetX ?? settings.logoOffsetX ?? 0,
      header_logo_offset_y:
        settings.headerLogoOffsetY ?? settings.logoOffsetY ?? 0,
      footer_logo_scale: settings.footerLogoScale ?? settings.logoScale ?? 1,
      footer_logo_offset_x:
        settings.footerLogoOffsetX ?? settings.logoOffsetX ?? 0,
      footer_logo_offset_y:
        settings.footerLogoOffsetY ?? settings.logoOffsetY ?? 0,
      logo_storage_provider: settings.logoStorageProvider || null,
      logo_bucket: settings.logoBucket || null,
      logo_object_key: settings.logoObjectKey || null,
      logo_file_name: settings.logoFileName || null,
      logo_file_size: settings.logoFileSize ?? null,
    },
  };

  // ------------------------------------------------------------------
  // 3. municipalities — dados gerais da prefeitura
  // ------------------------------------------------------------------
  const municipalityUpdatePayload: Record<string, unknown> = {};
  const includeMunicipalityField = (field: "secretariat" | "email" | "phone" | "address" | "site") =>
    !options?.municipalityFields || options.municipalityFields.includes(field);
  if (includeMunicipalityField("secretariat")) municipalityUpdatePayload.secretariat_name = settings.secretariaResponsavel || null;
  if (includeMunicipalityField("email")) {
    municipalityUpdatePayload.email = settings.email || null;
  }
  if (includeMunicipalityField("phone")) {
    municipalityUpdatePayload.phone = settings.telefone || null;
  }
  if (includeMunicipalityField("address")) municipalityUpdatePayload.address = settings.endereco || null;
  if (includeMunicipalityField("site")) municipalityUpdatePayload.custom_domain = settings.site || null;
  if (options?.municipalityCity !== undefined) {
    municipalityUpdatePayload.city = options.municipalityCity.trim();
  }
  if (options?.municipalityState !== undefined) {
    municipalityUpdatePayload.state = options.municipalityState.trim().toUpperCase();
  }

  // Executa as três operações
  // UPDATE avoids PostgreSQL checking NOT NULL "name" on an incomplete UPSERT.
  const municipalityUpdateResult = options?.skipMunicipalityUpdate
    ? { data: null, error: null }
    : await withTimeout(
        (async () => db.from("municipalities").update(municipalityUpdatePayload).eq("id", remoteTenantId).select("id").maybeSingle())(),
        "municipalities update",
        12000,
      );
  if (!options?.skipMunicipalityUpdate && !municipalityUpdateResult.error && !municipalityUpdateResult.data) {
    throw new Error("Prefeitura não encontrada ou sem permissão para atualizar seus dados institucionais.");
  }
  if (municipalityUpdateResult.error && !isMissingRelationError(municipalityUpdateResult.error, "public.municipalities")) {
    throw new Error(formatDatabaseError(municipalityUpdateResult.error));
  }

  // A RPC protege o escopo por Prefeitura e atualiza as configuracoes
  // existentes sem exigir INSERT/UPDATE direto nas tabelas protegidas.
  // O merge de general_settings preserva chaves que outros modulos salvaram.
  if (isNeonBackend) {
    const { municipality_id: _settingsId, ...settingsChanges } = municipalitySettingsPayload;
    const { municipality_id: _brandingId, updated_at: _brandingUpdatedAt, ...brandingChanges } = municipalityBrandingPayload;
    const { data, error } = await withTimeout(
      db.rpc("save_municipality_configuration", {
        _municipality_id: remoteTenantId,
        _settings: options?.skipMunicipalitySettings ? {} : settingsChanges,
        _branding: options?.skipMunicipalityBranding ? {} : brandingChanges,
      }),
      "save_municipality_configuration",
      12000,
    ) as {
      data?: { municipality_id?: string } | null;
      error?: { message?: string; details?: string; hint?: string; code?: string } | null;
    };
    if (error) throw new Error(formatDatabaseError(error));
    if (String(data?.municipality_id ?? "") !== remoteTenantId) {
      throw new Error("O banco nao confirmou a atualizacao institucional desta Prefeitura.");
    }
    if (!options?.skipMunicipalityBranding && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("sigapro-branding-updated", {
        detail: { municipalityId: remoteTenantId },
      }));
    }
    return;
  }

  const municipalitySettingsResult = options?.skipMunicipalitySettings
    ? { error: null }
    : await withTimeout(
        upsertWithColumnRetry(
          "municipality_settings",
          municipalitySettingsPayload,
          "municipality_id",
        ),
        "municipality_settings upsert",
        12000,
      );

  // municipality_branding com retry para colunas ausentes (colunas header/footer
  // podem não existir em bancos mais antigos — graceful degradation)
  const upsertMunicipalityBranding = async () => {
    const currentPayload: Record<string, unknown> = {
      ...municipalityBrandingPayload,
    };
    let lastError: { message?: string } | null = null;

    for (let attempt = 0; attempt < 8; attempt += 1) {
      // PATCH em registros já existentes: atualiza somente as colunas
      // presentes no payload e não limpa logos de outras variantes.
      const { municipality_id: _municipalityId, ...changes } = currentPayload;
      const existing = await db
        .from("municipality_branding")
        .update(changes)
        .eq("municipality_id", remoteTenantId)
        .select("municipality_id")
        .maybeSingle();
      // Cadastro novo: só então efetuar INSERT/UPSERT com identidade correta.
      const result = existing.error || existing.data
        ? existing
        : await db
            .from("municipality_branding")
            .upsert(currentPayload, { onConflict: "municipality_id" });
      lastError = result.error;

      if (!lastError) {
        console.log(
          "[SIGAPRO][Database] municipality_branding salvo com sucesso",
          { attempt },
        );
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("sigapro-branding-updated", {
              detail: { municipalityId: remoteTenantId },
            }),
          );
        }
        return result;
      }

      if (!isMissingColumnError(lastError) || isNeonBackend) break;

      const missingColumn = getMissingColumnName(lastError);
      if (!missingColumn || !(missingColumn in currentPayload)) break;

      console.warn(
        "[SIGAPRO][Database] Coluna ausente em municipality_branding, removendo e tentando novamente",
        { missingColumn },
      );
      delete currentPayload[missingColumn];
    }

    return { error: lastError };
  };

  const municipalityBrandingResult = options?.skipMunicipalityBranding
    ? { error: null }
    : await withTimeout(
        upsertMunicipalityBranding(),
        "municipality_branding upsert",
        12000,
      );

  const municipalityUpdateMissing = isMissingRelationError(
    municipalityUpdateResult.error,
    "public.municipalities",
  );
  const municipalitySettingsMissing =
    options?.skipMunicipalitySettings
      ? false
      : isMissingRelationError(
          municipalitySettingsResult.error,
          "public.municipality_settings",
        );
  const municipalityBrandingMissing = options?.skipMunicipalityBranding || isMissingRelationError(
    municipalityBrandingResult.error,
    "public.municipality_branding",
  );

  const municipalityErrors = [
    municipalityUpdateMissing ? null : municipalityUpdateResult.error,
    municipalitySettingsMissing ? null : municipalitySettingsResult.error,
    municipalityBrandingMissing ? null : municipalityBrandingResult.error,
  ].filter(Boolean);
  const onlyMissingRelations =
    municipalityUpdateMissing &&
    municipalitySettingsMissing &&
    municipalityBrandingMissing;

  if (municipalityErrors.length === 0 && !onlyMissingRelations) {
    console.log(
      "[SIGAPRO][Database] Branding salvo com sucesso via municipalities",
      {
        remoteTenantId,
      },
    );
    return;
  }

  if (!onlyMissingRelations) {
    const firstError = municipalityErrors[0];
    const formatted = formatDatabaseError(firstError);
    console.error("[SIGAPRO][Database] Falha ao salvar branding", {
      remoteTenantId,
      error: formatted,
    });
    throw new Error(formatted);
  }

  if (isNeonBackend) {
    throw new Error(
      "Schema Neon incompleto: municipalities, municipality_settings e municipality_branding são obrigatórias. Nenhum dado foi salvo no schema legado.",
    );
  }

  // ------------------------------------------------------------------
  // Fallback exclusivo do rollback Supabase: tenant_settings / tenant_branding
  // ------------------------------------------------------------------
  console.warn(
    "[SIGAPRO][Legacy Supabase] Tabelas municipality_* ausentes. Tentando fallback tenant_*",
  );

  const settingsPayload = {
    tenant_id: remoteTenantId,
    cnpj: settings.cnpj || null,
    endereco: settings.endereco || null,
    telefone: settings.telefone || null,
    email: settings.email || null,
    site: settings.site || null,
    secretaria_responsavel: settings.secretariaResponsavel || null,
    diretoria_responsavel: settings.diretoriaResponsavel || null,
    diretoria_telefone: settings.diretoriaTelefone || null,
    diretoria_email: settings.diretoriaEmail || null,
    horario_atendimento: settings.horarioAtendimento || null,
    brasao_url: settings.brasaoUrl || null,
    bandeira_url: settings.bandeiraUrl || null,
    logo_url: settings.logoUrl || null,
    imagem_hero_url: settings.imagemHeroUrl || null,
    resumo_plano_diretor: settings.resumoPlanoDiretor || null,
    resumo_uso_solo: settings.resumoUsoSolo || null,
    leis_complementares: settings.leisComplementares || null,
    link_portal_cliente: settings.linkPortalCliente || null,
    protocolo_prefixo: settings.protocoloPrefixo || null,
    guia_prefixo: settings.guiaPrefixo || null,
    chave_pix: settings.chavePix || null,
    beneficiario_arrecadacao: settings.beneficiarioArrecadacao || null,
    contract_number: settings.contractNumber || null,
    contract_start: settings.contractStart || null,
    contract_end: settings.contractEnd || null,
    monthly_fee: settings.monthlyFee ?? 0,
    setup_fee: settings.setupFee ?? 0,
    signature_mode: settings.signatureMode || "eletronica",
    client_delivery_link: settings.clientDeliveryLink || null,
    plano_diretor_arquivo_nome: settings.planoDiretorArquivoNome || null,
    plano_diretor_arquivo_url: settings.planoDiretorArquivoUrl || null,
    uso_solo_arquivo_nome: settings.usoSoloArquivoNome || null,
    uso_solo_arquivo_url: settings.usoSoloArquivoUrl || null,
    leis_arquivo_nome: settings.leisArquivoNome || null,
    leis_arquivo_url: settings.leisArquivoUrl || null,
    logo_scale: settings.logoScale ?? 1,
    logo_offset_x: settings.logoOffsetX ?? 0,
    logo_offset_y: settings.logoOffsetY ?? 0,
    header_logo_scale: settings.headerLogoScale ?? settings.logoScale ?? 1,
    header_logo_offset_x:
      settings.headerLogoOffsetX ?? settings.logoOffsetX ?? 0,
    header_logo_offset_y:
      settings.headerLogoOffsetY ?? settings.logoOffsetY ?? 0,
    footer_logo_scale: settings.footerLogoScale ?? settings.logoScale ?? 1,
    footer_logo_offset_x:
      settings.footerLogoOffsetX ?? settings.logoOffsetX ?? 0,
    footer_logo_offset_y:
      settings.footerLogoOffsetY ?? settings.logoOffsetY ?? 0,
    logo_alt: settings.logoAlt || null,
    logo_updated_at: settings.logoUpdatedAt || null,
    logo_updated_by: normalizeUuid(settings.logoUpdatedBy),
    logo_frame_mode: settings.logoFrameMode || "soft-square",
    logo_fit_mode: settings.logoFitMode || "contain",
    header_logo_frame_mode:
      settings.headerLogoFrameMode || settings.logoFrameMode || "soft-square",
    header_logo_fit_mode:
      settings.headerLogoFitMode || settings.logoFitMode || "contain",
    footer_logo_frame_mode:
      settings.footerLogoFrameMode || settings.logoFrameMode || "soft-square",
    footer_logo_fit_mode:
      settings.footerLogoFitMode || settings.logoFitMode || "contain",
    taxa_protocolo: settings.taxaProtocolo ?? 35.24,
    taxa_iss_por_metro_quadrado: settings.taxaIssPorMetroQuadrado ?? 0,
    taxa_aprovacao_final: settings.taxaAprovacaoFinal ?? 0,
    registro_profissional_obrigatorio:
      settings.registroProfissionalObrigatorio ?? true,
  };

  const { error: settingsError } = await db
    .from("tenant_settings")
    .upsert(settingsPayload, { onConflict: "tenant_id" });

  if (!settingsError) return;

  if (!isMissingRelationError(settingsError, "public.tenant_settings")) {
    throw settingsError;
  }

  const brandingFallbackPayload = {
    tenant_id: remoteTenantId,
    logo_url: settings.logoUrl || null,
    hero_subtitle: settings.secretariaResponsavel || null,
    logo_scale: settings.logoScale ?? 1,
    logo_offset_x: settings.logoOffsetX ?? 0,
    logo_offset_y: settings.logoOffsetY ?? 0,
    header_logo_scale: settings.headerLogoScale ?? settings.logoScale ?? 1,
    header_logo_offset_x:
      settings.headerLogoOffsetX ?? settings.logoOffsetX ?? 0,
    header_logo_offset_y:
      settings.headerLogoOffsetY ?? settings.logoOffsetY ?? 0,
    footer_logo_scale: settings.footerLogoScale ?? settings.logoScale ?? 1,
    footer_logo_offset_x:
      settings.footerLogoOffsetX ?? settings.logoOffsetX ?? 0,
    footer_logo_offset_y:
      settings.footerLogoOffsetY ?? settings.logoOffsetY ?? 0,
    logo_alt: settings.logoAlt || null,
    logo_updated_at: settings.logoUpdatedAt || null,
    logo_updated_by: normalizeUuid(settings.logoUpdatedBy),
    logo_frame_mode: settings.logoFrameMode || "soft-square",
    logo_fit_mode: settings.logoFitMode || "contain",
    header_logo_frame_mode:
      settings.headerLogoFrameMode || settings.logoFrameMode || "soft-square",
    header_logo_fit_mode:
      settings.headerLogoFitMode || settings.logoFitMode || "contain",
    footer_logo_frame_mode:
      settings.footerLogoFrameMode || settings.logoFrameMode || "soft-square",
    footer_logo_fit_mode:
      settings.footerLogoFitMode || settings.logoFitMode || "contain",
  };

  const { error: brandingError } = await db
    .from("tenant_branding")
    .upsert(brandingFallbackPayload, { onConflict: "tenant_id" });

  if (brandingError && isMissingColumnError(brandingError)) {
    const { error: legacyBrandingError } = await db
      .from("tenant_branding")
      .upsert(
        {
          tenant_id: remoteTenantId,
          logo_url: settings.logoUrl || null,
          hero_subtitle: settings.secretariaResponsavel || null,
        },
        { onConflict: "tenant_id" },
      );

    if (!legacyBrandingError) return;
    throw new Error(
      legacyBrandingError.message || "Falha ao salvar o branding institucional.",
    );
  }

  if (brandingError) {
    throw new Error(
      brandingError.message || "Falha ao salvar o branding institucional.",
    );
  }
}

export async function upsertRemotePlan(plan: PlanItem) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const payload: Record<string, unknown> = {
    id: normalizeUuid(plan.id) ?? plan.id,
    code: buildPlanCode(plan),
    account_level: plan.accountLevel,
    name: plan.name,
    subtitle: plan.subtitle,
    description: plan.description,
    price: plan.price,
    billing_cycle: plan.billingCycle,
    badge: plan.badge || null,
    badge_variant: plan.badgeVariant,
    features_included: plan.featuresIncluded,
    features_excluded: plan.featuresExcluded,
    modules_included: plan.modulesIncluded,
    max_users: plan.maxUsers,
    max_processes: plan.maxProcesses,
    max_departments: plan.maxDepartments,
    max_storage_gb: plan.maxStorageGb,
    is_featured: plan.isFeatured,
    is_active: plan.isActive,
    is_enabled: plan.isActive,
    is_public: plan.isPublic,
    is_internal_only: plan.isInternalOnly,
    is_custom: plan.isCustom,
    is_visible_in_master: plan.isVisibleInMaster,
    display_order: plan.displayOrder,
    accent_color: plan.accentColor,
    notes: plan.notes || null,
    updated_at: new Date().toISOString(),
  };

  if (isNeonBackend) {
    const { data, error } = await db.rpc("upsert_plan_master", { _payload: payload });
    if (error) throw new Error(formatDatabaseError(error));
    if (String(data?.id ?? "") !== plan.id) {
      throw new Error("O banco nao confirmou a atualizacao do plano comercial.");
    }
    return plan;
  }

  const { error } = await upsertWithColumnRetry("plans", payload, "id");

  if (error) {
    if (isMissingRelationError(error, "public.plans")) {
      throw new Error("A tabela de planos ainda não foi aplicada no banco remoto.");
    }
    throw new Error(error.message || "Falha ao salvar o plano.");
  }

  return plan;
}

export async function saveRemoteClientPlanAssignment(assignment: ClientPlanAssignment) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const payload: Record<string, unknown> = {
    id: normalizeUuid(assignment.id) ?? assignment.id,
    municipality_id: assignment.municipalityId,
    plan_id: assignment.planId,
    contract_status: assignment.contractStatus,
    starts_at: assignment.startsAt || null,
    ends_at: assignment.endsAt || null,
    billing_cycle: assignment.billingCycle,
    billing_notes: assignment.billingNotes || null,
    custom_price: assignment.customPrice,
    is_custom: assignment.isCustom,
    updated_at: new Date().toISOString(),
  };

  // O contrato tem UNIQUE(municipality_id), e o banco reserva a
  // escrita a RPC master. Ela preserva o ID existente no ON CONFLICT e
  // revalida os limites contratados antes de confirmar a alteracao.
  if (isNeonBackend) {
    const { data, error } = await db.rpc("save_client_plan_assignment_master", {
      _payload: payload,
    });
    if (error) throw new Error(formatDatabaseError(error));
    if (String(data?.municipality_id ?? "") !== assignment.municipalityId ||
        String(data?.plan_id ?? "") !== assignment.planId) {
      throw new Error("O banco nao confirmou o novo vinculo contratual da Prefeitura.");
    }
    return { ...assignment, id: String(data.id) };
  }

  const { error } = await upsertWithColumnRetry("client_plan_assignments", payload, "id");

  if (error) {
    if (isMissingRelationError(error, "public.client_plan_assignments")) {
      throw new Error("A tabela de contratos de planos ainda não foi aplicada no banco remoto.");
    }
    throw new Error(error.message || "Falha ao salvar o vínculo comercial.");
  }

  return assignment;
}

// The history is fetched from the existing Master-only RLS table.
export async function listRemoteCommercialMaterials() {
  if(!db)throw new Error("Banco oficial indisponível.");
  const {data,error}=await db.from("commercial_materials")
    .select("id,plan_ids,model_type,material_type,customer_name,title,subtitle,created_at,pdf_url")
    .order("created_at",{ascending:false}).limit(8);
  if(error)throw new Error(error.message||"Não foi possível consultar o histórico comercial.");
  return (data??[]).map(row=>({
    id:String(row.id??""),
    planIds:Array.isArray(row.plan_ids)?row.plan_ids.filter((id:unknown):id is string=>typeof id==="string"):[],
    materialType:String(row.material_type??"proposta"),
    templateId:String(row.model_type??"executivo"),
    customerName:String(row.customer_name??""),
    title:String(row.title??"Material comercial"),
    subtitle:String(row.subtitle??""),
    createdAt:String(row.created_at??""),
    hasPdf:Boolean(row.pdf_url),
  })).filter(row=>row.id);
}

export type CommercialMaterialPayload = {
  planIds: string[];
  modelType: string;
  materialType: string;
  customerName?: string;
  customerContact?: string;
  responsibleName?: string;
  responsibleRole?: string;
  title?: string;
  subtitle?: string;
  generatedContent?: Record<string, unknown>;
  pdfUrl?: string;
  shareSlug?: string;
  isPublic?: boolean;
  status?: "draft" | "active" | "archived";
  validUntil?: string;
  notes?: string;
};

export async function saveRemoteCommercialMaterial(material: CommercialMaterialPayload) {
  if (!db) {
    throw new Error("Banco oficial indisponível.");
  }

  const userResult = await db.auth.getUser();
  const payload: Record<string, unknown> = {
    created_by: userResult.data.user?.id ?? null,
    plan_ids: material.planIds,
    model_type: material.modelType,
    material_type: material.materialType,
    customer_name: material.customerName || null,
    customer_contact: material.customerContact || null,
    responsible_name: material.responsibleName || null,
    responsible_role: material.responsibleRole || null,
    title: material.title,
    subtitle: material.subtitle || null,
    generated_content: material.generatedContent ?? {},
    pdf_url: material.pdfUrl || null,
    share_slug: material.shareSlug || null,
    is_public: material.isPublic ?? false,
    status: material.status ?? "draft",
    valid_until: material.validUntil || null,
    notes: material.notes || null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await db
    .from("commercial_materials")
    .insert(payload)
    .select("id")
    .single();

  if (error) {
    if (isMissingRelationError(error, "public.commercial_materials")) {
      throw new Error("A tabela de materiais comerciais ainda nao foi aplicada no banco remoto.");
    }
    throw new Error(error.message || "Falha ao salvar o material comercial.");
  }

  return String(data?.id ?? "");
}

export type DemoContactRequestPayload = {
  fullName?: string;
  email: string;
  phone: string;
  organization: string;
  roleTitle: string;
  message?: string;
  origin?: string;
  interest?: string;
};

export async function saveDemoContactRequest(input: DemoContactRequestPayload) {
  if (!db) throw new Error("Serviço comercial indisponível. Tente novamente mais tarde.");
  const { data, error } = await db.rpc("submit_demo_contact_request", {
    _full_name: (input.fullName ?? "").trim(),
    _email: input.email.trim().toLowerCase(),
    _phone: input.phone.trim(),
    _organization: input.organization.trim(),
    _role_title: input.roleTitle.trim(),
    _message: input.message?.trim() || null,
    _origin: input.origin === "solicitacao_demonstracao" ? input.origin : "demo_modal_contact",
    _interest: input.interest?.trim() || "apresentacao_sigapro",
  });
  if (error || typeof data !== "string" || !/^[0-9a-f-]{36}$/i.test(data)) {
    throw new Error("Não foi possível confirmar o registro da solicitação. Tente novamente.");
  }
  // The database receipt is authoritative; notification failure must not turn a saved request into a duplicate submission.
  try {
    await fetch("/api/storage-connection", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({action:"commercial-email-dispatch",requestId:data}),
      signal:AbortSignal.timeout(12000),
    });
  } catch { /* Outbox persists independently of the notification transport. */ }
  return data;
}

export async function loadPublicPlansCatalog() {
  if (!db) {
    return [] as PlanItem[];
  }

  const { data, error } = await db
    .from("plans")
    .select("*")
    .eq("is_public", true)
    .eq("is_active", true)
    .order("display_order", { ascending: true });

  if (error) {
    if (isMissingRelationError(error, "public.plans")) {
      return [] as PlanItem[];
    }
    if (isMissingColumnError(error)) {
      return [] as PlanItem[];
    }
    throw error;
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    accountLevel: row.account_level ?? row.name ?? "Plano",
    name: row.name ?? "Plano",
    subtitle: row.subtitle ?? "",
    description: row.description ?? "",
    price: Number(row.price ?? 0),
    billingCycle:
      row.billing_cycle === "anual" || row.billing_cycle === "personalizado"
        ? row.billing_cycle
        : "mensal",
    badge: row.badge ?? "",
    badgeVariant: row.badge_variant ?? "default",
    featuresIncluded: Array.isArray(row.features_included) ? row.features_included : [],
    featuresExcluded: Array.isArray(row.features_excluded) ? row.features_excluded : [],
    modulesIncluded: Array.isArray(row.modules_included) ? row.modules_included : [],
    maxUsers: row.max_users ?? null,
    maxProcesses: row.max_processes ?? null,
    maxDepartments: row.max_departments ?? null,
    maxStorageGb: row.max_storage_gb ?? null,
    isFeatured: Boolean(row.is_featured ?? false),
    isActive: Boolean(row.is_active ?? row.is_enabled ?? true),
    isPublic: Boolean(row.is_public ?? false),
    isInternalOnly: Boolean(row.is_internal_only ?? false),
    isCustom: Boolean(row.is_custom ?? false),
    isVisibleInMaster: Boolean(row.is_visible_in_master ?? true),
    displayOrder: Number(row.display_order ?? 0),
    accentColor: row.accent_color ?? "#1d4ed8",
    notes: row.notes ?? "",
    createdAt: row.created_at ?? new Date().toISOString(),
    updatedAt: row.updated_at ?? row.created_at ?? new Date().toISOString(),
  })) as PlanItem[];
}


export async function listRemoteMunicipalAuthorityDesignations(municipalityId:string,profileId:string){
 if(!db||!isNeonBackend)throw new Error("Cadastro institucional indisponível.");
 const {data,error}=await db.rpc("list_municipal_authority_designations_v1",{_municipality_id:municipalityId,_profile_id:profileId});
 if(error)throw new Error(error.message||"Falha ao consultar designações.");
 return parseAuthorityDesignations(data,municipalityId,profileId);
}
export async function setRemoteMunicipalAuthorityDesignation(municipalityId:string,profileId:string,departmentId:string,enabled:boolean){
 if(!db||!isNeonBackend)throw new Error("Cadastro institucional indisponível.");
 const {data,error}=await db.rpc("set_municipal_authority_designation_v1",{_municipality_id:municipalityId,_profile_id:profileId,_department_id:departmentId,_enabled:enabled});
 if(error)throw new Error(error.message||"Falha ao salvar designação.");
 return parseAuthorityDesignations(data,municipalityId,profileId);
}

export async function setRemoteMunicipalAuthorityPreferences(municipalityId:string,profileId:string,designationId:string,makePrimary:boolean|null,urbanismAuthorized:boolean|null){
 if(!db||!isNeonBackend)throw Error("Cadastro institucional indisponível.");
 const {data,error}=await db.rpc("set_municipal_authority_preferences_v1",{_municipality_id:municipalityId,_profile_id:profileId,_designation_id:designationId,_make_primary:makePrimary,_urbanism_authorized:urbanismAuthorized});
 if(error)throw Error(error.message||"Falha ao definir competência institucional.");
 return parseAuthorityDesignations(data,municipalityId,profileId);
}
export async function listRemoteMunicipalIdentityBadges(municipalityId:string,profileIds:readonly string[]){
 if(!db||!isNeonBackend||!profileIds.length)return [];
 if(profileIds.length>100)throw Error("Consulta de identificação excedeu a página autorizada.");
 const {data,error}=await db.rpc("list_municipal_identity_badges_v1",{_municipality_id:municipalityId,_profile_ids:[...profileIds]});
 if(error)throw Error(error.message||"Identificação institucional indisponível.");
 return parseMunicipalIdentityBadges(data,municipalityId,profileIds);
}
export async function getRemoteMunicipalAuthorityCapabilities(processId:string){
 if(!db||!isNeonBackend)throw Error("Competência institucional indisponível.");
 const {data,error}=await db.rpc("get_current_municipal_authority_capabilities_v1",{_process_id:processId});
 if(error)throw Error(error.message||"Competência institucional indisponível.");
 return parseMunicipalAuthorityCapabilities(data);
}

export async function setRemoteMunicipalStaffIdentityPrimary(municipalityId:string,profileId:string,departmentId:string|null){
 if(!db||!isNeonBackend)throw Error("Identificação institucional indisponível.");
 const {data,error}=await db.rpc("set_municipal_staff_identity_primary_v1",{_municipality_id:municipalityId,_profile_id:profileId,_department_id:departmentId});
 if(error)throw Error(error.message||"Falha ao fixar a unidade de identificação.");
 return parseMunicipalIdentityBadges(data,municipalityId,[profileId]);
}

export async function municipalTiWorkspace<T=unknown>(municipalityId:string,action:string,payload:Record<string,unknown>={}):Promise<T>{if(!db||!isNeonBackend)throw Error("Gestão TI exige o Neon.");const {data,error}=await callMunicipalRpc("municipal_ti_workspace_v1",action,()=>db.rpc("municipal_ti_workspace_v1",{m:municipalityId,a:action,payload}));if(error)throw Object.assign(Error(municipalRpcMessage(error,"Operação não autorizada.")),{code:error.code});if(!data||typeof data!=="object")throw Error("Operação não confirmada.");return data as T;}

export type LicenseSandboxCharge={method:"pix"|"boleto";reference:string;amount_cents:number;order_id?:string;payment_id?:string;provider_status?:string;provider_detail?:string;qr_code?:string;digitable_line?:string;observed_accredited?:boolean};
export async function municipalLicenseSandboxBank(municipalityId:string,requestId:string,action:"get"|"issue"|"sync",method?:"pix"|"boleto"){
 const session=(await db?.auth?.getSession?.())?.data?.session;const token=session?.access_token||session?.accessToken||session?.token;if(!token)throw Error("Sessão expirada.");
 const response=await fetch("/api/mercadopago?action=qa-license-bank",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},cache:"no-store",body:JSON.stringify({municipalityId,requestId,action,method})});const result=await response.json().catch(()=>null);if(!response.ok||result?.ok!==true||result?.sandboxOnly!==true)throw Error(result?.error||"Operação de teste não confirmada.");return result.charge as LicenseSandboxCharge|null;
}
export async function protocolFeeSandboxBank(municipalityId:string,module:"servicos"|"licencas",requestId:string,action:"get"|"issue"|"sync",method?:"pix"|"boleto"){
 const session=(await db?.auth?.getSession?.())?.data?.session;const token=session?.access_token||session?.accessToken||session?.token;if(!token)throw Error("Sessão expirada.");
 const response=await fetch("/api/mercadopago?action=qa-protocol-fee-bank",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},cache:"no-store",body:JSON.stringify({municipalityId,module,requestId,action,method})});
 const result=await response.json().catch(()=>null);
 if(!response.ok||result?.ok!==true||result?.sandboxOnly!==true)throw Error(result?.error||"Operação de teste não confirmada.");
 const charge=result.charge;
 if(charge!==null&&(!charge||charge.municipality_id!==municipalityId||charge.module!==module||charge.request_id!==requestId))throw Error("Cobrança de teste fora do escopo.");
 return charge as LicenseSandboxCharge|null;
}
export async function confirmMunicipalLicensePublication(municipalityId:string,documentId:string,password:string,documentHash:string,note:string,validUntil:string,signatureMode:"institutional"|"external"="external"){
 const session=(await db?.auth?.getSession?.())?.data?.session;const token=session?.access_token||session?.accessToken||session?.token;if(!token)throw Error("Sessão expirada. Entre novamente.");
 const response=await fetch("/api/e-sign-artifact?action=municipal-license",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+token},cache:"no-store",body:JSON.stringify({municipalityId,documentId,password,documentHash,note,validUntil,consent:true,signatureMode})});const result=await response.json().catch(()=>null);if(!response.ok||result?.ok!==true)throw Error(result?.error||"Publicação não confirmada. Consulte a licença.");return result.result;
}
export async function signMunicipalCommunication(municipalityId:string,documentId:string,password:string){
 const sessionResult=await db?.auth?.getSession?.();const session=sessionResult?.data?.session;
 const token=session?.access_token||session?.accessToken||session?.token;
 if(!token)throw Error("Sessão expirada. Entre novamente.");
 const response=await fetch("/api/e-sign-artifact?action=municipal-communication",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},cache:"no-store",body:JSON.stringify({municipalityId,documentId,password})});
 const result=await response.json().catch(()=>null);if(!response.ok||result?.ok!==true)throw Error(result?.error||"Assinatura não confirmada.");return result.result;
}

export async function municipalCommunicationThread<T=unknown>(municipalityId:string|null,action:string,payload:Record<string,unknown>={}):Promise<T>{if(!db||!isNeonBackend)throw Error("Comunicação exige conexão institucional.");const {data,error}=await callMunicipalRpc("municipal_communication_thread_v1",action,()=>db.rpc("municipal_communication_thread_v1",{m:municipalityId,a:action,payload}));if(error||!data)throw Error(municipalRpcMessage(error,"Conversa não confirmada."));return data as T;}

export async function municipalCommunicationAttachments<T=unknown>(municipalityId:string,action:string,payload:Record<string,unknown>={}):Promise<T>{if(!db||!isNeonBackend)throw Error("Comunicação exige conexão institucional.");const {data,error}=await callMunicipalRpc("municipal_communication_attachment_v1",action,()=>db.rpc("municipal_communication_attachment_v1",{m:municipalityId,a:action,payload}));if(error||!data)throw Error(municipalRpcMessage(error,"Anexos indisponíveis."));return data as T;}
export async function transferMunicipalCommunicationPdf(municipalityId:string,documentId:string,operation:"upload"|"read",fileOrId:File|string){const result=await db?.auth?.getSession?.();const session=result?.data?.session;const token=session?.access_token||session?.accessToken||session?.token;if(!token)throw Error("Sessão expirada.");return transferMunicipalCommunicationPdfWithToken(token,municipalityId,documentId,operation,fileOrId);}

export async function protocolFeeOperationalReadiness(m:string){if(!db||!isNeonBackend)throw Error("Banco institucional indisponível.");const {data,error}=await db.rpc("protocol_fee_operational_readiness_v153",{m});if(error||!data)throw Error(municipalRpcMessage(error,"Prontidão financeira não confirmada."));return data as {municipalityId:string;financeStaff:number;amountCents:number|null;policyConfigured:boolean;bankState:string};}
export async function municipalReurb<T=unknown>(m:string,a:string,payload:Record<string,unknown>={}):Promise<T>{if(!db||!isNeonBackend)throw Error("Banco institucional indisponível.");const {data,error}=await callMunicipalRpc("municipal_reurb_v157",a,()=>db.rpc("municipal_reurb_v157",{m,a,payload}));if(error||!data)throw Error(municipalRpcMessage(error,"Operação fundiária não confirmada."));return data as T;}
export async function municipalService<T=unknown>(m:string,a:string,payload:Record<string,unknown>={}):Promise<T>{if(!db||!isNeonBackend)throw Error("Banco institucional indisponível.");const {data,error}=a.startsWith("protocol_fee_")?await db.rpc("municipal_protocol_fee_v141",{m,a:a.slice(13),payload:{module:"servicos",...payload}}):await callMunicipalRpc("municipal_service_v1",a,()=>db.rpc("municipal_service_v1",{m,a,payload}));if(error||!data)throw Error(municipalRpcMessage(error,"Operação não confirmada."));return data as T;}
export async function applyMunicipalUnitTemplates(m:string,selected:string[]):Promise<{created:number;existing:number}>{if(!db||!isNeonBackend)throw Error("Banco institucional indisponível.");const {data,error}=await db.rpc("municipal_unit_templates_v105",{m,a:"apply",selected});if(error||!data)throw Error(municipalRpcMessage(error,"Criação de unidades não confirmada."));notifyMunicipalOrganogramChanged(m);return data as {created:number;existing:number};}
export type LicenseSuccessionQueue={authorized:boolean;rows:{id:string;protocol_number:string|null;status:string;reason:string;reason_code:string;updated_at:string;canOpen?:boolean}[];total:number};
export async function listLicenseSuccessionQueue(m:string,off:number):Promise<LicenseSuccessionQueue>{if(!db||!isNeonBackend)throw Error("Banco institucional indisponível.");const {data,error}=await callMunicipalRpc("list_license_succession_queue_v210","list",()=>db.rpc("list_license_succession_queue_v210",{m,off}));if(error||!data){const raw=String(error?.code??"NO_RESPONSE");const code=/^[A-Za-z0-9_-]{1,32}$/.test(raw)?raw:"UNKNOWN";console.warn("[SIGAPRO][Urbanismo] list_license_succession_queue_v210",{code});throw Object.assign(Error(municipalRpcMessage(error,"Fila institucional indisponível.")),{code});}return data as LicenseSuccessionQueue;}
export async function confirmLicenseAdministrativeOrigin(m:string,rid:string,attachment_id:string,reason:string,independent_confirmation:boolean):Promise<{status:string;transferred:number;remaining?:number}>{if(!db||!isNeonBackend)throw Error("Banco institucional indisponível.");const {data,error}=await db.rpc("confirm_license_administrative_origin_v212",{m,rid,attachment_id,reason,independent_confirmation});if(error||!data)throw Object.assign(Error(municipalRpcMessage(error,"Conferência não confirmada.")),{code:error?.code});return data as {status:string;transferred:number;remaining?:number};}
export async function reconcileMunicipalLicenseSuccession(m:string):Promise<{status:string;workflows:number;policies:number;transferred:number;remaining?:number}>{if(!db||!isNeonBackend)throw Error("Banco institucional indisponível.");const {data,error}=await db.rpc("reconcile_municipal_license_succession_v209",{m});if(error||!data)throw Error(municipalRpcMessage(error,"Substituição institucional não confirmada."));return data as {status:string;workflows:number;policies:number;transferred:number;remaining?:number};}
export async function municipalLicense<T=unknown>(m:string,a:string,payload:Record<string,unknown>={}):Promise<T>{if(!db||!isNeonBackend)throw Error("Banco institucional indisponível.");const {data,error}=a.startsWith("protocol_fee_")?await db.rpc("municipal_protocol_fee_v141",{m,a:a.slice(13),payload:{...payload,module:"licencas"}}):a==="workspace_bootstrap"?await readLicenseWorkspace(()=>db.rpc("municipal_license_workspace_v137",{m,payload}),()=>callMunicipalRpc("municipal_license_v97","context",()=>db.rpc("municipal_license_v97",{m,a:"context",payload:{}})),()=>callMunicipalRpc("municipal_license_v97","list",()=>db.rpc("municipal_license_v97",{m,a:"list",payload}))):await callMunicipalRpc("municipal_license_v97",a,()=>db.rpc("municipal_license_v97",{m,a,payload}));if(error||!data)throw Error(municipalRpcMessage(error,"Operação não confirmada."));return data as T;}
export async function transferMunicipalServicePdf(municipalityId:string,documentId:string,operation:"upload"|"read",fileOrId:File|string,documentKind="complementar",module:"servicos"|"licencas"|"reurb"="servicos"){const result=await db?.auth?.getSession?.();const session=result?.data?.session;const token=session?.access_token||session?.accessToken||session?.token;return transferMunicipalPdfWithToken(token,municipalityId,documentId,operation,fileOrId,documentKind,module);}

export async function municipalSignerDirectory<T=unknown>(municipalityId:string,search:string,offset=0):Promise<T>{return municipalTiWorkspace<T>(municipalityId,"recipients",{folder:"comunicacoes",directory:"signature",search,offset});}
