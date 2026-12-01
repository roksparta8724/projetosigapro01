import {useConfirmedMunicipalTiAdminAccess} from "@/hooks/useMunicipalTiAdminAccess";
import {tiSettingsSection} from "@/lib/municipalTiSections";
import {MunicipalDelegatedSettings} from "./MunicipalDelegatedSettings";
﻿/* eslint-disable react-hooks/exhaustive-deps */
import { FormEvent, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useRef } from "react";
import { ArrowLeft, Bell, Building2, Calculator, CheckCircle2, Flag, Image as ImageIcon, Landmark, Link2, MonitorCog, Palette, ReceiptText, RefreshCw, ScrollText, ShieldPlus, Wallet } from "lucide-react";
import {useLocation, useNavigate } from "react-router-dom";
import { canEditUrbanLegislationManagement } from "@/lib/urbanLegislationAccess";
import { FileDropZone, type UploadedFileItem } from "@/components/platform/FileDropZone";
import { ImageFrameEditor } from "@/components/platform/ImageFrameEditor";
import { InstitutionalLogo } from "@/components/platform/InstitutionalLogo";
import { MunicipalStorageSettings } from "@/components/platform/MunicipalStorageSettings";
import { MunicipalCertificateReadiness } from "@/components/platform/MunicipalCertificateReadiness";
import { MunicipalUrbanRulesSettings } from "@/components/platform/MunicipalUrbanRulesSettings";
import { UrbanLegislationRegistryPanel } from "@/components/platform/UrbanLegislationRegistryPanel";
import { UrbanLegislationContinuityPanel } from "@/components/platform/UrbanLegislationContinuityPanel";
import { MunicipalPaymentSettings } from "@/components/platform/MunicipalPaymentSettings";
import { InternalTabs } from "@/components/platform/InternalTabs";
import { PageHeader } from "@/components/platform/PageHeader";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { SectionCard } from "@/components/platform/SectionCard";
import { PageMainContent, PageMainGrid, PageShell, PageSideContent, PageStatsRow } from "@/components/platform/PageShell";
import { StatCard } from "@/components/platform/StatCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAuthGateway } from "@/hooks/useAuthGateway";
import { useAppBootstrap } from "@/hooks/useAppBootstrap";
import { useInstitutionBranding } from "@/hooks/useInstitutionBranding";
import { useMunicipality } from "@/hooks/useMunicipality";
import { usePlatformData } from "@/hooks/usePlatformData";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import { useTenant } from "@/hooks/useTenant";
import { backendClient, hasBackendEnv } from "@/integrations/backend/databaseClient";
import {
  resolveMunicipalityIdBySubdomain,
  resolveDefaultMunicipalityId,
  resolveDevMunicipalityId,
  resolveCurrentMunicipalityId,
  resolveCurrentMunicipality,
  mapMunicipalityBranding,
} from "@/integrations/backend/municipality";
import {
  getMunicipalityBrandingSafe,
  loadPlatformBranding,
  saveRemoteInstitutionSettings,
  savePlatformBranding,
  uploadInstitutionalBrandingAsset,
  uploadPlatformBrandingAsset,
  upsertRemoteInstitution,
} from "@/integrations/backend/platform";
import { updateInstitutionBranding, type InstitutionalLogoConfigVariant } from "@/lib/institutionBranding";
import {
  fitMunicipalLogoFrame, fullMunicipalLogoFrame,
  MUNICIPAL_LOGO_BASE_RATIO, MUNICIPAL_LOGO_FULL_FIT_ZOOM, MUNICIPAL_LOGO_MAX_ZOOM, MUNICIPAL_FOOTER_LOGO_MAX_ZOOM,
} from "@/lib/municipalLogoFraming";
import { getLegislationOpenUrl, getStableMunicipalLegislationReference, getMunicipalityLogoOpenUrl, getObjectKeyFromPublicUrl, getPublicUrl, getSignedUrlForObject, getSignedUrlForObjectStrict } from "@/integrations/r2/client";
import { uploadFileToStorage } from "@/integrations/r2/storage";
import {
  assertUrbanLegislationWriteAccess, saveMunicipalLegacyLegalAssets,
  type MunicipalLegacyLegalAssetChange,
} from "@/integrations/backend/urbanLegislationRegistryClient";
import {
  getMasterInstitutionBranding,
  loadMasterBranding,
  saveMasterBranding,
  updateMasterBranding,
} from "@/lib/masterBranding";
import { buildTenantFromMunicipalityBundle, buildTenantSettingsFromMunicipality } from "@/lib/municipality";
import { buildMunicipalityPortalUrl } from "@/lib/publicDomain";
import { validateMunicipalPixKey } from "@/lib/paymentCollection";
import { formatCep, lookupCepAddress } from "@/lib/cep";
import { can, desktopThemePresets, mobileThemePresets, type TenantSettings } from "@/lib/platform";

function imageFiles(url: string, label: string): UploadedFileItem[] {
  const persistentRef = String(url || "").trim();
  if (!persistentRef) return [];

  const r2ObjectKey = persistentRef.startsWith("r2:")
    ? persistentRef.slice(3).trim().replace(/^\/+/, "")
    : "";
  const storagePath =
    r2ObjectKey ||
    getObjectKeyFromPublicUrl(persistentRef) ||
    "remote";
  const previewUrl = r2ObjectKey
    ? getMunicipalityLogoOpenUrl(r2ObjectKey)
    : persistentRef;

  return [
    {
      id: `${label}-${encodeURIComponent(persistentRef)}`,
      fileName: label,
      mimeType: "image/*",
      sizeLabel: "imagem salva",
      previewUrl,
      persistentRef,
      storagePath,
    },
  ];
}

function resolveBrandingErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) {
    if (/header_logo_|footer_logo_/i.test(error.message)) {
      return `${error.message} Aplique a migration de header/footer do logo no banco oficial antes de confirmar novamente.`;
    }
    return error.message;
  }

  if (error && typeof error === "object") {
    const message = "message" in error && typeof error.message === "string" ? error.message : "";
    const details = "details" in error && typeof error.details === "string" ? error.details : "";
    const hint = "hint" in error && typeof error.hint === "string" ? error.hint : "";
    const merged = [message, details, hint].filter(Boolean).join(" ");
    if (merged) {
      if (/header_logo_|footer_logo_/i.test(merged)) {
        return `${merged} Aplique a migration de header/footer do logo no banco oficial antes de confirmar novamente.`;
      }
      return merged;
    }
  }

  return fallback;
}

function shallowEqualObject<T extends Record<string, unknown>>(a: T, b: T) {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

function sameFileList(a: UploadedFileItem[], b: UploadedFileItem[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]?.previewUrl !== b[i]?.previewUrl) return false;
    if (a[i]?.persistentRef !== b[i]?.persistentRef) return false;
    if (a[i]?.storagePath !== b[i]?.storagePath) return false;
    if (a[i]?.fileName !== b[i]?.fileName) return false;
  }
  return true;
}

function isRenderablePreviewUrl(value?: string | null) {
  if (!value) return false;
  const normalized = value.trim();
  if (!normalized || normalized.startsWith("r2:")) return false;
  return (
    /^https?:\/\//i.test(normalized) ||
    normalized.startsWith("//") ||
    normalized.startsWith("/") ||
    normalized.startsWith("./") ||
    normalized.startsWith("../") ||
    normalized.startsWith("data:") ||
    normalized.startsWith("blob:")
  );
}

function firstRenderablePreviewUrl(...values: Array<string | null | undefined>) {
  return values
    .map((value) => String(value || "").trim())
    .find((value) => isRenderablePreviewUrl(value)) || "";
}

function storedInstitutionalDocument(
  url: string | null | undefined,
  fileName: string | null | undefined,
  fallbackName: string,
  id: string,
  municipalityId?: string | null,
): UploadedFileItem[] {
  // Older rows saved a six-hour presigned R2 URL instead of the immutable
  // object key. Resolve the original asset inside the SAME municipality.
  const persistentRef = getStableMunicipalLegislationReference(url, municipalityId);
  if (!persistentRef) return [];

  const privateObjectKey = persistentRef.startsWith("r2:")
    ? persistentRef.slice(3).trim()
    : "";

  return [
    {
      id,
      fileName: fileName?.trim() || fallbackName,
      mimeType: "application/pdf",
      sizeLabel: "arquivo salvo",
      previewUrl: privateObjectKey
        ? getLegislationOpenUrl(persistentRef)
        : isRenderablePreviewUrl(persistentRef) ? persistentRef : undefined,
      persistentRef,
      storagePath:
        privateObjectKey ||
        getObjectKeyFromPublicUrl(persistentRef) ||
        "remote",
    },
  ];
}

type MercadoPagoHealth = {
  ok: boolean;
  configured: boolean;
  environment: "test" | "production";
  boletoAvailable: boolean;
  pixAvailable: boolean;
  availableMethods?: Array<{ id: string; name: string; type: string }>;
  error?: string;
};

export function ConfiguracoesPage(props: { legislationWorkspace?: boolean } = {}) {
 const location=useLocation();const {session}=usePlatformSession();const access=useConfirmedMunicipalTiAdminAccess();const section=new URLSearchParams(location.search).get("secao");const selected=tiSettingsSection(section,session.role==="prefeitura_admin"?{admin:true}:access);
 if(!props.legislationWorkspace&&selected)return <MunicipalDelegatedSettings key={session.id+":"+session.department+":"+selected.section} section={selected}/>;
 return <InstitutionalSettingsPage {...props}/>;
}
function InstitutionalSettingsPage({ legislationWorkspace = false }: { legislationWorkspace?: boolean } = {}) {
  const navigate = useNavigate();
  const { session } = usePlatformSession();
  const tenantContext = useTenant();
  const { municipality, branding: municipalityBranding, settings: municipalitySettings, scopeId, tenantSettingsCompat } = useMunicipality();
  const { authenticatedEmail, updateEmail, updatePassword } = useAuthGateway();
  const bootstrap = useAppBootstrap();
  const { institutions, getInstitutionSettings, getUserProfile, saveUserProfile, saveInstitutionSettings, upsertInstitution } = usePlatformData();
  const getInstitutionSettingsRef = useRef(getInstitutionSettings);
  const availableInstitutions = useMemo(() => institutions, [institutions]);
  const initialTenantId = scopeId ?? session.tenantId ?? availableInstitutions[0]?.id ?? "";
  const [selectedTenantId, setSelectedTenantId] = useState(initialTenantId);
  const [status, setStatus] = useState("");
  const [accountStatus, setAccountStatus] = useState("");
  const [diagnosticStatus, setDiagnosticStatus] = useState("");
  const statusIsSuccess = status.toLowerCase().includes("sucesso");
  const tenant = availableInstitutions.find((item) => item.id === selectedTenantId) ?? null;
  const selectedMunicipality = municipality?.id === selectedTenantId ? municipality : null;
  const selectedMunicipalityBranding = selectedMunicipality ? municipalityBranding : null;
  const selectedMunicipalitySettings = selectedMunicipality ? municipalitySettings : null;
  const activeInstitution =
    buildTenantFromMunicipalityBundle(selectedMunicipality, selectedMunicipalityBranding, selectedMunicipalitySettings, tenant) ??
    selectedMunicipality ??
    tenant;
  const settings =
    (tenantSettingsCompat?.tenantId === selectedTenantId ? tenantSettingsCompat : null) ??
    buildTenantSettingsFromMunicipality(selectedMunicipality, selectedMunicipalityBranding, selectedMunicipalitySettings, getInstitutionSettings(selectedTenantId)) ??
    getInstitutionSettings(selectedTenantId);
  const { headerBranding, footerBranding } = useInstitutionBranding(selectedTenantId || scopeId || session.tenantId);
  const userProfile = getUserProfile(session.id, authenticatedEmail ?? session.email);
  const canManageTenantSettings = can(session, "manage_tenant_branding");
  const canManageLegislation = canEditUrbanLegislationManagement(session.role) &&
    Boolean(session.tenantId && selectedTenantId === session.tenantId);
  const isMasterRole =
    bootstrap.scopeType === "platform" ||
    session.role === "master_admin" ||
    session.role === "master_ops";
  const isPlatformContractAdmin = session.role === "master_admin";
  const [masterBranding, setMasterBranding] = useState(() => loadMasterBranding());
  const [platformBranding, setPlatformBranding] = useState<Awaited<ReturnType<typeof loadPlatformBranding>> | null>(null);
  const platformBrandingLoadedRef = useRef(false);
  const [masterHeaderPersistedUrl, setMasterHeaderPersistedUrl] = useState("");
  const [masterFooterPersistedUrl, setMasterFooterPersistedUrl] = useState("");
  const [masterHeaderLockedUrl, setMasterHeaderLockedUrl] = useState("");
  const [masterFooterLockedUrl, setMasterFooterLockedUrl] = useState("");
  const [tenantForm, setTenantForm] = useState({
    name: activeInstitution?.name ?? "",
    city: tenant?.city ?? "",
    state: tenant?.state ?? municipality?.state ?? "SP",
    status: tenant?.status ?? "implantacao",
    plan: tenant?.plan ?? "Plano institucional",
    subdomain: tenant?.subdomain ?? municipality?.subdomain ?? "",
    primaryColor: tenant?.theme.primary ?? "#0f3557",
    accentColor: tenant?.theme.accent ?? "#178f78",
  });
  const brandingUpdatedBy = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(session.id)
    ? session.id
    : "";
  const darken = (hex: string, amount: number) => {
    const clean = hex.replace("#", "");
    const value = clean.length === 3 ? clean.split("").map((part) => part + part).join("") : clean;
    const clamp = (n: number) => Math.max(0, Math.min(255, n));
    const r = clamp(parseInt(value.slice(0, 2), 16) - amount);
    const g = clamp(parseInt(value.slice(2, 4), 16) - amount);
    const b = clamp(parseInt(value.slice(4, 6), 16) - amount);
    return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
  };
  const masterPrimaryColor = "#0f3557";
  const masterAccentColor = "#178f78";
  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(Number(value || 0));
  const normalizeSlug = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const normalizeSubdomainInput = (value: string) => {
    const raw = value.trim().toLowerCase();
    if (!raw) return "";
    const withoutProtocol = raw.replace(/^https?:\/\//, "");
    const withoutPath = withoutProtocol.split("/")[0] ?? "";
    const firstLabel = withoutPath.split(".")[0] ?? "";
    return normalizeSlug(firstLabel);
  };
  const isLocalHost = useMemo(() => {
    const host = (tenantContext.hostname || "").trim().toLowerCase();
    if (tenantContext.isLocalhost) return true;
    if (!host) return false;
    if (host === "localhost" || host === "127.0.0.1") return true;
    if (host.startsWith("10.") || host.startsWith("192.168.")) return true;
    if (host.startsWith("172.")) {
      const parts = host.split(".");
      const second = Number(parts[1] || "0");
      return second >= 16 && second <= 31;
    }
    return host.endsWith(".local");
  }, [tenantContext.hostname, tenantContext.isLocalhost]);
  const allowRemoteInLocal =
    (import.meta.env.VITE_FORCE_REMOTE_STORE as string | undefined) === "true";
  const publicBase =
    (import.meta.env.VITE_R2_PUBLIC_BASE_URL as string | undefined)?.trim() ||
    "";
  const isUuid = (value?: string | null) =>
    Boolean(value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value));
  const withTimeout = async <T,>(promise: Promise<T>, message: string, ms = 20000): Promise<T> => {
    let timer: number | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error(message)), ms);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      if (timer) window.clearTimeout(timer);
    }
  };
  const withTimeoutLogged = async <T,>(label: string, promise: Promise<T>, ms = 20000): Promise<T> => {
    console.log("[FinalState] Iniciando etapa", { label, ms });
    try {
      return await withTimeout(promise, `Timeout: ${label}`, ms);
    } catch (error) {
      console.error("[Timeout]", { label, error });
      throw error;
    }
  };
  const clearLogoSavingTimeout = () => {
    if (logoSavingTimeoutRef.current) {
      window.clearTimeout(logoSavingTimeoutRef.current);
      logoSavingTimeoutRef.current = null;
    }
  };
  const armLogoSavingTimeout = (variant: InstitutionalLogoConfigVariant) => {
    clearLogoSavingTimeout();
    logoSavingTimeoutRef.current = window.setTimeout(() => {
      const message = "Tempo limite ao aplicar o logo. Verifique a conexão e tente novamente.";
      if (variant === "footer") {
        setFooterLogoStatus(message);
      } else {
        setHeaderLogoStatus(message);
      }
      setLogoSaving(null);
    }, 25000);
  };
  const resolveValidScopeId = (...candidates: Array<string | null | undefined>) => {
    for (const value of candidates) {
      if (!value) continue;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
        return value;
      }
    }
    return "";
  };

  const resolvedLocalMunicipalityId = useMemo(() => {
    if (!tenantContext.isLocalhost) return "";
    const envId = (import.meta.env.VITE_DEV_MUNICIPALITY_ID as string | undefined)?.trim() || "";
    return isUuid(envId) ? envId : "";
  }, [tenantContext.isLocalhost]);

  const resolveMunicipalityForBranding = async (normalizedSubdomain: string) => {
    if (isMasterRole) {
      return isUuid(selectedTenantId) && availableInstitutions.some((item) => item.id === selectedTenantId)
        ? selectedTenantId
        : "";
    }
    const directId = resolveValidScopeId(
      tenantContext.municipalityId,
      municipality?.id,
      selectedTenantId,
      session.tenantId,
      settings?.tenantId,
      activeInstitution?.id,
      tenant?.id,
    );
    if (directId) {
      console.log("[SIGAPRO] Branding: municipio pelo contexto", { directId });
      return directId;
    }

    if (tenantContext.isLocalhost) {
      const devId = (import.meta.env.VITE_DEV_MUNICIPALITY_ID as string | undefined)?.trim() || "";
      const devSlug = (import.meta.env.VITE_DEV_MUNICIPALITY_SLUG as string | undefined)?.trim() || "";
      const devName = (import.meta.env.VITE_DEV_MUNICIPALITY_NAME as string | undefined)?.trim() || "";

      if (isUuid(devId)) {
        console.log("[SIGAPRO] Branding: municipio por VITE_DEV_MUNICIPALITY_ID", { devId });
        return devId;
      }

      if (devSlug) {
        const normalizedDevSlug = normalizeSubdomainInput(devSlug);
        const bySlug = availableInstitutions.find(
          (item) => normalizeSubdomainInput(item.subdomain || "") === normalizedDevSlug,
        );
        if (bySlug?.id && isUuid(bySlug.id)) {
          console.log("[SIGAPRO] Branding: municipio por VITE_DEV_MUNICIPALITY_SLUG", {
            devSlug,
            id: bySlug.id,
          });
          return bySlug.id;
        }
      }

      if (devName) {
        const normalizedName = devName.trim().toLowerCase();
        const byName = availableInstitutions.find(
          (item) => (item.name || "").trim().toLowerCase() === normalizedName,
        );
        if (byName?.id && isUuid(byName.id)) {
          console.log("[SIGAPRO] Branding: municipio por VITE_DEV_MUNICIPALITY_NAME", {
            devName,
            id: byName.id,
          });
          return byName.id;
        }
      }
    }

    const normalizedName = tenantForm.name.trim().toLowerCase();
    const fallbackByList =
      availableInstitutions.find((item) => {
        const sub = normalizeSubdomainInput(item.subdomain || "");
        const name = (item.name || "").trim().toLowerCase();
        return (normalizedSubdomain && sub === normalizedSubdomain) || (normalizedName && name === normalizedName);
      }) ?? (availableInstitutions.length === 1 ? availableInstitutions[0] : null);

    if (fallbackByList && isUuid(fallbackByList.id)) {
      console.log("[SIGAPRO] Branding: municipio por lista local", { id: fallbackByList.id });
      return fallbackByList.id;
    }

    const preferredName = tenantForm.name || "Campo Limpo Paulista";

    if (tenantContext.isLocalhost) {
      console.log("[SIGAPRO] Branding: modo localhost", {
        hostname: tenantContext.hostname,
        subdomain: tenantContext.subdomain,
        preferredName,
      });
      try {
        const devId = await withTimeout(
          resolveDevMunicipalityId(),
          "Falha ao localizar prefeitura do ambiente local.",
          6000,
        );
        if (devId) {
          console.log("[SIGAPRO] Branding: municipio por .env (dev)", { devId });
          return devId;
        }
      } catch (error) {
        console.warn("[SIGAPRO] Branding: fallback .env falhou", error);
      }

      try {
        const fallbackId = await withTimeout(
          resolveDefaultMunicipalityId(preferredName),
          "Falha ao localizar prefeitura padrão.",
          6000,
        );
        if (fallbackId) {
          console.log("[SIGAPRO] Branding: municipio por fallback padrão", { fallbackId });
          return fallbackId;
        }
      } catch (error) {
        console.warn("[SIGAPRO] Branding: fallback padrão falhou", error);
      }
    }

    if (normalizedSubdomain && hasBackendEnv) {
      try {
        const idBySubdomain = await withTimeout(
          resolveMunicipalityIdBySubdomain(normalizedSubdomain),
          "Falha ao localizar prefeitura pelo subdomínio.",
          6000,
        );
        if (idBySubdomain) {
          console.log("[SIGAPRO] Branding: municipio por subdominio", { normalizedSubdomain, idBySubdomain });
          return idBySubdomain;
        }
      } catch (error) {
        console.warn("[SIGAPRO] Branding: subdominio falhou", error);
      }
    }

    if (hasBackendEnv) {
      try {
        const resolved = await withTimeout(
          resolveCurrentMunicipalityId({
            hostname: tenantContext.hostname,
            subdomain: tenantContext.subdomain ?? normalizedSubdomain,
            isLocalhost: tenantContext.isLocalhost,
            preferredName,
          }),
          "Falha ao resolver prefeitura atual.",
          6000,
        );
        if (resolved.id) {
          console.log("[SIGAPRO] Branding: municipio por resolver atual", resolved);
          return resolved.id;
        }
      } catch (error) {
        console.warn("[SIGAPRO] Branding: resolver atual falhou", error);
      }
    }

    return "";
  };

  const handleTestMunicipality = async () => {
    setDiagnosticStatus("Diagnóstico: resolvendo prefeitura...");
    try {
      const resolveStartedAt = Date.now();
      const resolved = await resolveCurrentMunicipality({
        hostname: tenantContext.hostname,
        subdomain: tenantContext.subdomain,
        isLocalhost: tenantContext.isLocalhost,
      });
      console.log("[SIGAPRO][Diagnostico] resolveCurrentMunicipality tempo (ms)", {
        elapsed: Date.now() - resolveStartedAt,
      });

      console.log("[SIGAPRO][Diagnostico] Prefeitura resolvida", resolved);

      if (!resolved?.id) {
        setDiagnosticStatus("Diagnóstico: prefeitura não encontrada.");
        return;
      }

      if (!hasBackendEnv || !backendClient) {
        setDiagnosticStatus("Diagnóstico: banco oficial indisponível.");
        return;
      }

      setDiagnosticStatus(`Diagnóstico: prefeitura ${resolved.id}. Testando banco...`);

      const brandingStartedAt = Date.now();
      const branding = await getMunicipalityBrandingSafe(resolved.id);
      console.log("[SIGAPRO][Diagnostico] getMunicipalityBrandingSafe tempo (ms)", {
        elapsed: Date.now() - brandingStartedAt,
      });
      console.log("[SIGAPRO][Diagnostico] Branding retornado", branding);

      if (!branding) {
        setDiagnosticStatus("Diagnóstico: branding não retornou (ver logs).");
        return;
      }

      setDiagnosticStatus(`Diagnóstico: branding OK (id ${branding.id}).`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro desconhecido.";
      console.error("[SIGAPRO][Diagnostico] Falha", error);
      setDiagnosticStatus(`Diagnóstico: falha -> ${message}`);
    }
  };

  const activeTenantDesktopThemePreset =
    desktopThemePresets.find((preset) => preset.primary === tenantForm.primaryColor && preset.accent === tenantForm.accentColor) ??
    desktopThemePresets[0];
  const activeTenantMobileThemePreset =
    mobileThemePresets.find((preset) => preset.primary === tenantForm.primaryColor && preset.accent === tenantForm.accentColor) ??
    mobileThemePresets[0];

  useEffect(() => {
    if (availableInstitutions.length === 0) {
      if (selectedTenantId && !isUuid(selectedTenantId)) {
        setSelectedTenantId("");
      }
      return;
    }

    // Evita sobrescrever o municipality_id resolvido (UUID) com tenantIds locais.
    if (isUuid(selectedTenantId)) {
      return;
    }

    const stillExists = availableInstitutions.some((item) => item.id === selectedTenantId);
    if (stillExists) return;

    const nextPreferred =
      availableInstitutions.find((item) => item.id === scopeId)?.id ??
      availableInstitutions.find((item) => item.id === session.tenantId)?.id ??
      availableInstitutions.find((item) => item.status === "ativo")?.id ??
      availableInstitutions.find((item) => item.status === "implantacao")?.id ??
      availableInstitutions[0]?.id ??
      "";

    if (nextPreferred !== selectedTenantId) {
      setSelectedTenantId(nextPreferred);
    }
  }, [availableInstitutions, scopeId, selectedTenantId, session.tenantId]);

  useEffect(() => {
    if (isLocalHost && !allowRemoteInLocal) {
      if (resolvedLocalMunicipalityId && resolvedLocalMunicipalityId !== selectedTenantId) {
        setSelectedTenantId(resolvedLocalMunicipalityId);
      }
    }
  }, [allowRemoteInLocal, isLocalHost, resolvedLocalMunicipalityId, selectedTenantId]);

  const [settingsForm, setSettingsForm] = useState({
    cnpj: settings?.cnpj ?? "",
    cep: settings?.cep ?? "",
    endereco: settings?.endereco ?? "",
    telefone: settings?.telefone ?? "",
    email: settings?.email ?? "",
    site: settings?.site ?? "",
    secretariaResponsavel: settings?.secretariaResponsavel ?? "",
    secretariaTelefone: settings?.secretariaTelefone ?? "",
    secretariaEmail: settings?.secretariaEmail ?? "",
    diretoriaResponsavel: settings?.diretoriaResponsavel ?? "",
    diretoriaTelefone: settings?.diretoriaTelefone ?? "",
    diretoriaEmail: settings?.diretoriaEmail ?? "",
    protocoloSecretaria: settings?.departmentOwnership?.protocolo?.secretaria ?? "Secretaria de Administração",
    protocoloDiretoria: settings?.departmentOwnership?.protocolo?.diretoria ?? "Diretoria de Protocolo",
    analiseSecretaria: settings?.departmentOwnership?.analise?.secretaria ?? settings?.secretariaResponsavel ?? "Secretaria de Urbanismo",
    analiseDiretoria: settings?.departmentOwnership?.analise?.diretoria ?? settings?.diretoriaResponsavel ?? "Diretoria de Urbanismo",
    financeiroSecretaria: settings?.departmentOwnership?.financeiro?.secretaria ?? "Secretaria de Finanças",
    financeiroDiretoria: settings?.departmentOwnership?.financeiro?.diretoria ?? "Diretoria Financeira",
    acessoExternoSecretaria: settings?.departmentOwnership?.acesso_externo?.secretaria ?? settings?.secretariaResponsavel ?? "Secretaria de Urbanismo",
    acessoExternoDiretoria: settings?.departmentOwnership?.acesso_externo?.diretoria ?? settings?.diretoriaResponsavel ?? "Diretoria de Atendimento e Aprovação",
    footerContactSource: settings?.footerContactSource ?? "diretoria",
    horarioAtendimento: settings?.horarioAtendimento ?? "",
    resumoPlanoDiretor: settings?.resumoPlanoDiretor ?? "",
    resumoUsoSolo: settings?.resumoUsoSolo ?? "",
    leisComplementares: settings?.leisComplementares ?? "",
    linkPortalCliente: settings?.linkPortalCliente ?? "",
    protocoloPrefixo: settings?.protocoloPrefixo ?? "",
    guiaPrefixo: settings?.guiaPrefixo ?? "",
    chavePix: settings?.chavePix ?? "",
    beneficiarioArrecadacao: settings?.beneficiarioArrecadacao ?? "",
    pixEnabled: settings?.pixEnabled ?? true,
    pixKeyType: settings?.pixKeyType ?? "cnpj",
    pixMerchantCity: settings?.pixMerchantCity ?? tenantForm.city ?? "",
    bankCode: settings?.bankCode ?? "",
    bankName: settings?.bankName ?? "",
    bankAgency: settings?.bankAgency ?? "",
    bankAgencyDigit: settings?.bankAgencyDigit ?? "",
    bankAccount: settings?.bankAccount ?? "",
    bankAccountDigit: settings?.bankAccountDigit ?? "",
    bankBeneficiaryDocument: settings?.bankBeneficiaryDocument ?? settings?.cnpj ?? "",
    bankCollectionMode: settings?.bankCollectionMode ?? "manual",
    bankAgreementCode: settings?.bankAgreementCode ?? "",
    bankWallet: settings?.bankWallet ?? "",
    bankInstructions: settings?.bankInstructions ?? "",
    paymentProvider: settings?.paymentProvider ?? "mercado_pago",
    paymentProviderEnvironment: settings?.paymentProviderEnvironment ?? "test",
    paymentAuthenticationMode: settings?.paymentAuthenticationMode ?? "automatic",
    taxaProtocolo: settings?.taxaProtocolo ?? 35.24,
    taxaIssPorMetroQuadrado: settings?.taxaIssPorMetroQuadrado ?? 0,
    taxaAprovacaoFinal: settings?.taxaAprovacaoFinal ?? 0,
    registroProfissionalObrigatorio: settings?.registroProfissionalObrigatorio ?? true,
    logoScale: settings?.logoScale ?? 1,
    logoOffsetX: settings?.logoOffsetX ?? 0,
    logoOffsetY: settings?.logoOffsetY ?? 0,
  });
  const publicPortalLink =
    buildMunicipalityPortalUrl({
      subdomain: tenantForm.subdomain || tenant?.subdomain || municipality?.subdomain || "",
      customDomain: municipality?.customDomain || settingsForm.site || "",
    }) ||
    settingsForm.linkPortalCliente ||
    "";
  const [accountForm, setAccountForm] = useState({
    currentEmail: authenticatedEmail ?? session.email,
    nextEmail: authenticatedEmail ?? session.email,
    nextPassword: "",
    confirmPassword: "",
  });
  const [preferences, setPreferences] = useState(() => {
    if (typeof window === "undefined") {
      return {
        receiveProtocolAlerts: true,
        receiveRequirementAlerts: true,
        receivePaymentAlerts: true,
        receiveProgressAlerts: true,
        receiveEmailAlerts: false,
        dashboardStart: "protocolos",
        layoutDensity: "confortavel",
      };
    }

    try {
      const raw = window.localStorage.getItem(`sigapro-user-preferences:${session.id}`);
      return raw
        ? JSON.parse(raw)
        : {
            receiveProtocolAlerts: true,
            receiveRequirementAlerts: true,
            receivePaymentAlerts: true,
            receiveProgressAlerts: true,
            receiveEmailAlerts: false,
            dashboardStart: "protocolos",
            layoutDensity: "confortavel",
          };
    } catch {
      return {
        receiveProtocolAlerts: true,
        receiveRequirementAlerts: true,
        receivePaymentAlerts: true,
        receiveProgressAlerts: true,
        receiveEmailAlerts: false,
        dashboardStart: "protocolos",
        layoutDensity: "confortavel",
      };
    }
  });
  const [activeSettingsView, setActiveSettingsView] = useState<
    | "overview"
    | "branding"
    | "institutional"
    | "communication"
    | "protocol"
    | "collection"
    | "team"
    | "account"
    | "advanced"
    | "storage"
    | "certificates"
    | "platform"
  >(() => {
    if (typeof window === "undefined") return "branding";
    const requested = new URLSearchParams(window.location.search).get("secao");
    const allowed = new Set([
      "overview",
      "branding",
      "institutional",
      "communication",
      "protocol",
      "collection",
      "team",
      "account",
      "advanced",
      "storage",
      "certificates",
      "platform",
    ]);
    return allowed.has(String(requested || ""))
      ? (requested as
          | "overview"
          | "branding"
          | "institutional"
          | "communication"
          | "protocol"
          | "collection"
          | "team"
          | "account"
          | "advanced"
          | "storage"
          | "certificates"
          | "platform")
      : "branding";
  });
  // A arrecadação tem uma única tela administrativa. URLs antigas de
  // Configurações > Arrecadação redirecionam para o novo ponto de entrada.
  // Não salvar dados financeiros pelo formulário institucional legado.
  useEffect(() => {
    if (activeSettingsView === "collection") {
      navigate("/prefeitura/arrecadacao", { replace: true });
    }
  }, [activeSettingsView, navigate]);

  const isPlatformSettingsView = String(activeSettingsView) === "platform";
  const [mercadoPagoHealth, setMercadoPagoHealth] = useState<MercadoPagoHealth | null>(null);
  const [mercadoPagoChecking, setMercadoPagoChecking] = useState(false);

  const checkMercadoPagoConnection = async () => {
    setMercadoPagoChecking(true);
    try {
      let authorization = "";
      try {
        const sessionResult = await backendClient?.auth?.getSession?.();
        const authSession = sessionResult?.data?.session ?? null;
        authorization =
          authSession?.access_token ||
          authSession?.accessToken ||
          authSession?.token ||
          "";
      } catch {
        authorization = "";
      }

      const paymentMunicipalityId =
        selectedTenantId || scopeId || session.tenantId || "";
      const healthUrl = paymentMunicipalityId
        ? `/api/mercadopago/health?municipalityId=${encodeURIComponent(paymentMunicipalityId)}`
        : "/api/mercadopago/health";

      const response = await fetch(healthUrl, {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(authorization ? { Authorization: `Bearer ${authorization}` } : {}),
        },
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as MercadoPagoHealth | null;
      if (!payload) {
        throw new Error(`Resposta inválida do endpoint Mercado Pago (HTTP ${response.status}).`);
      }
      setMercadoPagoHealth(payload);
    } catch (error) {
      setMercadoPagoHealth({
        ok: false,
        configured: false,
        environment: "test",
        boletoAvailable: false,
        pixAvailable: false,
        error: error instanceof Error ? error.message : "Falha ao consultar o Mercado Pago.",
      });
    } finally {
      setMercadoPagoChecking(false);
    }
  };

  useEffect(() => {
    setMercadoPagoHealth(null);
  }, [selectedTenantId, scopeId, session.tenantId]);

  useEffect(() => {
    if (activeSettingsView !== "collection") return;
    if (mercadoPagoHealth || mercadoPagoChecking) return;
    void checkMercadoPagoConnection();
  }, [
    activeSettingsView,
    mercadoPagoHealth,
    mercadoPagoChecking,
    selectedTenantId,
    scopeId,
    session.tenantId,
  ]);

  const [logoFiles, setLogoFiles] = useState<UploadedFileItem[]>(imageFiles(settings?.logoUrl ?? "", "logo"));
  const [draftLogoFiles, setDraftLogoFiles] = useState<UploadedFileItem[]>(imageFiles(settings?.logoUrl ?? "", "logo"));
  const [draftHeaderLogoFiles, setDraftHeaderLogoFiles] = useState<UploadedFileItem[]>(imageFiles(settings?.headerLogoUrl || settings?.logoUrl || "", "header-logo"));
  const [draftFooterLogoFiles, setDraftFooterLogoFiles] = useState<UploadedFileItem[]>(imageFiles(settings?.footerLogoUrl || settings?.logoUrl || "", "footer-logo"));
  const [logoRemovalRequested, setLogoRemovalRequested] = useState<InstitutionalLogoConfigVariant | null>(null);

  // A tela de configuração deve usar a mesma fonte visual do cabeçalho real.
  // Se o banco contém uma URL assinada expirada, useInstitutionBranding renova
  // a URL a partir do object key e este efeito atualiza o preview sem apagar
  // um arquivo novo que o usuário acabou de selecionar.
  useEffect(() => {
    if (isMasterRole) return;

    const headerUrl = String(headerBranding.logoUrl || "").trim();
    const footerUrl = String(footerBranding.logoUrl || "").trim();

    if (isRenderablePreviewUrl(headerUrl)) {
      setDraftHeaderLogoFiles((current) => {
        if (current[0]?.file) return current;
        const next = imageFiles(headerUrl, "header-logo");
        return sameFileList(current, next) ? current : next;
      });
    }

    if (isRenderablePreviewUrl(footerUrl)) {
      setDraftFooterLogoFiles((current) => {
        if (current[0]?.file) return current;
        const next = imageFiles(footerUrl, "footer-logo");
        return sameFileList(current, next) ? current : next;
      });
    }
  }, [
    footerBranding.logoUrl,
    headerBranding.logoUrl,
    isMasterRole,
    selectedTenantId,
  ]);
  useEffect(() => {
    const client = backendClient;
    if (!isMasterRole || !isUuid(selectedTenantId) || !client) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await client
          .from("municipality_branding")
          .select("*")
          .eq("municipality_id", selectedTenantId)
          .maybeSingle();
        if (!active || error) return;
        const remote = data ? mapMunicipalityBranding(data as Record<string, unknown>) : null;
        const resolveUrl = async (url: string, objectKey: string) => {
          const normalizedKey =
            objectKey?.trim() ||
            getObjectKeyFromPublicUrl(url || "") ||
            "";

          if (normalizedKey) {
            try {
              const publicUrl = getPublicUrl(normalizedKey);
              if (publicUrl) return publicUrl;
              const signedUrl = await getSignedUrlForObject({
                bucket: "institutional-branding",
                objectKey: normalizedKey,
              });
              if (signedUrl) return signedUrl;
            } catch {
              // Se a assinatura falhar, ainda tentamos um URL persistente não temporário.
            }
          }

          if (
            url &&
            !url.startsWith("blob:") &&
            !url.startsWith("data:") &&
            !/[?&]X-Amz-(?:Algorithm|Signature|Expires)=/i.test(url)
          ) {
            return url;
          }

          return "";
        };
        const [headerUrl, footerUrl] = await Promise.all([
          resolveUrl(remote?.headerLogoUrl || "", remote?.headerLogoObjectKey || ""),
          resolveUrl(remote?.footerLogoUrl || "", remote?.footerLogoObjectKey || ""),
        ]);
        if (!active) return;
        setDraftHeaderLogoFiles((current) => current[0]?.file ? current : imageFiles(headerUrl, "header-logo"));
        setDraftFooterLogoFiles((current) => current[0]?.file ? current : imageFiles(footerUrl, "footer-logo"));
      } catch {
        if (active) setHeaderLogoStatus("Não foi possível carregar o branding da prefeitura selecionada.");
      }
    })();
    return () => { active = false; };
  }, [isMasterRole, selectedTenantId]);
  useEffect(() => {
    if (!draftLogoFiles.length) return;
    const file = draftLogoFiles[0];
    console.log("[LogoSelect] Arquivo selecionado", {
      name: file.fileName,
      sizeLabel: file.sizeLabel,
      mimeType: file.mimeType,
      previewUrl: file.previewUrl,
    });
  }, [draftLogoFiles]);
  const [draftHeaderLogoConfig, setDraftHeaderLogoConfig] = useState(() => fitMunicipalLogoFrame({
    scale: settings?.headerLogoScale ?? settings?.logoScale ?? MUNICIPAL_LOGO_FULL_FIT_ZOOM,
    offsetX: settings?.headerLogoOffsetX ?? settings?.logoOffsetX ?? 0,
    offsetY: settings?.headerLogoOffsetY ?? settings?.logoOffsetY ?? 0,
  }));
  const [draftFooterLogoConfig, setDraftFooterLogoConfig] = useState(() => fitMunicipalLogoFrame({
    scale: settings?.footerLogoScale ?? settings?.logoScale ?? MUNICIPAL_LOGO_FULL_FIT_ZOOM,
    offsetX: settings?.footerLogoOffsetX ?? settings?.logoOffsetX ?? 0,
    offsetY: settings?.footerLogoOffsetY ?? settings?.logoOffsetY ?? 0,
  }, "footer"));
  const [headerLogoStatus, setHeaderLogoStatus] = useState("");
  const [footerLogoStatus, setFooterLogoStatus] = useState("");
  const [logoSaving, setLogoSaving] = useState<InstitutionalLogoConfigVariant | null>(null);
  const logoSavingTimeoutRef = useRef<number | null>(null);
  const [draftMasterHeaderLogoFiles, setDraftMasterHeaderLogoFiles] = useState<UploadedFileItem[]>(
    imageFiles(
      isRenderablePreviewUrl(masterBranding.headerLogoUrl || masterBranding.logoUrl)
        ? masterBranding.headerLogoUrl || masterBranding.logoUrl
        : "",
      "master-header-logo",
    ),
  );
  const [draftMasterFooterLogoFiles, setDraftMasterFooterLogoFiles] = useState<UploadedFileItem[]>(
    imageFiles(
      isRenderablePreviewUrl(masterBranding.footerLogoUrl || masterBranding.logoUrl)
        ? masterBranding.footerLogoUrl || masterBranding.logoUrl
        : "",
      "master-footer-logo",
    ),
  );
  const [masterFooterText, setMasterFooterText] = useState(masterBranding.footerText ?? "");
  const [draftMasterHeaderConfig, setDraftMasterHeaderConfig] = useState({
    scale: masterBranding.headerLogoScale ?? masterBranding.logoScale ?? 1,
    offsetX: masterBranding.headerLogoOffsetX ?? masterBranding.logoOffsetX ?? 0,
    offsetY: masterBranding.headerLogoOffsetY ?? masterBranding.logoOffsetY ?? 0,
  });
  const [draftMasterFooterConfig, setDraftMasterFooterConfig] = useState({
    scale: masterBranding.footerLogoScale ?? masterBranding.logoScale ?? 1,
    offsetX: masterBranding.footerLogoOffsetX ?? masterBranding.logoOffsetX ?? 0,
    offsetY: masterBranding.footerLogoOffsetY ?? masterBranding.logoOffsetY ?? 0,
  });
  const [masterHeaderStatus, setMasterHeaderStatus] = useState("");
  const [masterFooterStatus, setMasterFooterStatus] = useState("");
  const [masterLogoSaving, setMasterLogoSaving] = useState<InstitutionalLogoConfigVariant | null>(null);
  const masterHeaderStatusIsSuccess = masterHeaderStatus.toLowerCase().includes("sucesso");
  const masterFooterStatusIsSuccess = masterFooterStatus.toLowerCase().includes("sucesso");
  const [brasaoFiles, setBrasaoFiles] = useState<UploadedFileItem[]>(imageFiles(settings?.brasaoUrl ?? "", "brasao"));
  const [bandeiraFiles, setBandeiraFiles] = useState<UploadedFileItem[]>(imageFiles(settings?.bandeiraUrl ?? "", "bandeira"));
  const [heroFiles, setHeroFiles] = useState<UploadedFileItem[]>(imageFiles(settings?.imagemHeroUrl ?? "", "imagem institucional"));
  const stagedLegalUploadsRef = useRef(new Map<File, UploadedFileItem>());
  const [planoDiretorFiles, setPlanoDiretorFiles] = useState<UploadedFileItem[]>(() =>
    storedInstitutionalDocument(
      settings?.planoDiretorArquivoUrl,
      settings?.planoDiretorArquivoNome,
      "plano-diretor.pdf",
      "plano-diretor",
      settings?.tenantId,
    ),
  );
  const [usoSoloFiles, setUsoSoloFiles] = useState<UploadedFileItem[]>(() =>
    storedInstitutionalDocument(
      settings?.usoSoloArquivoUrl,
      settings?.usoSoloArquivoNome,
      "uso-e-ocupacao-do-solo.pdf",
      "uso-solo",
      settings?.tenantId,
    ),
  );
  const [zoneamentoFiles, setZoneamentoFiles] = useState<UploadedFileItem[]>(() =>
    storedInstitutionalDocument(
      settings?.zoneamentoArquivoUrl,
      settings?.zoneamentoArquivoNome,
      "zoneamento.pdf",
      "zoneamento",
      settings?.tenantId,
    ),
  );
  const [leisFiles, setLeisFiles] = useState<UploadedFileItem[]>(() =>
    storedInstitutionalDocument(
      settings?.leisArquivoUrl,
      settings?.leisArquivoNome,
      "leis-complementares.pdf",
      "leis-complementares",
      settings?.tenantId,
    ),
  );
  const [institutionalAssetsSaving, setInstitutionalAssetsSaving] = useState(false);
  const [institutionalAssetsStatus, setInstitutionalAssetsStatus] = useState("");


  // bundle remoto agora vem do AppBootstrap/MunicipalityProvider

  useEffect(() => {
    getInstitutionSettingsRef.current = getInstitutionSettings;
  }, [getInstitutionSettings]);

  useEffect(() => {
    const nextTenant = availableInstitutions.find((item) => item.id === selectedTenantId) ?? null;
    const nextMappedInstitution = buildTenantFromMunicipalityBundle(
      selectedMunicipality,
      selectedMunicipalityBranding,
      selectedMunicipalitySettings,
      nextTenant,
    );
    const nextSettings =
      buildTenantSettingsFromMunicipality(
        selectedMunicipality,
        selectedMunicipalityBranding,
        selectedMunicipalitySettings,
        getInstitutionSettingsRef.current(selectedTenantId),
      ) ?? getInstitutionSettingsRef.current(selectedTenantId);

    const nextTenantForm = {
      name: nextMappedInstitution?.name ?? "",
      city: nextMappedInstitution?.city ?? "",
      state: nextMappedInstitution?.state ?? "SP",
      status: nextMappedInstitution?.status ?? "implantacao",
      plan: nextMappedInstitution?.plan ?? "Plano institucional",
      subdomain: nextMappedInstitution?.subdomain ?? "",
      primaryColor: nextMappedInstitution?.theme.primary ?? "#0f3557",
      accentColor: nextMappedInstitution?.theme.accent ?? "#178f78",
    };
    setTenantForm((current) => (shallowEqualObject(current, nextTenantForm) ? current : nextTenantForm));

    const nextSettingsForm = {
      cnpj: nextSettings?.cnpj ?? "",
      cep: nextSettings?.cep ?? "",
      endereco: nextSettings?.endereco ?? "",
      telefone: nextSettings?.telefone ?? "",
      email: nextSettings?.email ?? "",
      site: nextSettings?.site ?? "",
      secretariaResponsavel: nextSettings?.secretariaResponsavel ?? "",
      secretariaTelefone: nextSettings?.secretariaTelefone ?? "",
      secretariaEmail: nextSettings?.secretariaEmail ?? "",
      diretoriaResponsavel: nextSettings?.diretoriaResponsavel ?? "",
      diretoriaTelefone: nextSettings?.diretoriaTelefone ?? "",
      diretoriaEmail: nextSettings?.diretoriaEmail ?? "",
      protocoloSecretaria: nextSettings?.departmentOwnership?.protocolo?.secretaria ?? "Secretaria de Administração",
      protocoloDiretoria: nextSettings?.departmentOwnership?.protocolo?.diretoria ?? "Diretoria de Protocolo",
      analiseSecretaria: nextSettings?.departmentOwnership?.analise?.secretaria ?? nextSettings?.secretariaResponsavel ?? "Secretaria de Urbanismo",
      analiseDiretoria: nextSettings?.departmentOwnership?.analise?.diretoria ?? nextSettings?.diretoriaResponsavel ?? "Diretoria de Urbanismo",
      financeiroSecretaria: nextSettings?.departmentOwnership?.financeiro?.secretaria ?? "Secretaria de Finanças",
      financeiroDiretoria: nextSettings?.departmentOwnership?.financeiro?.diretoria ?? "Diretoria Financeira",
      acessoExternoSecretaria: nextSettings?.departmentOwnership?.acesso_externo?.secretaria ?? nextSettings?.secretariaResponsavel ?? "Secretaria de Urbanismo",
      acessoExternoDiretoria: nextSettings?.departmentOwnership?.acesso_externo?.diretoria ?? nextSettings?.diretoriaResponsavel ?? "Diretoria de Atendimento e Aprovação",
      footerContactSource: nextSettings?.footerContactSource ?? "diretoria",
      horarioAtendimento: nextSettings?.horarioAtendimento ?? "",
      resumoPlanoDiretor: nextSettings?.resumoPlanoDiretor ?? "",
      resumoUsoSolo: nextSettings?.resumoUsoSolo ?? "",
      leisComplementares: nextSettings?.leisComplementares ?? "",
      linkPortalCliente: nextSettings?.linkPortalCliente ?? "",
      protocoloPrefixo: nextSettings?.protocoloPrefixo ?? "",
      guiaPrefixo: nextSettings?.guiaPrefixo ?? "",
      chavePix: nextSettings?.chavePix ?? "",
      beneficiarioArrecadacao: nextSettings?.beneficiarioArrecadacao ?? "",
      pixEnabled: nextSettings?.pixEnabled ?? true,
      pixKeyType: nextSettings?.pixKeyType ?? "cnpj",
      pixMerchantCity: nextSettings?.pixMerchantCity ?? nextTenant?.city ?? "",
      bankCode: nextSettings?.bankCode ?? "",
      bankName: nextSettings?.bankName ?? "",
      bankAgency: nextSettings?.bankAgency ?? "",
      bankAgencyDigit: nextSettings?.bankAgencyDigit ?? "",
      bankAccount: nextSettings?.bankAccount ?? "",
      bankAccountDigit: nextSettings?.bankAccountDigit ?? "",
      bankBeneficiaryDocument: nextSettings?.bankBeneficiaryDocument ?? nextSettings?.cnpj ?? "",
      bankCollectionMode: nextSettings?.bankCollectionMode ?? "manual",
      bankAgreementCode: nextSettings?.bankAgreementCode ?? "",
      bankWallet: nextSettings?.bankWallet ?? "",
      bankInstructions: nextSettings?.bankInstructions ?? "",
      paymentProvider: nextSettings?.paymentProvider ?? "mercado_pago",
      paymentProviderEnvironment: nextSettings?.paymentProviderEnvironment ?? "test",
      paymentAuthenticationMode: nextSettings?.paymentAuthenticationMode ?? "automatic",
      taxaProtocolo: nextSettings?.taxaProtocolo ?? 35.24,
      taxaIssPorMetroQuadrado: nextSettings?.taxaIssPorMetroQuadrado ?? 0,
      taxaAprovacaoFinal: nextSettings?.taxaAprovacaoFinal ?? 0,
      registroProfissionalObrigatorio: nextSettings?.registroProfissionalObrigatorio ?? true,
      logoScale: nextSettings?.logoScale ?? 1,
      logoOffsetX: nextSettings?.logoOffsetX ?? 0,
      logoOffsetY: nextSettings?.logoOffsetY ?? 0,
    };
    setSettingsForm((current) => (shallowEqualObject(current, nextSettingsForm) ? current : nextSettingsForm));

    const nextLogoFiles = imageFiles(nextSettings?.logoUrl ?? "", "logo");
    setLogoFiles((current) => (sameFileList(current, nextLogoFiles) ? current : nextLogoFiles));
    setDraftLogoFiles((current) => (sameFileList(current, nextLogoFiles) ? current : nextLogoFiles));
    const nextHeaderFiles = imageFiles(
      firstRenderablePreviewUrl(
        headerBranding.logoUrl,
        nextSettings?.headerLogoUrl,
        nextSettings?.logoUrl,
        nextSettings?.brasaoUrl,
      ),
      "header-logo",
    );
    const nextFooterFiles = imageFiles(
      firstRenderablePreviewUrl(
        footerBranding.logoUrl,
        nextSettings?.footerLogoUrl,
        nextSettings?.logoUrl,
        nextSettings?.brasaoUrl,
      ),
      "footer-logo",
    );
    setDraftHeaderLogoFiles((current) => {
      if (current[0]?.file) return current;
      if (!nextHeaderFiles.length && current.length) return current;
      return sameFileList(current, nextHeaderFiles) ? current : nextHeaderFiles;
    });
    setDraftFooterLogoFiles((current) => {
      if (current[0]?.file) return current;
      if (!nextFooterFiles.length && current.length) return current;
      return sameFileList(current, nextFooterFiles) ? current : nextFooterFiles;
    });

    const nextHeaderConfig = fitMunicipalLogoFrame({
      scale: nextSettings?.headerLogoScale ?? nextSettings?.logoScale ?? MUNICIPAL_LOGO_FULL_FIT_ZOOM,
      offsetX: nextSettings?.headerLogoOffsetX ?? nextSettings?.logoOffsetX ?? 0,
      offsetY: nextSettings?.headerLogoOffsetY ?? nextSettings?.logoOffsetY ?? 0,
    });
    setDraftHeaderLogoConfig((current) =>
      current.scale === nextHeaderConfig.scale &&
      current.offsetX === nextHeaderConfig.offsetX &&
      current.offsetY === nextHeaderConfig.offsetY
        ? current : nextHeaderConfig,
    );

    const nextFooterConfig = fitMunicipalLogoFrame({
      scale: nextSettings?.footerLogoScale ?? nextSettings?.logoScale ?? MUNICIPAL_LOGO_FULL_FIT_ZOOM,
      offsetX: nextSettings?.footerLogoOffsetX ?? nextSettings?.logoOffsetX ?? 0,
      offsetY: nextSettings?.footerLogoOffsetY ?? nextSettings?.logoOffsetY ?? 0,
    }, "footer");
    setDraftFooterLogoConfig((current) =>
      current.scale === nextFooterConfig.scale &&
      current.offsetX === nextFooterConfig.offsetX &&
      current.offsetY === nextFooterConfig.offsetY
        ? current : nextFooterConfig,
    );

    const nextBrasaoFiles = imageFiles(nextSettings?.brasaoUrl ?? "", "brasao");
    const nextBandeiraFiles = imageFiles(nextSettings?.bandeiraUrl ?? "", "bandeira");
    const nextHeroFiles = imageFiles(nextSettings?.imagemHeroUrl ?? "", "imagem institucional");
    setBrasaoFiles((current) => (sameFileList(current, nextBrasaoFiles) ? current : nextBrasaoFiles));
    setBandeiraFiles((current) => (sameFileList(current, nextBandeiraFiles) ? current : nextBandeiraFiles));
    setHeroFiles((current) => (sameFileList(current, nextHeroFiles) ? current : nextHeroFiles));

    const nextPlanoDiretorFiles = storedInstitutionalDocument(
      nextSettings?.planoDiretorArquivoUrl,
      nextSettings?.planoDiretorArquivoNome,
      "plano-diretor.pdf",
      "plano-diretor",
      selectedTenantId,
    );
    const nextUsoSoloFiles = storedInstitutionalDocument(
      nextSettings?.usoSoloArquivoUrl,
      nextSettings?.usoSoloArquivoNome,
      "uso-e-ocupacao-do-solo.pdf",
      "uso-solo",
      selectedTenantId,
    );
    const nextZoneamentoFiles = storedInstitutionalDocument(
      nextSettings?.zoneamentoArquivoUrl,
      nextSettings?.zoneamentoArquivoNome,
      "zoneamento.pdf",
      "zoneamento",
      selectedTenantId,
    );
    const nextLeisFiles = storedInstitutionalDocument(
      nextSettings?.leisArquivoUrl,
      nextSettings?.leisArquivoNome,
      "leis-complementares.pdf",
      "leis-complementares",
      selectedTenantId,
    );
    setPlanoDiretorFiles((current) =>
      sameFileList(current, nextPlanoDiretorFiles) ? current : nextPlanoDiretorFiles,
    );
    setUsoSoloFiles((current) => (sameFileList(current, nextUsoSoloFiles) ? current : nextUsoSoloFiles));
    setZoneamentoFiles((current) =>
      sameFileList(current, nextZoneamentoFiles) ? current : nextZoneamentoFiles,
    );
    setLeisFiles((current) => (sameFileList(current, nextLeisFiles) ? current : nextLeisFiles));
  }, [
    availableInstitutions,
    selectedTenantId,
    headerBranding.logoUrl,
    footerBranding.logoUrl,
    // Image URLs often remain unchanged when only zoom/position is saved.
    // The editor must rehydrate the same confirmed framing shown on real pages.
    tenantSettingsCompat?.headerLogoScale,
    tenantSettingsCompat?.headerLogoOffsetX,
    tenantSettingsCompat?.headerLogoOffsetY,
    tenantSettingsCompat?.footerLogoScale,
    tenantSettingsCompat?.footerLogoOffsetX,
    tenantSettingsCompat?.footerLogoOffsetY,
    selectedMunicipalitySettings?.updatedAt,
  ]);

  useEffect(() => {
    let cancelled = false;
    const bucket = "process-documents";

    const hydratePrivateDocument = async (
      files: UploadedFileItem[],
      setFiles: Dispatch<SetStateAction<UploadedFileItem[]>>,
    ) => {
      const item = files[0];
      const persistentRef = item?.persistentRef?.trim() || "";
      if (
        !item ||
        item.previewUrl ||
        !persistentRef.startsWith("r2:")
      ) {
        return;
      }

      const objectKey = persistentRef.slice(3).trim();
      if (!objectKey) return;

      try {
        const signedUrl = await getSignedUrlForObjectStrict({
          bucket,
          objectKey,
          expiresIn: 21600,
        });
        if (cancelled || !signedUrl) return;

        setFiles((current) => {
          const currentItem = current[0];
          if (
            !currentItem ||
            currentItem.persistentRef !== persistentRef ||
            currentItem.previewUrl
          ) {
            return current;
          }
          return [{ ...currentItem, previewUrl: signedUrl }];
        });
      } catch {
        // O arquivo continua salvo. A URL assinada será tentada novamente ao reabrir a tela.
      }
    };

    void hydratePrivateDocument(planoDiretorFiles, setPlanoDiretorFiles);
    void hydratePrivateDocument(usoSoloFiles, setUsoSoloFiles);
    void hydratePrivateDocument(zoneamentoFiles, setZoneamentoFiles);
    void hydratePrivateDocument(leisFiles, setLeisFiles);

    return () => {
      cancelled = true;
    };
  }, [
    selectedTenantId,
    planoDiretorFiles[0]?.persistentRef,
    usoSoloFiles[0]?.persistentRef,
    zoneamentoFiles[0]?.persistentRef,
    leisFiles[0]?.persistentRef,
  ]);

  const setTenantField = (field: keyof typeof tenantForm, value: string) => {
    setTenantForm((current) => ({ ...current, [field]: value }));
  };

  const setSettingsField = (field: keyof typeof settingsForm, value: string | number | boolean) => {
    setSettingsForm((current) => ({ ...current, [field]: value }));
  };

  const [cepStatus, setCepStatus] = useState("");
  const [cepLoading, setCepLoading] = useState(false);
  const cepLookupVersionRef = useRef(0);
  const handleCepChange = (value: string) => {
    cepLookupVersionRef.current += 1;
    setCepLoading(false);
    setCepStatus("");
    setSettingsField("cep", formatCep(value));
  };
  const handleCepLookup = async () => {
    const cep = settingsForm.cep.replace(/\D/g, "");
    if (cep.length !== 8) {
      setCepStatus("Informe um CEP com 8 dígitos.");
      return;
    }
    const version = ++cepLookupVersionRef.current;
    setCepLoading(true);
    setCepStatus("");
    try {
      const address = await lookupCepAddress(cep);
      if (version !== cepLookupVersionRef.current) return;
      if (!address) {
        setCepStatus("CEP não encontrado. Confira o número ou preencha o endereço manualmente.");
        return;
      }
      if (!address.city || !/^[A-Za-z]{2}$/.test(address.state)) {
        setCepStatus("O CEP não retornou cidade e UF confiáveis. Preencha os dados manualmente.");
        return;
      }
      const addressLine = [address.street, address.neighborhood].filter(Boolean).join(" - ");
      setSettingsForm((current) => ({ ...current, endereco: addressLine }));
      setTenantForm((current) => ({
        ...current,
        city: address.city || current.city,
        state: address.state || current.state,
      }));
      setCepStatus(addressLine ? "Endereço, cidade e UF encontrados. Confira e complete o número." : "Cidade e UF encontradas. Informe o endereço completo.");
    } catch (error) {
      if (version === cepLookupVersionRef.current) {
        setCepStatus(error instanceof Error ? error.message : "Não foi possível consultar o CEP agora.");
      }
    } finally {
      if (version === cepLookupVersionRef.current) setCepLoading(false);
    }
  };

  const updateLogoFrame =
    (variant: InstitutionalLogoConfigVariant) =>
    ({ scale, offsetX, offsetY }: { scale: number; offsetX: number; offsetY: number }) => {
      const next = { scale, offsetX, offsetY };
      if (variant === "footer") {
        setDraftFooterLogoConfig(next);
        return;
      }
      setDraftHeaderLogoConfig(next);
    };

  const updateMasterLogoFrame =
    (variant: InstitutionalLogoConfigVariant) =>
    ({ scale, offsetX, offsetY }: { scale: number; offsetX: number; offsetY: number }) => {
      const next = { scale, offsetX, offsetY };
      if (variant === "footer") {
        setDraftMasterFooterConfig(next);
        return;
      }
      setDraftMasterHeaderConfig(next);
    };

  const masterHeaderPreviewUrl = useMemo(() => {
    const entry = draftMasterHeaderLogoFiles[0];
    const url = entry?.previewUrl ?? "";
    const isLocalPreview = Boolean(entry?.file) || url.startsWith("blob:") || url.startsWith("data:");
    return isLocalPreview && isRenderablePreviewUrl(url) ? url : "";
  }, [draftMasterHeaderLogoFiles]);
  const masterFooterPreviewUrl = useMemo(() => {
    const entry = draftMasterFooterLogoFiles[0];
    const url = entry?.previewUrl ?? "";
    const isLocalPreview = Boolean(entry?.file) || url.startsWith("blob:") || url.startsWith("data:");
    return isLocalPreview && isRenderablePreviewUrl(url) ? url : "";
  }, [draftMasterFooterLogoFiles]);
  const masterHeaderActiveUrl = masterHeaderPreviewUrl || masterHeaderLockedUrl || masterHeaderPersistedUrl;
  const masterFooterActiveUrl = masterFooterPreviewUrl || masterFooterLockedUrl || masterFooterPersistedUrl;

  const previewMasterHeaderBranding = useMemo(() => {
    const draftLogoUrl = masterHeaderActiveUrl || "";
    const safeDraftLogoUrl = isRenderablePreviewUrl(draftLogoUrl) ? draftLogoUrl : "";
    const nextState = updateMasterBranding(masterBranding, {
      logoUrl: safeDraftLogoUrl || masterBranding.logoUrl,
      headerLogoUrl: safeDraftLogoUrl || masterBranding.headerLogoUrl,
      logoAlt: "Logo institucional do SIGAPRO",
      footerText: masterFooterText,
      headerLogoScale: draftMasterHeaderConfig.scale,
      headerLogoOffsetX: draftMasterHeaderConfig.offsetX,
      headerLogoOffsetY: draftMasterHeaderConfig.offsetY,
      footerLogoScale: draftMasterFooterConfig.scale,
      footerLogoOffsetX: draftMasterFooterConfig.offsetX,
      footerLogoOffsetY: draftMasterFooterConfig.offsetY,
    });
    return getMasterInstitutionBranding(nextState, "header");
  }, [
    draftMasterFooterConfig,
    draftMasterHeaderConfig,
    masterBranding,
    masterFooterText,
    masterHeaderActiveUrl,
  ]);

  const previewMasterFooterBranding = useMemo(() => {
    const draftLogoUrl = masterFooterActiveUrl || "";
    const safeDraftLogoUrl = isRenderablePreviewUrl(draftLogoUrl) ? draftLogoUrl : "";
    const nextState = updateMasterBranding(masterBranding, {
      logoUrl: safeDraftLogoUrl || masterBranding.logoUrl,
      footerLogoUrl: safeDraftLogoUrl || masterBranding.footerLogoUrl,
      logoAlt: "Logo institucional do SIGAPRO",
      footerText: masterFooterText,
      headerLogoScale: draftMasterHeaderConfig.scale,
      headerLogoOffsetX: draftMasterHeaderConfig.offsetX,
      headerLogoOffsetY: draftMasterHeaderConfig.offsetY,
      footerLogoScale: draftMasterFooterConfig.scale,
      footerLogoOffsetX: draftMasterFooterConfig.offsetX,
      footerLogoOffsetY: draftMasterFooterConfig.offsetY,
    });
    return getMasterInstitutionBranding(nextState, "footer");
  }, [
    draftMasterFooterConfig,
    draftMasterHeaderConfig,
    masterBranding,
    masterFooterText,
    masterFooterActiveUrl,
  ]);

  useEffect(() => {
    if (!isMasterRole) return;
    console.log("[MasterHeaderPreview] src", {
      persistedUrl: platformBranding?.headerLogoUrl,
      objectKey: platformBranding?.headerLogoObjectKey,
      previewUrl: masterHeaderPreviewUrl,
      finalSrc: previewMasterHeaderBranding.logoUrl,
    });
    console.log("[MasterFooterPreview] src", {
      persistedUrl: platformBranding?.footerLogoUrl,
      objectKey: platformBranding?.footerLogoObjectKey,
      previewUrl: masterFooterPreviewUrl,
      finalSrc: previewMasterFooterBranding.logoUrl,
    });
    console.log("[ProfilePreviewReference] Perfil usado como referencia de preview do Master");
    console.log("[LogoRender] master previews atualizados", {
      headerSrc: previewMasterHeaderBranding.logoUrl,
      footerSrc: previewMasterFooterBranding.logoUrl,
    });
  }, [
    isMasterRole,
    masterFooterPreviewUrl,
    masterHeaderPreviewUrl,
    platformBranding?.footerLogoObjectKey,
    platformBranding?.footerLogoUrl,
    platformBranding?.headerLogoObjectKey,
    platformBranding?.headerLogoUrl,
    previewMasterFooterBranding.logoUrl,
    previewMasterHeaderBranding.logoUrl,
  ]);

  useEffect(() => {
    if (!isMasterRole || !platformBranding) return;

    setMasterBranding((current) => {
      const next = updateMasterBranding(current, {
        logoAlt: platformBranding.logoAlt || current.logoAlt,
        logoUpdatedAt: platformBranding.updatedAt || current.logoUpdatedAt,
        logoUpdatedBy: platformBranding.updatedBy || current.logoUpdatedBy,
        footerText: platformBranding.footerText || current.footerText,
        headerLogoScale: platformBranding.headerLogoScale,
        headerLogoOffsetX: platformBranding.headerLogoOffsetX,
        headerLogoOffsetY: platformBranding.headerLogoOffsetY,
        headerLogoFrameMode: platformBranding.headerLogoFrameMode,
        headerLogoFitMode: platformBranding.headerLogoFitMode,
        footerLogoScale: platformBranding.footerLogoScale,
        footerLogoOffsetX: platformBranding.footerLogoOffsetX,
        footerLogoOffsetY: platformBranding.footerLogoOffsetY,
        footerLogoFrameMode: platformBranding.footerLogoFrameMode,
        footerLogoFitMode: platformBranding.footerLogoFitMode,
      });
      saveMasterBranding(next);
      return next;
    });
    setMasterFooterText(platformBranding.footerText || "");
  }, [isMasterRole, platformBranding]);

  useEffect(() => {
    if (!isMasterRole || activeSettingsView !== "platform") return;
    console.log("[LayoutOverflow] Master branding pronto para renderização");
  }, [activeSettingsView, isMasterRole]);

  useEffect(() => {
    if (!isMasterRole) {
      platformBrandingLoadedRef.current = false;
      return;
    }
    if (platformBrandingLoadedRef.current) return;
    platformBrandingLoadedRef.current = true;
    let cancelled = false;
    void (async () => {
      try {
        console.log("[BrandingLoad] Carregando branding master (platform_branding)");
        const remote = await loadPlatformBranding();
        if (!cancelled) {
          setPlatformBranding(remote);
        }
      } catch (error) {
        console.warn("[BrandingLoad] Falha ao carregar branding master", { error });
        if (!cancelled) {
          setPlatformBranding(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isMasterRole]);

  useEffect(() => {
    if (!isMasterRole) return;
    const bucket =
      (import.meta.env.VITE_R2_BUCKET_LOGOS as string | undefined) || "sigapro-logos";
    const resolveUrl = async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return "";
      if (trimmed.startsWith("http")) {
        const extractedKey = getObjectKeyFromPublicUrl(trimmed);
        if (extractedKey) {
          try {
            return await getSignedUrlForObjectStrict({ bucket, objectKey: extractedKey });
          } catch {
            return "";
          }
        }
        return "";
      }
      try {
        return await getSignedUrlForObjectStrict({ bucket, objectKey: trimmed });
      } catch {
        return "";
      }
    };

    const headerRaw =
      platformBranding?.headerLogoObjectKey || platformBranding?.headerLogoUrl || "";
    const footerRaw =
      platformBranding?.footerLogoObjectKey || platformBranding?.footerLogoUrl || "";

    const hasLocalHeader = Boolean(draftMasterHeaderLogoFiles[0]?.file);
    const hasLocalFooter = Boolean(draftMasterFooterLogoFiles[0]?.file);
    const currentHeaderPreview = draftMasterHeaderLogoFiles[0]?.previewUrl ?? "";
    const currentFooterPreview = draftMasterFooterLogoFiles[0]?.previewUrl ?? "";

    void resolveUrl(headerRaw).then((url) => {
      if (url && url !== masterHeaderPersistedUrl) {
        setMasterHeaderPersistedUrl(url);
      }
      if (url && !masterHeaderLockedUrl) {
        setMasterHeaderLockedUrl(url);
      }
      if (!hasLocalHeader && !isRenderablePreviewUrl(currentHeaderPreview) && url) {
        setDraftMasterHeaderLogoFiles(imageFiles(url, "master-header-logo"));
      }
    });

    void resolveUrl(footerRaw).then((url) => {
      if (url && url !== masterFooterPersistedUrl) {
        setMasterFooterPersistedUrl(url);
      }
      if (url && !masterFooterLockedUrl) {
        setMasterFooterLockedUrl(url);
      }
      if (!hasLocalFooter && !isRenderablePreviewUrl(currentFooterPreview) && url) {
        setDraftMasterFooterLogoFiles(imageFiles(url, "master-footer-logo"));
      }
    });
  }, [
    isMasterRole,
    platformBranding,
    draftMasterHeaderLogoFiles,
    draftMasterFooterLogoFiles,
    masterHeaderPersistedUrl,
    masterFooterPersistedUrl,
    masterHeaderLockedUrl,
    masterFooterLockedUrl,
  ]);

  const handleConfirmMasterLogo = async (variant: InstitutionalLogoConfigVariant) => {
    try {
      console.log("[PlatformBranding] Clique em confirmar logo", { variant });
      setMasterHeaderStatus("");
      setMasterFooterStatus("");
      setMasterLogoSaving(variant);
      if (variant === "footer") {
        setMasterFooterStatus("Aplicando logo do rodapé da plataforma...");
      } else {
        setMasterHeaderStatus("Aplicando logo do cabeçalho da plataforma...");
      }
      const draftFiles =
        variant === "footer" ? draftMasterFooterLogoFiles : draftMasterHeaderLogoFiles;
      const currentPersisted =
        variant === "footer" ? masterBranding.footerLogoUrl : masterBranding.headerLogoUrl;
      const logoUrl = draftFiles[0]?.previewUrl ?? currentPersisted ?? masterBranding.logoUrl ?? "";
      let nextObjectKey = "";
      let nextFileName = "";
      let nextMimeType = "";
      let nextPublicUrl = "";

      if (!logoUrl) {
        const message = "Envie o logo institucional da plataforma para continuar.";
        if (variant === "footer") {
          setMasterFooterStatus(message);
        } else {
          setMasterHeaderStatus(message);
        }
        return;
      }

      if (logoUrl.startsWith("blob:") && !draftFiles[0]?.file) {
        const message = "Reenvie o arquivo do logo para salvar no banco.";
        if (variant === "footer") {
          setMasterFooterStatus(message);
        } else {
          setMasterHeaderStatus(message);
        }
        return;
      }

      if (draftFiles[0]?.file) {
        const assetKey = variant === "footer" ? "footer-logo" : "header-logo";
        const uploaded = await withTimeoutLogged(
          "upload master",
          uploadPlatformBrandingAsset({
            file: draftFiles[0].file,
            assetKey,
          }),
          30000,
        );
        nextObjectKey = uploaded.objectKey;
        nextFileName = uploaded.fileName;
        nextMimeType = uploaded.mimeType;
        nextPublicUrl = "";
        console.log("[AssetUpload] Master logo salvo", { variant, objectKey: uploaded.objectKey });
      }

      let existingPlatformBranding = null as Awaited<ReturnType<typeof loadPlatformBranding>> | null;
      if (!nextObjectKey) {
        try {
          existingPlatformBranding = await loadPlatformBranding();
        } catch {
          existingPlatformBranding = null;
        }
      }

      const existingObjectKey =
        existingPlatformBranding && variant === "header"
          ? existingPlatformBranding.headerLogoObjectKey || ""
          : existingPlatformBranding?.footerLogoObjectKey || "";
      const existingFileName =
        existingPlatformBranding && variant === "header"
          ? existingPlatformBranding.headerLogoFileName || ""
          : existingPlatformBranding?.footerLogoFileName || "";
      const existingMimeType =
        existingPlatformBranding && variant === "header"
          ? existingPlatformBranding.headerLogoMimeType || ""
          : existingPlatformBranding?.footerLogoMimeType || "";
      const existingPublicUrl =
        existingPlatformBranding && variant === "header"
          ? existingPlatformBranding.headerLogoUrl || ""
          : existingPlatformBranding?.footerLogoUrl || "";

      const nextPublicUrlForSave = nextPublicUrl || existingPublicUrl;

      const finalObjectKey = nextObjectKey || existingObjectKey;
      if (!finalObjectKey) {
        throw new Error("Envie o arquivo do logo da plataforma para concluir.");
      }

      console.log("[BrandingScope] Master save", { variant, scopeType: "platform" });
      await withTimeoutLogged(
        "platform_branding upsert",
        savePlatformBranding({
          variant,
          objectKey: finalObjectKey,
          fileName: nextFileName || draftFiles[0]?.file?.name || existingFileName || "",
          mimeType: nextMimeType || draftFiles[0]?.file?.type || existingMimeType || "application/octet-stream",
          publicUrl: nextPublicUrlForSave || "",
          updatedBy: brandingUpdatedBy,
          logoAlt: "Logo institucional do SIGAPRO",
          footerText: masterFooterText,
          headerLogoScale: draftMasterHeaderConfig.scale,
          headerLogoOffsetX: draftMasterHeaderConfig.offsetX,
          headerLogoOffsetY: draftMasterHeaderConfig.offsetY,
          headerLogoFrameMode: masterBranding.headerLogoFrameMode,
          headerLogoFitMode: masterBranding.headerLogoFitMode,
          footerLogoScale: draftMasterFooterConfig.scale,
          footerLogoOffsetX: draftMasterFooterConfig.offsetX,
          footerLogoOffsetY: draftMasterFooterConfig.offsetY,
          footerLogoFrameMode: masterBranding.footerLogoFrameMode,
          footerLogoFitMode: masterBranding.footerLogoFitMode,
        }),
        20000,
      );

      if (!nextPublicUrl) {
        try {
          nextPublicUrl = await getSignedUrlForObjectStrict({
            bucket:
              (import.meta.env.VITE_R2_BUCKET_LOGOS as string | undefined) ||
              "sigapro-logos",
            objectKey: finalObjectKey,
          });
        } catch {
          nextPublicUrl = "";
        }
      }

      if (isRenderablePreviewUrl(nextPublicUrl)) {
        if (variant === "footer") {
          setMasterFooterPersistedUrl(nextPublicUrl);
          setMasterFooterLockedUrl(nextPublicUrl);
        } else {
          setMasterHeaderPersistedUrl(nextPublicUrl);
          setMasterHeaderLockedUrl(nextPublicUrl);
        }
      }

      try {
        const remote = await withTimeoutLogged("reload platform_branding", loadPlatformBranding(), 15000);
        setPlatformBranding(remote);
      } catch {
        setPlatformBranding(existingPlatformBranding);
      }

      const persistedUrl = nextPublicUrl || (isRenderablePreviewUrl(logoUrl) ? logoUrl : "");
      const safePersistedUrl = isRenderablePreviewUrl(persistedUrl) ? persistedUrl : "";
      const nextHeaderLogoUrl =
        variant === "header" && safePersistedUrl ? safePersistedUrl : masterBranding.headerLogoUrl;
      const nextFooterLogoUrl =
        variant === "footer" && safePersistedUrl ? safePersistedUrl : masterBranding.footerLogoUrl;
      const nextGenericLogoUrl =
        variant === "header" && safePersistedUrl ? safePersistedUrl : masterBranding.logoUrl;
      const updated = updateMasterBranding(masterBranding, {
        logoUrl: nextGenericLogoUrl,
        headerLogoUrl: nextHeaderLogoUrl,
        footerLogoUrl: nextFooterLogoUrl,
        logoAlt: "Logo institucional do SIGAPRO",
        logoUpdatedAt: new Date().toISOString(),
        logoUpdatedBy: brandingUpdatedBy,
        footerText: masterFooterText,
        headerLogoScale: draftMasterHeaderConfig.scale,
        headerLogoOffsetX: draftMasterHeaderConfig.offsetX,
        headerLogoOffsetY: draftMasterHeaderConfig.offsetY,
        footerLogoScale: draftMasterFooterConfig.scale,
        footerLogoOffsetX: draftMasterFooterConfig.offsetX,
        footerLogoOffsetY: draftMasterFooterConfig.offsetY,
      });

      setMasterBranding(updated);
      const nextLogoPreview =
        (isRenderablePreviewUrl(logoUrl) ? logoUrl : "") ||
        nextPublicUrl ||
        updated.logoUrl ||
        "";
      // Mantemos o preview local apenas quando houver URL renderizável.
      if (isRenderablePreviewUrl(nextLogoPreview)) {
        if (variant === "footer") {
          setDraftMasterFooterLogoFiles(imageFiles(nextLogoPreview, "master-footer-logo"));
        } else {
          setDraftMasterHeaderLogoFiles(imageFiles(nextLogoPreview, "master-header-logo"));
        }
      }
      saveMasterBranding(updated);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("sigapro-master-branding-updated"));
      }

      if (variant === "footer") {
        setMasterFooterStatus("Logo do rodapé da plataforma atualizado com sucesso.");
      } else {
        setMasterHeaderStatus("Logo do cabeçalho da plataforma atualizado com sucesso.");
      }
    } catch (error) {
      const message = resolveBrandingErrorMessage(error, "Falha ao aplicar o logo institucional da plataforma.");
      if (variant === "footer") {
        setMasterFooterStatus(message);
      } else {
        setMasterHeaderStatus(message);
      }
    } finally {
      setMasterLogoSaving(null);
    }
  };

  useEffect(() => {
    setAccountForm((current) => ({
      ...current,
      currentEmail: authenticatedEmail ?? session.email,
      nextEmail: authenticatedEmail ?? session.email,
    }));
  }, [authenticatedEmail, session.email]);

  useEffect(() => {
    setDraftMasterHeaderConfig({
      scale: masterBranding.headerLogoScale ?? masterBranding.logoScale ?? 1,
      offsetX: masterBranding.headerLogoOffsetX ?? masterBranding.logoOffsetX ?? 0,
      offsetY: masterBranding.headerLogoOffsetY ?? masterBranding.logoOffsetY ?? 0,
    });
    setDraftMasterFooterConfig({
      scale: masterBranding.footerLogoScale ?? masterBranding.logoScale ?? 1,
      offsetX: masterBranding.footerLogoOffsetX ?? masterBranding.logoOffsetX ?? 0,
      offsetY: masterBranding.footerLogoOffsetY ?? masterBranding.logoOffsetY ?? 0,
    });
    setMasterFooterText(masterBranding.footerText ?? "");
  }, [masterBranding]);

  const setAccountField = (field: keyof typeof accountForm, value: string) => {
    setAccountForm((current) => ({ ...current, [field]: value }));
  };

  const ensureSelectedTenant = (subdomainOverride?: string) => {
    const normalizedSubdomain = normalizeSubdomainInput(
      subdomainOverride ?? tenantForm.subdomain ?? tenantForm.city ?? tenantForm.name,
    );
    return upsertInstitution({
      institutionId: selectedTenantId || undefined,
      name: tenantForm.name,
      city: tenantForm.city,
      state: tenantForm.state,
      status: (isPlatformContractAdmin ? tenantForm.status : (tenant?.status ?? tenantForm.status)) as "ativo" | "implantacao" | "suspenso",
      plan: isPlatformContractAdmin ? tenantForm.plan : (tenant?.plan ?? tenantForm.plan),
      subdomain: normalizedSubdomain,
      primaryColor: tenantForm.primaryColor,
      accentColor: tenantForm.accentColor,
    });
  };

  const handleConfirmLogo = async (variant: InstitutionalLogoConfigVariant) => {
    console.log("[SIGAPRO][LogoSelect] Confirmar logo: clique", { variant });
    if (!canManageTenantSettings || (isMasterRole && !availableInstitutions.some((item) => item.id === selectedTenantId))) {
      const message = isMasterRole
        ? "Selecione uma prefeitura existente antes de alterar o logo municipal."
        : "Sua conta não tem permissão para alterar o branding municipal.";
      if (variant === "footer") {
        setFooterLogoStatus(message);
      } else {
        setHeaderLogoStatus(message);
      }
      return;
    }

    if (variant === "footer") {
      setFooterLogoStatus("");
    } else {
      setHeaderLogoStatus("");
    }
    setLogoSaving(variant);

    const setStepStatus = (message: string) => {
      console.log("[SIGAPRO][LogoPreview] Confirmar logo: etapa", { variant, message });
      if (variant === "footer") {
        setFooterLogoStatus(message);
      } else {
        setHeaderLogoStatus(message);
      }
    };

    try {
      // ------------------------------------------------------------------
      // 1. Resolver prefeitura
      // ------------------------------------------------------------------
      setStepStatus("Localizando prefeitura...");

      const normalizedSubdomain = normalizeSubdomainInput(
        tenantContext.subdomain ??
          tenantForm.subdomain ??
          settingsForm.linkPortalCliente ??
          settingsForm.site ??
          tenantForm.city ??
          tenantForm.name,
      );

      console.log("[SIGAPRO][LogoPreview] Confirmar logo: resolucao iniciada", {
        variant,
        scopeId,
        selectedTenantId,
        sessionTenantId: session.tenantId,
        municipalityId: municipality?.id,
        remoteMunicipalityId: municipality?.id,
        normalizedSubdomain,
        hostname: tenantContext.hostname,
        isLocalhost: tenantContext.isLocalhost,
        institutionsCount: availableInstitutions.length,
      });

      let resolvedTenantId = await resolveMunicipalityForBranding(
        normalizedSubdomain,
      );

      if (!resolvedTenantId && isMasterRole && hasBackendEnv) {
        if (!tenantForm.name.trim()) {
          throw new Error("Informe o nome institucional antes de aplicar o logo.");
        }
        if (!normalizedSubdomain) {
          throw new Error("Informe um subdomínio válido para aplicar o logo.");
        }
        const remote = await withTimeout(
          upsertRemoteInstitution({
            tenantId: selectedTenantId || undefined,
            name: tenantForm.name,
            city: tenantForm.city,
            state: tenantForm.state,
            status: (isPlatformContractAdmin ? tenantForm.status : (tenant?.status ?? tenantForm.status)) as "ativo" | "implantacao" | "suspenso",
            subdomain: normalizedSubdomain,
            cnpj: settingsForm.cnpj || "",
            primaryColor: tenantForm.primaryColor,
            accentColor: tenantForm.accentColor,
            secretariat: settingsForm.secretariaResponsavel || "",
          }),
          "Falha ao registrar a Prefeitura no banco oficial.",
          15000,
        );
        resolvedTenantId = resolveValidScopeId(remote?.id);
        console.log("[SIGAPRO] Confirmar logo: prefeitura criada/atualizada", {
          normalizedSubdomain,
          resolvedTenantId,
        });
        if (resolvedTenantId) {
          upsertInstitution({
            institutionId: resolvedTenantId,
            name: tenantForm.name,
            city: tenantForm.city,
            state: tenantForm.state,
            status: (isPlatformContractAdmin ? tenantForm.status : (tenant?.status ?? tenantForm.status)) as "ativo" | "implantacao" | "suspenso",
            plan: isPlatformContractAdmin ? tenantForm.plan : (tenant?.plan ?? tenantForm.plan),
            subdomain: normalizedSubdomain,
            primaryColor: tenantForm.primaryColor,
            accentColor: tenantForm.accentColor,
          }, { remoteConfirmed: true });
          setSelectedTenantId(resolvedTenantId);
        }
      }

      if (!resolvedTenantId) {
        throw new Error(
          "Não foi possível localizar a prefeitura atual. " +
            "Verifique o subdomínio ou recarregue a página.",
        );
      }
      if (!isMasterRole && (!session.tenantId || resolvedTenantId !== session.tenantId)) {
        throw new Error("O logo municipal só pode ser alterado na prefeitura vinculada à sua conta.");
      }

      console.log("[SIGAPRO] Confirmar logo: municipio resolvido", {
        resolvedTenantId,
      });

      if (resolvedTenantId && resolvedTenantId !== selectedTenantId) {
        setSelectedTenantId(resolvedTenantId);
      }

      const savedTenant = { id: resolvedTenantId };
      let remoteBrandingRow: Record<string, unknown> | null = null;
      if (hasBackendEnv) {
        if (!backendClient) throw new Error("Conexão indisponível para consultar o branding municipal.");
        const { data, error } = await backendClient
          .from("municipality_branding")
          .select("*")
          .eq("municipality_id", savedTenant.id)
          .maybeSingle();
        if (error) throw new Error("Não foi possível confirmar o branding atual da prefeitura. Nenhuma alteração foi salva.");
        remoteBrandingRow = data as Record<string, unknown> | null;
      }
      const remoteBranding = remoteBrandingRow ? mapMunicipalityBranding(remoteBrandingRow) : null;
      const resolveExistingLogoUrl = async (url: string, objectKey: string) => {
        if (url || !objectKey) return url;
        try {
          return await getSignedUrlForObject({
            bucket: (import.meta.env.VITE_R2_BUCKET_LOGOS as string | undefined) || "sigapro-logos",
            objectKey,
          }) || "";
        } catch {
          return "";
        }
      };
      const remoteHeaderUrl = remoteBranding
        ? await resolveExistingLogoUrl(remoteBranding.headerLogoUrl, remoteBranding.headerLogoObjectKey)
        : "";
      const remoteFooterUrl = remoteBranding
        ? await resolveExistingLogoUrl(remoteBranding.footerLogoUrl, remoteBranding.footerLogoObjectKey)
        : "";

      // ------------------------------------------------------------------
      // 2. Definir URL e metadados do logo
      // ------------------------------------------------------------------
      const draftFiles = variant === "header" ? draftHeaderLogoFiles : draftFooterLogoFiles;
      const removalRequested = logoRemovalRequested === variant;
      const settingsWithVariants = ({
        ...settings,
        logoUrl: remoteBranding?.logoUrl ?? settings?.logoUrl ?? "",
        logoObjectKey: remoteBranding?.logoObjectKey ?? settings?.logoObjectKey ?? "",
        headerLogoUrl: remoteBranding ? remoteHeaderUrl : settings?.headerLogoUrl ?? settings?.logoUrl ?? "",
        footerLogoUrl: remoteBranding ? remoteFooterUrl : settings?.footerLogoUrl ?? settings?.logoUrl ?? "",
        headerLogoObjectKey: remoteBranding?.headerLogoObjectKey ?? settings?.headerLogoObjectKey ?? "",
        footerLogoObjectKey: remoteBranding?.footerLogoObjectKey ?? settings?.footerLogoObjectKey ?? "",
        headerLogoFileName: remoteBranding?.headerLogoFileName ?? settings?.headerLogoFileName ?? "",
        footerLogoFileName: remoteBranding?.footerLogoFileName ?? settings?.footerLogoFileName ?? "",
        headerLogoMimeType: remoteBranding?.headerLogoMimeType ?? settings?.headerLogoMimeType ?? "",
        footerLogoMimeType: remoteBranding?.footerLogoMimeType ?? settings?.footerLogoMimeType ?? "",
      }) as (TenantSettings & {
        headerLogoUrl?: string;
        footerLogoUrl?: string;
        headerLogoObjectKey?: string;
        footerLogoObjectKey?: string;
        headerLogoFileName?: string;
        footerLogoFileName?: string;
        headerLogoMimeType?: string;
        footerLogoMimeType?: string;
      });
      let logoUrl = variant === "header"
        ? removalRequested ? "" : draftFiles[0]?.file ? draftFiles[0].previewUrl ?? "" : settingsWithVariants.logoUrl
        : settingsWithVariants.logoUrl;

    // URLs específicas por variante — inicialmente iguais ao genérico,
    // serão sobrescritas após upload ou remoção
    let variantLogoUrl = removalRequested
      ? ""
      : draftFiles[0]?.file ? draftFiles[0].previewUrl ?? "" : (variant === "header"
        ? settingsWithVariants.headerLogoUrl
        : settingsWithVariants.footerLogoUrl);
    let persistedVariantUrl = "";

      let logoMeta: {
        bucket: string;
        objectKey: string;
        fileName: string;
        mimeType: string;
        fileSize: number;
      } | null = null;

      const draftConfig = fitMunicipalLogoFrame(
        variant === "footer" ? draftFooterLogoConfig : draftHeaderLogoConfig,
        variant,
      );
      const activeBranding =
        variant === "footer" ? footerBranding : headerBranding;

      // ------------------------------------------------------------------
      // 3. Upload para o R2 (apenas se houver arquivo novo)
      // ------------------------------------------------------------------
    if (hasBackendEnv && draftFiles[0]?.file) {
      setStepStatus("Enviando arquivo para o storage...");

      // Chave de asset por variante para path separado no R2
      const assetKey = variant === "footer" ? "footer-logo" : "header-logo";
      console.log("[AssetUpload] Preparando upload", {
        variant,
        assetKey,
        municipalityId: savedTenant.id,
      });

      const uploaded = await withTimeoutLogged(
        "upload municipio logo",
        uploadInstitutionalBrandingAsset({
          tenantId: savedTenant.id,
          subdomain: normalizeSubdomainInput(
            tenantForm.subdomain ?? tenantForm.city ?? tenantForm.name,
          ),
          file: draftFiles[0].file,
          assetKey,
        }),
        30000,
      );

      const bucket =
        (import.meta.env.VITE_R2_BUCKET_LOGOS as string | undefined) ||
        "sigapro-logos";
      let signedUrl = "";
      try {
        signedUrl = await getSignedUrlForObject({
          bucket,
          objectKey: uploaded.objectKey,
        });
      } catch (error) {
        console.warn("[SIGAPRO][LogoRender] Confirmar logo: falha ao assinar URL", error);
      }

      variantLogoUrl = signedUrl || uploaded.publicUrl;
      persistedVariantUrl = publicBase ? uploaded.publicUrl : "";
      // logoUrl genérico também é atualizado para manter retrocompat
      if (variant === "header") logoUrl = variantLogoUrl;

      logoMeta = {
        bucket: uploaded.bucket,
        objectKey: uploaded.objectKey,
        fileName: uploaded.fileName,
        mimeType: uploaded.mimeType,
        fileSize: uploaded.fileSize,
      };

      console.log("[SIGAPRO][LogoUpload] Confirmar logo: upload concluido", {
        variant,
        assetKey,
        variantLogoUrl,
        logoMeta,
      });
      console.log("[AssetUpload] object_key gerado", {
        variant,
        objectKey: uploaded.objectKey,
      });
      } else if (hasBackendEnv && variantLogoUrl.startsWith("blob:")) {
        throw new Error(
          "Envie o arquivo do logo para concluir o salvamento no banco oficial.",
        );
    } else if (removalRequested) {
      // Remove a referencia primeiro; o objeto fisico pode ser limpo com seguranca depois.
      variantLogoUrl = "";
      persistedVariantUrl = "";
      if (variant === "header") logoUrl = "";
    } else {
      // Sem arquivo novo, mas pode ter mudado só o enquadramento —
      // preserva a URL já salva para essa variante
      variantLogoUrl =
        variant === "footer"
          ? settingsWithVariants.footerLogoUrl
          : settingsWithVariants.headerLogoUrl;
      const existingObjectKey = variant === "header"
        ? settingsWithVariants.headerLogoObjectKey
        : settingsWithVariants.footerLogoObjectKey;
      persistedVariantUrl = (existingObjectKey || variantLogoUrl.startsWith("blob:") || variantLogoUrl.startsWith("data:"))
        ? ""
        : variantLogoUrl;
    }

      // ------------------------------------------------------------------
      // 4. Montar nextSettings com URLs separadas por variante
      // ------------------------------------------------------------------
      const nextSettings = updateInstitutionBranding(
        {
          ...(settings ?? settingsForm),
          ...settingsForm,
          tenantId: savedTenant.id,
          logoUrl,
          brasaoUrl: brasaoFiles[0]?.previewUrl ?? settings?.brasaoUrl ?? "",
          bandeiraUrl:
            bandeiraFiles[0]?.previewUrl ?? settings?.bandeiraUrl ?? "",
          imagemHeroUrl:
            heroFiles[0]?.previewUrl ?? settings?.imagemHeroUrl ?? "",
          planoDiretorArquivoNome:
            planoDiretorFiles[0]?.fileName ??
            settings?.planoDiretorArquivoNome ??
            "",
          planoDiretorArquivoUrl:
            planoDiretorFiles[0]?.previewUrl ??
            settings?.planoDiretorArquivoUrl ??
            "",
          usoSoloArquivoNome:
            usoSoloFiles[0]?.fileName ?? settings?.usoSoloArquivoNome ?? "",
          usoSoloArquivoUrl:
            usoSoloFiles[0]?.previewUrl ?? settings?.usoSoloArquivoUrl ?? "",
          leisArquivoNome:
            leisFiles[0]?.fileName ?? settings?.leisArquivoNome ?? "",
          leisArquivoUrl:
            leisFiles[0]?.previewUrl ?? settings?.leisArquivoUrl ?? "",
          logoScale: headerBranding.logoScale,
          logoOffsetX: headerBranding.logoOffsetX,
          logoOffsetY: headerBranding.logoOffsetY,
          headerLogoScale: headerBranding.logoScale,
          headerLogoOffsetX: headerBranding.logoOffsetX,
          headerLogoOffsetY: headerBranding.logoOffsetY,
          footerLogoScale: footerBranding.logoScale,
          footerLogoOffsetX: footerBranding.logoOffsetX,
          footerLogoOffsetY: footerBranding.logoOffsetY,
          logoAlt: activeBranding.logoAlt,
          logoUpdatedAt: activeBranding.logoUpdatedAt,
          logoUpdatedBy: activeBranding.logoUpdatedBy,
          logoFrameMode: headerBranding.logoFrameMode,
          logoFitMode: headerBranding.logoFitMode,
          headerLogoFrameMode: headerBranding.logoFrameMode,
          headerLogoFitMode: headerBranding.logoFitMode,
          footerLogoFrameMode: footerBranding.logoFrameMode,
          footerLogoFitMode: footerBranding.logoFitMode,
          logoStorageProvider: variant === "header" && removalRequested
            ? undefined
            : variant === "header" && logoMeta
              ? "r2"
              : settings?.logoStorageProvider,
          logoBucket: variant === "header" && removalRequested
            ? undefined
            : variant === "header" ? logoMeta?.bucket ?? settings?.logoBucket : settings?.logoBucket,
          logoObjectKey: variant === "header" && removalRequested
            ? undefined
            : variant === "header" ? logoMeta?.objectKey ?? settings?.logoObjectKey : settings?.logoObjectKey,
          logoFileName: variant === "header" && removalRequested
            ? undefined
            : variant === "header" ? logoMeta?.fileName ?? settings?.logoFileName : settings?.logoFileName,
          logoMimeType: variant === "header" && removalRequested
            ? undefined
            : variant === "header" ? logoMeta?.mimeType ?? settings?.logoMimeType : settings?.logoMimeType,
          logoFileSize: variant === "header" && removalRequested
            ? undefined
            : variant === "header" ? logoMeta?.fileSize ?? settings?.logoFileSize : settings?.logoFileSize,
        },
        {
          tenantId: savedTenant.id,
          logoUrl: variantLogoUrl,
          logoScale: draftConfig.scale,
          logoOffsetX: draftConfig.offsetX,
          logoOffsetY: draftConfig.offsetY,
          logoAlt: tenantForm.name
            ? `Logo institucional de ${tenantForm.name}`
            : activeBranding.logoAlt,
          logoUpdatedAt: new Date().toISOString(),
          logoUpdatedBy: brandingUpdatedBy,
          logoFrameMode: "soft-square",
          logoFitMode: "contain",
        },
        variant,
        ) as TenantSettings & {
          headerLogoUrl?: string;
          footerLogoUrl?: string;
          headerLogoObjectKey?: string;
          footerLogoObjectKey?: string;
          headerLogoFileName?: string;
          footerLogoFileName?: string;
          headerLogoMimeType?: string;
          footerLogoMimeType?: string;
          institutionId?: string;
        };

      // Injeta as URLs separadas para o saveRemoteInstitutionSettings
    if (variant === "header") {
      nextSettings.headerLogoUrl = variantLogoUrl;
      nextSettings.headerLogoObjectKey = removalRequested
        ? ""
        : logoMeta?.objectKey ?? settingsWithVariants.headerLogoObjectKey;
      nextSettings.headerLogoFileName = removalRequested
        ? ""
        : logoMeta?.fileName ?? settingsWithVariants?.headerLogoFileName ?? "";
      nextSettings.headerLogoMimeType = removalRequested
        ? ""
        : logoMeta?.mimeType ?? settingsWithVariants?.headerLogoMimeType ?? "";
          // Preserva footer URL existente
          nextSettings.footerLogoUrl = settingsWithVariants.footerLogoUrl;
          nextSettings.footerLogoObjectKey =
            settingsWithVariants.footerLogoObjectKey;
          nextSettings.footerLogoFileName =
            settingsWithVariants?.footerLogoFileName || "";
          nextSettings.footerLogoMimeType =
            settingsWithVariants?.footerLogoMimeType || "";
    } else {
      nextSettings.footerLogoUrl = variantLogoUrl;
      nextSettings.footerLogoObjectKey = removalRequested
        ? ""
        : logoMeta?.objectKey ?? settingsWithVariants.footerLogoObjectKey;
      nextSettings.footerLogoFileName = removalRequested
        ? ""
        : logoMeta?.fileName ?? settingsWithVariants?.footerLogoFileName ?? "";
      nextSettings.footerLogoMimeType = removalRequested
        ? ""
        : logoMeta?.mimeType ?? settingsWithVariants?.footerLogoMimeType ?? "";
          // Preserva header URL existente
          nextSettings.headerLogoUrl = settingsWithVariants.headerLogoUrl;
          nextSettings.headerLogoObjectKey =
            settingsWithVariants.headerLogoObjectKey;
          nextSettings.headerLogoFileName =
            settingsWithVariants?.headerLogoFileName || "";
          nextSettings.headerLogoMimeType =
            settingsWithVariants?.headerLogoMimeType || "";
        }

    nextSettings.tenantId = savedTenant.id;
    nextSettings.institutionId = savedTenant.id;

    const sanitizePersistedUrl = (value?: string, objectKey?: string) =>
      publicBase && value?.startsWith(publicBase)
        ? value
        : objectKey || !value || value.startsWith("blob:") || value.startsWith("data:")
          ? ""
          : value;

    const nextSettingsForSave = {
      ...nextSettings,
      logoUrl: variant === "header"
        ? persistedVariantUrl
        : sanitizePersistedUrl(settingsWithVariants.logoUrl, settingsWithVariants.logoObjectKey),
      headerLogoUrl:
        variant === "header"
          ? persistedVariantUrl
          : sanitizePersistedUrl(nextSettings.headerLogoUrl, nextSettings.headerLogoObjectKey),
      footerLogoUrl:
        variant === "footer"
          ? persistedVariantUrl
          : sanitizePersistedUrl(nextSettings.footerLogoUrl, nextSettings.footerLogoObjectKey),
    } as typeof nextSettings;

      // ------------------------------------------------------------------
      // 5. Salvar no banco oficial
      // ------------------------------------------------------------------
      if (hasBackendEnv) {
        setStepStatus("Salvando referência no banco...");

      console.info("[SIGAPRO][BrandingSave] Confirmar logo: salvando no banco oficial", {
        tenantId: savedTenant.id,
        variant,
        logoUrl,
        variantLogoUrl,
        persistedVariantUrl,
        headerLogoUrl: nextSettingsForSave.headerLogoUrl,
        footerLogoUrl: nextSettingsForSave.footerLogoUrl,
        logoMeta,
      });

      await withTimeoutLogged(
        "municipality_branding upsert",
        saveRemoteInstitutionSettings(nextSettingsForSave, {
          skipMunicipalityUpdate: true,
          skipMunicipalitySettings: false,
          brandingVariant: variant,
        }),
        20000,
      );
      if (!backendClient) throw new Error("Conexão indisponível para validar o logo salvo.");
      const { data: confirmedBranding, error: confirmationError } = await backendClient
        .from("municipality_branding")
        .select("header_logo_url,header_logo_object_key,footer_logo_url,footer_logo_object_key")
        .eq("municipality_id", savedTenant.id)
        .maybeSingle();
      const expectedKey = variant === "header" ? nextSettingsForSave.headerLogoObjectKey : nextSettingsForSave.footerLogoObjectKey;
      const expectedUrl = variant === "header" ? nextSettingsForSave.headerLogoUrl : nextSettingsForSave.footerLogoUrl;
      const confirmedKey = variant === "header" ? confirmedBranding?.header_logo_object_key : confirmedBranding?.footer_logo_object_key;
      const confirmedUrl = variant === "header" ? confirmedBranding?.header_logo_url : confirmedBranding?.footer_logo_url;
      if (confirmationError || !confirmedBranding || (confirmedKey || "") !== (expectedKey || "") || (confirmedUrl || "") !== (expectedUrl || "")) {
        throw new Error("O banco não confirmou o logo municipal. Verifique as colunas e as permissões de branding antes de tentar novamente.");
      }

      const { data: confirmedSettings, error: confirmedSettingsError } = await backendClient
        .from("municipality_settings")
        .select("general_settings")
        .eq("municipality_id", savedTenant.id)
        .maybeSingle();
      const confirmedGeneral = (confirmedSettings?.general_settings ?? {}) as Record<string, unknown>;
      const expectedScale = variant === "footer" ? nextSettingsForSave.footerLogoScale : nextSettingsForSave.headerLogoScale;
      const expectedOffsetX = variant === "footer" ? nextSettingsForSave.footerLogoOffsetX : nextSettingsForSave.headerLogoOffsetX;
      const expectedOffsetY = variant === "footer" ? nextSettingsForSave.footerLogoOffsetY : nextSettingsForSave.headerLogoOffsetY;
      const confirmedScale = Number(confirmedGeneral[variant === "footer" ? "footer_logo_scale" : "header_logo_scale"] ?? 1);
      const confirmedOffsetX = Number(confirmedGeneral[variant === "footer" ? "footer_logo_offset_x" : "header_logo_offset_x"] ?? 0);
      const confirmedOffsetY = Number(confirmedGeneral[variant === "footer" ? "footer_logo_offset_y" : "header_logo_offset_y"] ?? 0);
      if (
        confirmedSettingsError ||
        !confirmedSettings ||
        Math.abs(confirmedScale - Number(expectedScale ?? 1)) > 0.001 ||
        Math.abs(confirmedOffsetX - Number(expectedOffsetX ?? 0)) > 0.001 ||
        Math.abs(confirmedOffsetY - Number(expectedOffsetY ?? 0)) > 0.001
      ) {
        throw new Error("O banco não confirmou o enquadramento do logo. O zoom e a posição não foram aplicados.");
      }
    }

    // ------------------------------------------------------------------
    // 6. Atualizar estado local + revalidar branding global
    // ------------------------------------------------------------------
      saveInstitutionSettings(nextSettings, { skipRemoteSync: hasBackendEnv });
      setSelectedTenantId(savedTenant.id);
      setLogoFiles(imageFiles(nextSettings.logoUrl ?? "", "logo"));
      setDraftLogoFiles(imageFiles(nextSettings.logoUrl ?? "", "logo"));
      setDraftHeaderLogoFiles(imageFiles(nextSettings.headerLogoUrl || "", "header-logo"));
      setDraftFooterLogoFiles(imageFiles(nextSettings.footerLogoUrl || "", "footer-logo"));
      setLogoRemovalRequested(null);
      setSettingsForm((current) => ({
        ...current,
        logoScale: nextSettings.logoScale ?? 1,
        logoOffsetX: nextSettings.logoOffsetX ?? 0,
        logoOffsetY: nextSettings.logoOffsetY ?? 0,
      }));
      setDraftHeaderLogoConfig(fitMunicipalLogoFrame({
        scale: nextSettings.headerLogoScale ?? nextSettings.logoScale ?? MUNICIPAL_LOGO_FULL_FIT_ZOOM,
        offsetX: nextSettings.headerLogoOffsetX ?? nextSettings.logoOffsetX ?? 0,
        offsetY: nextSettings.headerLogoOffsetY ?? nextSettings.logoOffsetY ?? 0,
      }));
      setDraftFooterLogoConfig(fitMunicipalLogoFrame({
        scale: nextSettings.footerLogoScale ?? nextSettings.logoScale ?? MUNICIPAL_LOGO_FULL_FIT_ZOOM,
        offsetX: nextSettings.footerLogoOffsetX ?? nextSettings.logoOffsetX ?? 0,
        offsetY: nextSettings.footerLogoOffsetY ?? nextSettings.logoOffsetY ?? 0,
      }, "footer"));

      if (variant === "footer") {
        setFooterLogoStatus(
          variantLogoUrl
            ? "Logo do rodapé atualizado com sucesso."
            : "Logo do rodapé removido com sucesso.",
        );
      } else {
        setHeaderLogoStatus(
          variantLogoUrl
            ? "Logo do cabeçalho atualizado com sucesso."
            : "Logo do cabeçalho removido com sucesso.",
        );
      }

      console.log("[SIGAPRO] Confirmar logo: concluido", {
        variant,
        variantLogoUrl,
      });
    } catch (error) {
      console.error("[SIGAPRO] Confirmar logo: falha", { variant, error });
      const message = resolveBrandingErrorMessage(
        error,
        "Falha ao aplicar o logo institucional.",
      );
      if (variant === "footer") {
        setFooterLogoStatus(message);
      } else {
        setHeaderLogoStatus(message);
      }
    } finally {
      clearLogoSavingTimeout();
      setLogoSaving(null);
    }
  };

  const uploadInstitutionalAssetList = async (
    files: UploadedFileItem[],
    folder: string,
    savedTenantId: string,
    bucket: "institutional-branding" | "process-documents" = "institutional-branding",
  ): Promise<UploadedFileItem[]> => {
    if (files.length === 0) return [];

    const item = files[0];
    if (!item?.file) {
      return files;
    }
    // Reuse already uploaded (but not yet database-committed) files on retry.
    // A failed second PDF must not create another object for the first PDF.
    const staged = bucket === "process-documents" ? stagedLegalUploadsRef.current.get(item.file) : undefined;
    if (staged?.storagePath?.startsWith("municipalities/" + savedTenantId + "/")) {
      return [staged];
    }

    const mimeType = item.file.type || item.mimeType || "application/octet-stream";
    const isAllowed = mimeType === "application/pdf" || mimeType.startsWith("image/");
    if (!isAllowed) {
      throw new Error(`O arquivo "${item.fileName}" precisa ser PDF ou imagem.`);
    }

    const isLegalPdf = bucket === "process-documents" && /\b(?:application\/pdf)\b/i.test(mimeType) &&
      /^legislation\//.test(folder);
    const maxFileSize = isLegalPdf ? 100 * 1024 * 1024 : 30 * 1024 * 1024;
    if (item.file.size > maxFileSize) {
      throw new Error(`O arquivo "${item.fileName}" excede o limite de ${isLegalPdf ? "100" : "30"} MB.`);
    }

    const uploaded = await uploadFileToStorage({
      bucket,
      tenantId: savedTenantId,
      userId: session.id,
      file: item.file,
      folder,
    });

    // Branding municipal não depende de domínio público nem de URL assinada
    // temporária. A rota estável lê o objeto privado do R2 pelo object key.
    const previewUrl =
      uploaded.publicUrl ||
      (bucket === "institutional-branding"
        ? getMunicipalityLogoOpenUrl(uploaded.path)
        : getLegislationOpenUrl(`r2:${uploaded.path}`));

    const savedItem: UploadedFileItem = {
      ...item,
      previewUrl,
      persistentRef: bucket === "process-documents"
        ? `r2:${uploaded.path}`
        : uploaded.publicUrl || `r2:${uploaded.path}`,
      storagePath: uploaded.path,
      file: undefined,
      fileSizeBytes: item.fileSizeBytes ?? item.file.size,
    };
    if (bucket === "process-documents") {
      stagedLegalUploadsRef.current.set(item.file, savedItem);
    }
    return [savedItem];
  };

  const handleSaveInstitutionalAssets = async (kind: "branding" | "legislation") => {
    if (institutionalAssetsSaving) return;

    setInstitutionalAssetsSaving(true);
    setInstitutionalAssetsStatus("");

    try {
      const savedTenantId = resolveValidScopeId(
        selectedTenantId || scopeId || session.tenantId,
      );

      if (!savedTenantId) {
        throw new Error("Selecione uma Prefeitura válida antes de salvar os arquivos institucionais.");
      }
      if (kind === "legislation") {
        if (!canManageLegislation || savedTenantId !== session.tenantId) {
          throw new Error("Somente o administrador desta Prefeitura pode cadastrar sua legislação.");
        }
        if (!hasBackendEnv) {
          throw new Error("O banco de homologação não está conectado. Não é possível publicar leis apenas no navegador.");
        }
        // Preflight before the first PDF: a missing/mismatched DB migration
        // must never leave a misleading partially uploaded legal batch.
        await assertUrbanLegislationWriteAccess(savedTenantId);
      }

      const nextBrasaoFiles = kind === "branding" ? await uploadInstitutionalAssetList(
        brasaoFiles, "branding/brasao", savedTenantId,
      ) : brasaoFiles;

      const nextBandeiraFiles = kind === "branding" ? await uploadInstitutionalAssetList(
        bandeiraFiles, "branding/bandeira", savedTenantId,
      ) : bandeiraFiles;

      const nextHeroFiles = kind === "branding" ? await uploadInstitutionalAssetList(
        heroFiles, "branding/portal", savedTenantId,
      ) : heroFiles;

      const nextPlanoDiretorFiles = kind === "legislation" ? await uploadInstitutionalAssetList(
        planoDiretorFiles, "legislation/plano-diretor", savedTenantId, "process-documents",
      ) : planoDiretorFiles;

      const nextUsoSoloFiles = kind === "legislation" ? await uploadInstitutionalAssetList(
        usoSoloFiles, "legislation/uso-solo", savedTenantId, "process-documents",
      ) : usoSoloFiles;

      const nextZoneamentoFiles = kind === "legislation" ? await uploadInstitutionalAssetList(
        zoneamentoFiles, "legislation/zoneamento", savedTenantId, "process-documents",
      ) : zoneamentoFiles;

      const nextLeisFiles = kind === "legislation" ? await uploadInstitutionalAssetList(
        leisFiles, "legislation/leis-complementares", savedTenantId, "process-documents",
      ) : leisFiles;

      const baseSettings =
        buildTenantSettingsFromMunicipality(
          selectedMunicipality,
          selectedMunicipalityBranding,
          selectedMunicipalitySettings,
          getInstitutionSettingsRef.current(savedTenantId),
        ) ?? getInstitutionSettingsRef.current(savedTenantId);

      if (!baseSettings) {
        throw new Error("Não foi possível carregar as configurações oficiais desta Prefeitura.");
      }

      const nextSettings: TenantSettings = {
        ...baseSettings,
        tenantId: savedTenantId,
        ...(kind === "branding" ? {
          brasaoUrl: nextBrasaoFiles[0]?.persistentRef ??
            (nextBrasaoFiles[0]?.storagePath && nextBrasaoFiles[0].storagePath !== "remote"
              ? `r2:${nextBrasaoFiles[0].storagePath}` : nextBrasaoFiles[0]?.previewUrl) ?? "",
          bandeiraUrl: nextBandeiraFiles[0]?.persistentRef ?? nextBandeiraFiles[0]?.previewUrl ?? "",
          imagemHeroUrl: nextHeroFiles[0]?.persistentRef ?? nextHeroFiles[0]?.previewUrl ?? "",
        } : {}),
        ...(kind === "legislation" ? {
          planoDiretorArquivoNome: nextPlanoDiretorFiles[0]?.fileName ?? "",
          planoDiretorArquivoUrl: nextPlanoDiretorFiles[0]?.persistentRef ?? nextPlanoDiretorFiles[0]?.previewUrl ?? "",
          usoSoloArquivoNome: nextUsoSoloFiles[0]?.fileName ?? "",
          usoSoloArquivoUrl: nextUsoSoloFiles[0]?.persistentRef ?? nextUsoSoloFiles[0]?.previewUrl ?? "",
          zoneamentoArquivoNome: nextZoneamentoFiles[0]?.fileName ?? "",
          zoneamentoArquivoUrl: nextZoneamentoFiles[0]?.persistentRef ?? nextZoneamentoFiles[0]?.previewUrl ?? "",
          leisArquivoNome: nextLeisFiles[0]?.fileName ?? "",
          leisArquivoUrl: nextLeisFiles[0]?.persistentRef ?? nextLeisFiles[0]?.previewUrl ?? "",
        } : {}),
      };

      // Legal attachments update ONLY their own JSONB keys, transactionally,
      // and are audited by Neon. Never resave the entire municipal configuration
      // (banking, fee rules, institution fields) from a potentially stale snapshot.
      const legalChanges: MunicipalLegacyLegalAssetChange[] = kind === "legislation"
        ? ([
            { slot: "plano_diretor" as const, selected: planoDiretorFiles,
              uploaded: nextPlanoDiretorFiles, oldName: baseSettings.planoDiretorArquivoNome,
              oldRef: baseSettings.planoDiretorArquivoUrl },
            { slot: "uso_solo" as const, selected: usoSoloFiles,
              uploaded: nextUsoSoloFiles, oldName: baseSettings.usoSoloArquivoNome,
              oldRef: baseSettings.usoSoloArquivoUrl },
            { slot: "zoneamento" as const, selected: zoneamentoFiles,
              uploaded: nextZoneamentoFiles, oldName: baseSettings.zoneamentoArquivoNome,
              oldRef: baseSettings.zoneamentoArquivoUrl },
            { slot: "leis_complementares" as const, selected: leisFiles,
              uploaded: nextLeisFiles, oldName: baseSettings.leisArquivoNome,
              oldRef: baseSettings.leisArquivoUrl },
          ]).filter(({ selected, oldName, oldRef }) =>
            Boolean(selected[0]?.file) ||
            (selected.length === 0 && Boolean(oldName || oldRef)),
          ).map(({ slot, uploaded }) => ({
            slot, fileName: uploaded[0]?.fileName || "",
            fileRef: uploaded[0]?.persistentRef || "",
          }))
        : [];
      if (kind === "legislation" && legalChanges.length === 0) {
        setInstitutionalAssetsStatus("Nenhuma alteração selecionada. Os documentos oficiais existentes continuam preservados.");
        return;
      }

      if (hasBackendEnv) {
        await withTimeout(
          kind === "legislation"
            ? saveMunicipalLegacyLegalAssets(savedTenantId, legalChanges, crypto.randomUUID()).then(() => undefined)
            : saveRemoteInstitutionSettings(nextSettings, {
                skipMunicipalityUpdate: true,
              }),
          "Tempo limite ao salvar os arquivos institucionais no banco oficial.",
        );
      }

      saveInstitutionSettings(nextSettings, { skipRemoteSync: hasBackendEnv });

      if (hasBackendEnv) {
        await bootstrap.refreshMunicipalityBundle(savedTenantId);
      }

      if (kind === "legislation") {
        stagedLegalUploadsRef.current.clear();
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("sigapro-municipality-settings-updated", {
            detail: { municipalityId: savedTenantId },
          }),
        );
      }

      setBrasaoFiles(nextBrasaoFiles);
      setBandeiraFiles(nextBandeiraFiles);
      setHeroFiles(nextHeroFiles);
      setPlanoDiretorFiles(nextPlanoDiretorFiles);
      setUsoSoloFiles(nextUsoSoloFiles);
      setZoneamentoFiles(nextZoneamentoFiles);
      setLeisFiles(nextLeisFiles);

      setInstitutionalAssetsStatus(
        kind === "branding"
          ? "Identidade visual salva com sucesso, sem alterar os documentos jurídicos."
          : "Documentos legais salvos com sucesso, sem alterar os logos da Prefeitura.",
      );;
    } catch (error) {
      setInstitutionalAssetsStatus(
        (error instanceof Error
          ? error.message
          : "Não foi possível salvar os arquivos institucionais.") +
          (kind === "legislation" ? " Confira no acervo antes de reenviar: uma tentativa interrompida não confirma o vínculo do documento no banco." : ""),
      );
    } finally {
      setInstitutionalAssetsSaving(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setStatus("");

    const normalizedSubdomain = normalizeSubdomainInput(
      tenantForm.subdomain || tenantForm.name || tenantForm.city,
    );
    let normalizedPixKeyForSave = settingsForm.chavePix.trim();
    if (!tenantForm.name.trim()) {
      setStatus("Informe o nome institucional antes de salvar.");
      return;
    }
    if (activeSettingsView === "institutional" && (!tenantForm.city.trim() || !/^[A-Za-z]{2}$/.test(tenantForm.state.trim()))) {
      setStatus("Informe a cidade e uma UF válida antes de salvar os dados institucionais.");
      return;
    }
    if (activeSettingsView === "institutional" && settingsForm.cep && settingsForm.cep.replace(/\D/g, "").length !== 8) {
      setStatus("Confira o CEP: ele deve conter 8 dígitos.");
      return;
    }
    if (!normalizedSubdomain) {
      setStatus("Informe um subdomínio válido (somente o nome, sem .sigapromunicipal.com.br).");
      return;
    }
    if (activeSettingsView === "collection") {
      if (!settingsForm.beneficiarioArrecadacao.trim()) {
        setStatus("Informe o beneficiário oficial da arrecadação.");
        return;
      }
      if (settingsForm.pixEnabled && !settingsForm.chavePix.trim()) {
        setStatus("Informe a chave PIX ou desative o PIX para esta Prefeitura.");
        return;
      }
      if (settingsForm.pixEnabled && !settingsForm.pixMerchantCity.trim()) {
        setStatus("Informe a cidade do recebedor usada no QR Code PIX.");
        return;
      }
      if (settingsForm.pixEnabled) {
        const pixValidation = validateMunicipalPixKey(
          settingsForm.chavePix,
          settingsForm.pixKeyType,
        );
        if (!pixValidation.valid) {
          setStatus(pixValidation.message);
          return;
        }
        normalizedPixKeyForSave = pixValidation.normalized;
        if (pixValidation.normalized !== settingsForm.chavePix) {
          setSettingsField("chavePix", pixValidation.normalized);
        }
      }
      if (settingsForm.bankCode && !/^\d{3}$/.test(settingsForm.bankCode.trim())) {
        setStatus("O código COMPE do banco deve conter exatamente 3 dígitos.");
        return;
      }
      if (settingsForm.bankCollectionMode !== "manual" && (!settingsForm.bankCode.trim() || !settingsForm.bankName.trim())) {
        setStatus("Informe o código e o nome do banco arrecadador para usar convênio ou API bancária.");
        return;
      }
      if (settingsForm.bankCollectionMode === "agreement" && !settingsForm.bankAgreementCode.trim()) {
        setStatus("Informe o número do convênio de arrecadação fornecido pelo banco.");
        return;
      }
    }
    if (tenantForm.subdomain !== normalizedSubdomain) {
      setTenantField("subdomain", normalizedSubdomain);
    }

    const remoteTenantId = resolveValidScopeId(selectedTenantId || scopeId || session.tenantId);
    if (hasBackendEnv && !remoteTenantId) {
      setStatus("Selecione uma Prefeitura existente antes de atualizar os dados institucionais.");
      return;
    }
    const savedTenantId = remoteTenantId ?? ensureSelectedTenant(normalizedSubdomain).id;
    const logoUrl = logoFiles[0]?.previewUrl ?? settings?.logoUrl ?? "";

    const nextSettings = updateInstitutionBranding({
      tenantId: savedTenantId,
      ...settings,
      ...settingsForm,
      chavePix: normalizedPixKeyForSave,
      logoUrl,
      brasaoUrl: brasaoFiles[0]?.persistentRef ?? brasaoFiles[0]?.previewUrl ?? "",
      bandeiraUrl: bandeiraFiles[0]?.persistentRef ?? bandeiraFiles[0]?.previewUrl ?? "",
      imagemHeroUrl: heroFiles[0]?.persistentRef ?? heroFiles[0]?.previewUrl ?? "",
      planoDiretorArquivoNome: planoDiretorFiles[0]?.fileName ?? "",
      planoDiretorArquivoUrl: planoDiretorFiles[0]?.persistentRef ?? planoDiretorFiles[0]?.previewUrl ?? "",
      usoSoloArquivoNome: usoSoloFiles[0]?.fileName ?? "",
      usoSoloArquivoUrl: usoSoloFiles[0]?.persistentRef ?? usoSoloFiles[0]?.previewUrl ?? "",
      zoneamentoArquivoNome: zoneamentoFiles[0]?.fileName ?? "",
      zoneamentoArquivoUrl: zoneamentoFiles[0]?.persistentRef ?? zoneamentoFiles[0]?.previewUrl ?? "",
      leisArquivoNome: leisFiles[0]?.fileName ?? "",
      leisArquivoUrl: leisFiles[0]?.persistentRef ?? leisFiles[0]?.previewUrl ?? "",
      logoScale: headerBranding.logoScale,
      logoOffsetX: headerBranding.logoOffsetX,
      logoOffsetY: headerBranding.logoOffsetY,
      headerLogoScale: headerBranding.logoScale,
      headerLogoOffsetX: headerBranding.logoOffsetX,
      headerLogoOffsetY: headerBranding.logoOffsetY,
      footerLogoScale: footerBranding.logoScale,
      footerLogoOffsetX: footerBranding.logoOffsetX,
      footerLogoOffsetY: footerBranding.logoOffsetY,
      logoAlt: settings?.logoAlt ?? "",
      logoUpdatedAt: settings?.logoUpdatedAt ?? "",
      logoUpdatedBy: settings?.logoUpdatedBy ?? "",
      logoFrameMode: headerBranding.logoFrameMode,
      logoFitMode: headerBranding.logoFitMode,
      headerLogoFrameMode: headerBranding.logoFrameMode,
      headerLogoFitMode: headerBranding.logoFitMode,
      footerLogoFrameMode: footerBranding.logoFrameMode,
      footerLogoFitMode: footerBranding.logoFitMode,
    }, {
      tenantId: savedTenantId,
      logoUrl,
      logoScale: headerBranding.logoScale,
      logoOffsetX: headerBranding.logoOffsetX,
      logoOffsetY: headerBranding.logoOffsetY,
      logoAlt: tenantForm.name ? `Logo institucional de ${tenantForm.name}` : headerBranding.logoAlt,
      logoUpdatedAt: settings?.logoUpdatedAt ?? "",
      logoUpdatedBy: settings?.logoUpdatedBy ?? "",
      logoFrameMode: headerBranding.logoFrameMode,
      logoFitMode: headerBranding.logoFitMode,
    }, "header");

    try {
      if (hasBackendEnv) {
        const sanitizePersistedUrl = (value?: string) =>
          publicBase && value && value.startsWith(publicBase) ? value : "";
        const nextSettingsForSave = {
          ...nextSettings,
          headerLogoUrl: sanitizePersistedUrl(nextSettings.headerLogoUrl),
          footerLogoUrl: sanitizePersistedUrl(nextSettings.footerLogoUrl),
        } as typeof nextSettings;
        const remoteSaveOptions: Parameters<typeof saveRemoteInstitutionSettings>[1] = activeSettingsView === "institutional"
          ? { municipalityCity: tenantForm.city, municipalityState: tenantForm.state, municipalityFields: ["phone", "address", "secretariat"], skipMunicipalityBranding: true }
          : activeSettingsView === "communication"
            ? { municipalityFields: ["email", "site"], skipMunicipalityBranding: true }
            : activeSettingsView === "team"
              ? { municipalityFields: ["secretariat"], skipMunicipalityBranding: true }
              : { skipMunicipalityUpdate: true, skipMunicipalityBranding: true };
        await withTimeout(
          saveRemoteInstitutionSettings(nextSettingsForSave, remoteSaveOptions),
          "Tempo limite ao salvar o branding institucional. Verifique a conexão com o banco oficial.",
        );
      }

      if (hasBackendEnv) {
        upsertInstitution({
          institutionId: savedTenantId,
          name: tenantForm.name,
          city: tenantForm.city,
          state: tenantForm.state,
          status: (isPlatformContractAdmin ? tenantForm.status : (tenant?.status ?? tenantForm.status)) as "ativo" | "implantacao" | "suspenso",
          plan: isPlatformContractAdmin ? tenantForm.plan : (tenant?.plan ?? tenantForm.plan),
          subdomain: normalizedSubdomain,
          primaryColor: tenantForm.primaryColor,
          accentColor: tenantForm.accentColor,
        }, { remoteConfirmed: true });
      }
      saveInstitutionSettings(nextSettings, { skipRemoteSync: hasBackendEnv });
      setSelectedTenantId(savedTenantId);
      setStatus("Configurações da prefeitura salvas com sucesso.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Falha ao salvar a prefeitura.");
    }
  };

  const savePreferences = (next: typeof preferences) => {
    setPreferences(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(`sigapro-user-preferences:${session.id}`, JSON.stringify(next));
    }
    setAccountStatus("Preferências atualizadas com sucesso.");
  };

  const accountSettingsSection = (
    <SectionCard
      title="Preferências da conta"
      description="Centralize alertas, painel inicial e ajustes de experiência."
      icon={ShieldPlus}
      contentClassName="space-y-4"
    >
        <div className="mb-4 grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <p className="sig-label">Painel inicial</p>
            <p className="sig-fit-title sig-value mt-2" title={preferences.dashboardStart}>
              {preferences.dashboardStart === "protocolos" ? "Protocolos e processos" : "Resumo geral"}
            </p>
            <p className="sig-field-help mt-1">Define a prioridade de abertura do sistema.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <p className="sig-label">Densidade da interface</p>
            <p className="sig-value mt-2">{preferences.layoutDensity === "compacta" ? "Compacta" : "Confortável"}</p>
            <p className="sig-field-help mt-1">Ajuste visual sem alterar o conteúdo institucional.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <p className="sig-label">Canal de notificação</p>
            <p className="sig-value mt-2">{preferences.receiveEmailAlerts ? "E-mail e sistema" : "Somente sistema"}</p>
            <p className="sig-field-help mt-1">Controle de avisos sobre protocolos, exigências e pagamentos.</p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
              <div className="mb-3 flex items-center gap-2 text-slate-950">
                <Bell className="h-4 w-4" />
                <p className="text-sm text-slate-900">Notificações</p>
              </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <div>
                  <p className="text-sm text-slate-900">Aviso de protocolo</p>
                  <p className="text-sm text-slate-500">Receber alerta quando um protocolo avancar.</p>
                </div>
                <Switch checked={preferences.receiveProtocolAlerts} onCheckedChange={(checked) => savePreferences({ ...preferences, receiveProtocolAlerts: checked })} />
              </div>
              <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <div>
                  <p className="text-sm text-slate-900">Aviso de exigência</p>
                  <p className="text-sm text-slate-500">Sinaliza pendências formais e respostas abertas.</p>
                </div>
                <Switch checked={preferences.receiveRequirementAlerts} onCheckedChange={(checked) => savePreferences({ ...preferences, receiveRequirementAlerts: checked })} />
              </div>
              <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <div>
                  <p className="text-sm text-slate-900">Aviso de pagamento</p>
                  <p className="text-sm text-slate-500">Mostra novas guias e pendências financeiras.</p>
                </div>
                <Switch checked={preferences.receivePaymentAlerts} onCheckedChange={(checked) => savePreferences({ ...preferences, receivePaymentAlerts: checked })} />
              </div>
              <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <div>
                  <p className="text-sm text-slate-900">Aviso por e-mail</p>
                  <p className="text-sm text-slate-500">Replica alertas principais no e-mail cadastrado.</p>
                </div>
                <Switch checked={preferences.receiveEmailAlerts} onCheckedChange={(checked) => savePreferences({ ...preferences, receiveEmailAlerts: checked })} />
              </div>
            </div>
          </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
              <div className="mb-3 flex items-center gap-2 text-slate-950">
                <MonitorCog className="h-4 w-4" />
                <p className="text-sm text-slate-900">Preferências operacionais</p>
              </div>
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label>Painel principal</Label>
                  <Select value={preferences.dashboardStart} onValueChange={(value) => savePreferences({ ...preferences, dashboardStart: value })}>
                    <SelectTrigger className="rounded-2xl bg-white">
                      <SelectValue placeholder="Escolha a prioridade do painel" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="protocolos">Protocolos e processos</SelectItem>
                      <SelectItem value="resumo">Resumo geral</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3">
                  <div>
                    <p className="text-sm text-slate-900">Aviso de andamento</p>
                    <p className="text-sm text-slate-500">Destaca mudanças de etapa e confirmações importantes.</p>
                  </div>
                  <Switch checked={preferences.receiveProgressAlerts} onCheckedChange={(checked) => savePreferences({ ...preferences, receiveProgressAlerts: checked })} />
                </div>
              </div>
            </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <p className="sig-label">Sessão e segurança</p>
            <p className="mt-2 text-sm text-slate-900">Sessão atual protegida</p>
            <p className="mt-1 text-sm leading-6 text-slate-500">Base pronta para futuras políticas de segurança e sessão.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
            <p className="sig-label">Preferências operacionais</p>
            <p className="mt-2 text-sm text-slate-900">Atalhos e painel inicial</p>
            <p className="mt-1 text-sm leading-6 text-slate-500">Área preparada para refinamentos do painel e de atalhos.</p>
          </div>
        </div>

        {accountStatus ? <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">{accountStatus}</div> : null}
    </SectionCard>
  );

  const previewHeaderLogoUrl =
    logoRemovalRequested === "header"
      ? ""
      : firstRenderablePreviewUrl(
          draftHeaderLogoFiles[0]?.file ? draftHeaderLogoFiles[0]?.previewUrl : "",
          headerBranding.logoUrl,
          draftHeaderLogoFiles[0]?.previewUrl,
          settings?.headerLogoUrl,
          settings?.logoUrl,
          brasaoFiles[0]?.previewUrl,
          settings?.brasaoUrl,
        );

  const previewFooterLogoUrl =
    logoRemovalRequested === "footer"
      ? ""
      : firstRenderablePreviewUrl(
          draftFooterLogoFiles[0]?.file ? draftFooterLogoFiles[0]?.previewUrl : "",
          footerBranding.logoUrl,
          draftFooterLogoFiles[0]?.previewUrl,
          settings?.footerLogoUrl,
          settings?.logoUrl,
          brasaoFiles[0]?.previewUrl,
          settings?.brasaoUrl,
        );

  const previewHeaderFallbackUrl = firstRenderablePreviewUrl(
    headerBranding.fallbackLogoUrl,
    brasaoFiles[0]?.previewUrl,
    settings?.brasaoUrl,
  );
  const previewFooterFallbackUrl = firstRenderablePreviewUrl(
    footerBranding.fallbackLogoUrl,
    brasaoFiles[0]?.previewUrl,
    settings?.brasaoUrl,
  );
  // Only reuse a logo source after the actual institutional frame has decoded
  // it successfully. A persisted signed URL may be expired while the preview
  // has already recovered via its stable municipality object key.
  const [confirmedHeaderSource, setConfirmedHeaderSource] = useState<{
    scope: string; requested: string; url: string;
  } | null>(null);
  const [confirmedFooterSource, setConfirmedFooterSource] = useState<{
    scope: string; requested: string; url: string;
  } | null>(null);
  const [failedHeaderPreviewUrl, setFailedHeaderPreviewUrl] = useState("");
  const [failedFooterPreviewUrl, setFailedFooterPreviewUrl] = useState("");
  // Removing a custom logo does not remove the municipality's official crest.
  // Display the actual default crest in both preview and editor.
  const previewHeaderDisplayUrl =
    previewHeaderLogoUrl && failedHeaderPreviewUrl !== previewHeaderLogoUrl
      ? previewHeaderLogoUrl
      : previewHeaderFallbackUrl;
  const previewFooterDisplayUrl =
    previewFooterLogoUrl && failedFooterPreviewUrl !== previewFooterLogoUrl
      ? previewFooterLogoUrl
      : previewFooterFallbackUrl;

  const confirmedPreviewScope = selectedTenantId || scopeId || "";
  const previewHeaderEditorUrl = draftHeaderLogoFiles[0]?.file && logoRemovalRequested !== "header"
    ? previewHeaderDisplayUrl
    : confirmedHeaderSource?.scope === confirmedPreviewScope &&
        confirmedHeaderSource.requested === previewHeaderDisplayUrl
      ? confirmedHeaderSource.url
      : previewHeaderDisplayUrl;
  const previewFooterEditorUrl = draftFooterLogoFiles[0]?.file && logoRemovalRequested !== "footer"
    ? previewFooterDisplayUrl
    : confirmedFooterSource?.scope === confirmedPreviewScope &&
        confirmedFooterSource.requested === previewFooterDisplayUrl
      ? confirmedFooterSource.url
      : previewFooterDisplayUrl;
  const recordConfirmedHeaderSource = (url: string) => {
    setConfirmedHeaderSource((current) =>
      current?.scope === confirmedPreviewScope &&
      current.requested === previewHeaderDisplayUrl &&
      current.url === url
        ? current
        : { scope: confirmedPreviewScope, requested: previewHeaderDisplayUrl, url },
    );
  };
  const recordConfirmedFooterSource = (url: string) => {
    setConfirmedFooterSource((current) =>
      current?.scope === confirmedPreviewScope &&
      current.requested === previewFooterDisplayUrl &&
      current.url === url
        ? current
        : { scope: confirmedPreviewScope, requested: previewFooterDisplayUrl, url },
    );
  };

  useEffect(() => {
    if (failedHeaderPreviewUrl && failedHeaderPreviewUrl !== previewHeaderLogoUrl) {
      setFailedHeaderPreviewUrl("");
    }
  }, [failedHeaderPreviewUrl, previewHeaderLogoUrl]);

  useEffect(() => {
    if (failedFooterPreviewUrl && failedFooterPreviewUrl !== previewFooterLogoUrl) {
      setFailedFooterPreviewUrl("");
    }
  }, [failedFooterPreviewUrl, previewFooterLogoUrl]);

  const headerLogoStatusIsSuccess = /sucesso/i.test(headerLogoStatus);
  const footerLogoStatusIsSuccess = /sucesso/i.test(footerLogoStatus);
  const settingsTabs = [
    { id: "overview" as const, label: "Visão geral", helper: "Resumo institucional" },
    { id: "branding" as const, label: "Branding", helper: "Logo e identidade" },
    { id: "institutional" as const, label: "Dados institucionais", helper: "Prefeitura e secretaria" },
    { id: "communication" as const, label: "Comunicação", helper: "Canais e entrega" },
    { id: "protocol" as const, label: "Protocolo", helper: "Prefixos e taxas" },
    { id: "account" as const, label: "Preferências", helper: "Conta e alertas" },
  ];
  const guideSettingsCards = [
    {
      label: "Guia de protocolo",
      value: formatCurrency(settingsForm.taxaProtocolo),
      helper: "Valor fixo emitido na abertura do processo.",
      icon: ReceiptText,
    },
    {
      label: "ISS da obra",
      value: `${formatCurrency(settingsForm.taxaIssPorMetroQuadrado)} / m²`,
      helper: "Base usada no cálculo complementar por metragem.",
      icon: Calculator,
    },
    {
      label: "Guia final",
      value: formatCurrency(settingsForm.taxaAprovacaoFinal),
      helper: "Valor final de aprovação e habite-se.",
      icon: Wallet,
    },
  ];
  const protocolSimulationTotal =
    Number(settingsForm.taxaProtocolo || 0) +
    Number(settingsForm.taxaAprovacaoFinal || 0) +
    Number(((250 * Number(settingsForm.taxaIssPorMetroQuadrado || 0))).toFixed(2));
  const overviewSection = (
    <PageMainGrid className="mt-4 xl:grid-cols-12">
      <PageMainContent className="xl:col-span-8">
        <SectionCard
          title="Resumo institucional"
          description="Confira a base ativa da Prefeitura e os pontos principais da operação institucional."
          icon={Building2}
          headerClassName="gap-2 pb-3"
          contentClassName="space-y-5"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex min-h-[132px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5">
              <div>
                <p className="sig-label">Instituição</p>
                <p className="sig-fit-title mt-2 text-base font-semibold leading-6 text-slate-900">
                  {tenantForm.name || "SIGAPRO"}
                </p>
              </div>
              <p className="line-clamp-2 text-sm text-slate-500">
                {settingsForm.secretariaResponsavel || "Secretaria não informada"}
              </p>
            </div>

            <div className="flex min-h-[132px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5">
              <div>
                <p className="sig-label">Canal oficial</p>
                <p className="sig-fit-title mt-2 text-base font-semibold leading-6 text-slate-900">
                  {settingsForm.email || "E-mail não informado"}
                </p>
              </div>
              <p className="sig-fit-copy text-sm leading-6 text-slate-500">
                {settingsForm.telefone || "Telefone não informado"}
              </p>
            </div>

            <div className="flex min-h-[132px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5">
              <div>
                <p className="sig-label">Protocolo</p>
                <p className="sig-fit-title mt-2 text-base font-semibold leading-6 text-slate-900">
                  {(settingsForm.protocoloPrefixo || "SIG")} / {(settingsForm.guiaPrefixo || "DAM")}
                </p>
              </div>
              <p className="text-sm text-slate-500">Prefixos oficiais da operação.</p>
            </div>

            <div className="flex min-h-[132px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5">
              <div>
                <p className="sig-label">Portal institucional</p>
                <p className="sig-fit-title mt-2 text-sm font-semibold leading-6 text-slate-900">
                  {publicPortalLink || "Não configurado"}
                </p>
              </div>
              <p className="text-sm text-slate-500">Endereço público de atendimento.</p>
            </div>
          </div>
        </SectionCard>
      </PageMainContent>

      <PageSideContent className="space-y-4 xl:col-span-4">
        <SectionCard
          title="Acessos rápidos"
          description="Entre direto no bloco que precisa de ajuste."
          icon={Link2}
          headerClassName="gap-2 pb-3"
          contentClassName="space-y-3"
        >
          <div className="grid gap-3">
            <button type="button" onClick={() => setActiveSettingsView("branding")} className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-slate-300 hover:bg-slate-50">
              <div className="min-w-0">
                <p className="sig-fit-title text-sm font-medium leading-6 text-slate-900">Branding e identidade</p>
                <p className="sig-fit-copy text-sm leading-6 text-slate-500">Logo, ativos e paleta.</p>
              </div>
              <Palette className="ml-3 h-4 w-4 shrink-0 text-slate-500" />
            </button>

            <button type="button" onClick={() => setActiveSettingsView("institutional")} className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-slate-300 hover:bg-slate-50">
              <div className="min-w-0">
                <p className="sig-fit-title text-sm font-medium leading-6 text-slate-900">Dados institucionais</p>
                <p className="sig-fit-copy text-sm leading-6 text-slate-500">Prefeitura e base cadastral.</p>
              </div>
              <ShieldPlus className="ml-3 h-4 w-4 shrink-0 text-slate-500" />
            </button>

            <button type="button" onClick={() => setActiveSettingsView("communication")} className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-slate-300 hover:bg-slate-50">
              <div className="min-w-0">
                <p className="sig-fit-title text-sm font-medium leading-6 text-slate-900">Comunicação oficial</p>
                <p className="sig-fit-copy text-sm leading-6 text-slate-500">E-mail, site e canais.</p>
              </div>
              <Bell className="ml-3 h-4 w-4 shrink-0 text-slate-500" />
            </button>

            <button type="button" onClick={() => setActiveSettingsView("protocol")} className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-slate-300 hover:bg-slate-50">
              <div className="min-w-0">
                <p className="sig-fit-title text-sm font-medium leading-6 text-slate-900">Protocolo e prefixos</p>
                <p className="sig-fit-copy text-sm leading-6 text-slate-500">Numeração e taxas.</p>
              </div>
              <ScrollText className="ml-3 h-4 w-4 shrink-0 text-slate-500" />
            </button>
          </div>
        </SectionCard>

        <SectionCard
          title="Estado atual"
          description="Leitura rápida da configuração ativa."
          icon={Flag}
          headerClassName="gap-2 pb-3"
          contentClassName="space-y-3"
        >
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="sig-label">Status do contrato</p>
            <p className="mt-2 text-sm font-medium text-slate-900">
              {tenantForm.status === "ativo"
                ? "Ativo"
                : tenantForm.status === "suspenso"
                  ? "Suspenso"
                  : "Implantação"}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="sig-label">Plano comercial</p>
            <p className="mt-2 sig-fit-title text-sm font-medium text-slate-900">
              {tenantForm.plan || "Plano institucional"}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="sig-label">Arrecadação</p>
            <p className="mt-2 sig-fit-title text-sm font-medium text-slate-900">
              {settingsForm.beneficiarioArrecadacao || "Beneficiário não informado"}
            </p>
          </div>
        </SectionCard>
      </PageSideContent>
    </PageMainGrid>
  );
  const settingsSectionMeta =
    activeSettingsView === "communication"
      ? {
          title: "Comunicação oficial",
          description: "Concentre canais públicos, contato institucional e dados de entrega do portal.",
          icon: Bell,
        }
      : activeSettingsView === "protocol"
        ? {
            title: "Protocolo e prefixos",
            description: "Organize prefixos, numeração oficial e parâmetros financeiros do fluxo DAM.",
            icon: ScrollText,
          }
        : activeSettingsView === "collection"
          ? {
              title: "Arrecadação e banco",
              description: "Configure PIX, beneficiário, banco arrecadador e os dados do convênio usados nas guias municipais.",
              icon: Wallet,
            }
        : activeSettingsView === "team"
          ? {
              title: "Equipe responsável",
              description: "Centralize secretaria, diretoria e contatos institucionais da Prefeitura.",
              icon: ShieldPlus,
            }
          : activeSettingsView === "advanced"
            ? {
                title: "Parâmetros avançados",
                description: "Mantenha base regulatória, regras locais e parâmetros complementares.",
                icon: Landmark,
              }
            : {
                title: "Dados institucionais",
                description: "Mantenha Prefeitura, Secretaria e base cadastral em um bloco mais objetivo.",
                icon: ShieldPlus,
              };

  const legalArchiveWorkspace = (
    <div className="min-w-0 space-y-5" data-legal-management-workspace="true">
      {selectedTenantId ? (
        <UrbanLegislationContinuityPanel
          municipalityId={selectedTenantId}
          legacyFiles={[
            ...planoDiretorFiles.map((file) => ({ label: "Plano Diretor", name: file.fileName, stored: Boolean(file.persistentRef || file.storagePath) })),
            ...usoSoloFiles.map((file) => ({ label: "Uso e ocupação", name: file.fileName, stored: Boolean(file.persistentRef || file.storagePath) })),
            ...zoneamentoFiles.map((file) => ({ label: "Zoneamento", name: file.fileName, stored: Boolean(file.persistentRef || file.storagePath) })),
            ...leisFiles.map((file) => ({ label: "Leis complementares (legado)", name: file.fileName, stored: Boolean(file.persistentRef || file.storagePath) })),
          ].filter((file) => file.stored && file.name).map(({ label, name }) => ({ label, name }))}
        />
      ) : null}
      {selectedTenantId ? (
        <UrbanLegislationRegistryPanel municipalityId={selectedTenantId} />
      ) : null}
      <div id="sigapro-legal-archive-upload" data-legal-archive="true"
        className="scroll-mt-24 min-w-0 overflow-hidden rounded-[28px] border border-sky-200 bg-[linear-gradient(180deg,#f9fcff_0%,#f2f8ff_100%)] p-4 shadow-[0_16px_38px_rgba(14,165,233,0.07)] dark:border-slate-700 dark:bg-slate-900 md:p-5">
                <div className="mb-4 flex flex-col gap-3 border-b border-sky-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <ScrollText className="h-4 w-4 text-sky-700" />
                      <p className="text-sm font-bold text-slate-950 dark:text-white">Arquivos institucionais existentes (legado)</p>
                    </div>
                    <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-600 dark:text-slate-200">
                      Estes quatro campos mantêm os PDFs institucionais já utilizados pela Prefeitura e alimentam
                      as consultas antigas do módulo Legislação. Cada campo armazena somente um PDF,
                      inclusive o campo legado de Leis Complementares. Um PDF só com os quadros não substitui a lei que os instituiu:
                      cadastre a LC 379/2009 e cada Quadro oficial como documentos vinculados no acervo individual,
                      com suas alterações e vigência conferidas. Para acrescentar quantas leis,
                      decretos e anexos forem necessários, use o cadastro individual destacado acima.
                      Os arquivos anteriores não são excluídos do armazenamento por este formulário; o vínculo exibido
                      no cadastro legado é atualizado. Para histórico auditável de versões, use o acervo individual.
                      Minutas e propostas não são normas vigentes.
                    </p>
                  </div>
                  <span className="w-fit rounded-full border border-sky-200 bg-white px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-sky-700">
                    Legislação
                  </span>
                </div>

                <p data-legal-upload-permission="true"
                  className="mb-4 min-w-0 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-semibold leading-5 text-slate-900 dark:border-sky-700 dark:bg-slate-950 dark:text-slate-100">
                  {canManageLegislation
                    ? "Admin da Prefeitura: cadastre os PDFs oficiais do seu município. Para novas leis, decretos e alterações, use o acervo individual acima e preserve as versões históricas."
                    : "Somente consulta: o cadastro e a atualização da legislação são responsabilidade do administrador da própria Prefeitura."}
                </p>
                <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2">
                  <FileDropZone
                    title="Plano Diretor"
                    description="PDF oficial do Plano Diretor municipal."
                    accept="application/pdf,.pdf"
                    multiple={false}
                    allowPreview
                    previewInitiallyCollapsed
                    appearance="legal"
                    busy={institutionalAssetsSaving}
                    disabled={!canManageLegislation}
                    readOnly={!canManageLegislation}
                    savedLabel="Salvo no armazenamento oficial"
                    files={planoDiretorFiles}
                    onFilesSelected={setPlanoDiretorFiles}
                  />
                  <FileDropZone
                    title="Lei de Uso e Ocupação do Solo"
                    description="PDF oficial da lei de uso, ocupação e parâmetros urbanísticos."
                    accept="application/pdf,.pdf"
                    multiple={false}
                    allowPreview
                    previewInitiallyCollapsed
                    appearance="legal"
                    busy={institutionalAssetsSaving}
                    disabled={!canManageLegislation}
                    readOnly={!canManageLegislation}
                    savedLabel="Salvo no armazenamento oficial"
                    files={usoSoloFiles}
                    onFilesSelected={setUsoSoloFiles}
                  />
                  <FileDropZone
                    title="Zoneamento"
                    description="PDF oficial e específico do zoneamento municipal, separado da Lei de Uso e Ocupação do Solo."
                    accept="application/pdf,.pdf"
                    multiple={false}
                    allowPreview
                    previewInitiallyCollapsed
                    appearance="legal"
                    busy={institutionalAssetsSaving}
                    disabled={!canManageLegislation}
                    readOnly={!canManageLegislation}
                    savedLabel="Salvo no armazenamento oficial"
                    files={zoneamentoFiles}
                    onFilesSelected={setZoneamentoFiles}
                  />
                  <FileDropZone
                    title="Leis complementares — arquivo único legado"
                    description="Compatibilidade com o cadastro antigo (1 PDF). Cadastre novas leis, decretos e anexos separadamente no acervo individual acima."
                    accept="application/pdf,.pdf"
                    multiple={false}
                    allowPreview
                    previewInitiallyCollapsed
                    appearance="legal"
                    busy={institutionalAssetsSaving}
                    disabled={!canManageLegislation}
                    readOnly={!canManageLegislation}
                    savedLabel="Salvo no armazenamento oficial"
                    files={leisFiles}
                    onFilesSelected={setLeisFiles}
                  />
                </div>

                <div className="mt-5 flex flex-col gap-3 rounded-[22px] border border-sky-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-950 dark:text-white">Salvar documentos jurídicos</p>
                    <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-200">
                      {canManageLegislation
                        ? "O SIGAPRO envia os arquivos ao armazenamento oficial e grava os vínculos no banco da Prefeitura. Salve somente arquivos escolhidos nesta sessão; os PDFs existentes são preservados."
                        : "Somente consulta. O administrador da Prefeitura cadastra os documentos; o Master acompanha o acervo."}
                    </p>
                    {institutionalAssetsStatus ? (
                      <p
                        role="status"
                        className={`mt-2 text-xs font-semibold leading-5 ${
                          institutionalAssetsStatus.toLocaleLowerCase("pt-BR").includes("sucesso")
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {institutionalAssetsStatus}
                      </p>
                    ) : null}
                  </div>
                  {canManageLegislation ? (
                    <Button
                      type="button"
                      className="sig-force-dark-action h-11 shrink-0 rounded-2xl bg-slate-950 px-5 !text-white hover:bg-slate-900"
                      onClick={() => void handleSaveInstitutionalAssets("legislation")}
                      disabled={institutionalAssetsSaving}
                    >
                      {institutionalAssetsSaving ? "Salvando arquivos..." : "Salvar arquivos oficiais"}
                    </Button>
                  ) : (
                    <span className="min-w-0 rounded-full border border-sky-200 bg-sky-50 px-4 py-2 text-xs font-bold text-sky-900 dark:border-sky-700 dark:bg-slate-800 dark:text-white">
                      Consulta autorizada — edição pela Prefeitura
                    </span>
                  )}
                </div>
              </div>
              {selectedTenantId ? (
                <MunicipalUrbanRulesSettings municipalityId={selectedTenantId} canEdit={canManageLegislation}
                      documentFiles={{
                        usoSolo: settings?.usoSoloArquivoNome || "",
                        zoneamento: settings?.zoneamentoArquivoNome || "",
                        planoDiretor: settings?.planoDiretorArquivoNome || "",
                        leisComplementares: settings?.leisArquivoNome || "",
                      }} documentRef={settings?.usoSoloArquivoUrl || ""} />
              ) : null}
    </div>
  );

  if (legislationWorkspace) {
    return (
      <PortalFrame eyebrow="Cadastro e Gestão" title="Gestão de leis e parâmetros">
        <PageShell className="min-w-0">
          <section aria-label="Gerenciar o acervo legal da Prefeitura" data-urban-legislation-dedicated-page="true"
            className="min-w-0 space-y-4">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[20px] border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-700 dark:bg-slate-900 md:px-5">
              <p className="min-w-0 break-words text-xs font-semibold leading-5 text-slate-600 dark:text-slate-200">
                Acervo legal oficial <span aria-hidden="true" className="px-1 text-slate-400">•</span>
                PDFs, histórico, versões e parâmetros urbanísticos
              </p>
              <Button type="button" variant="outline"
                className="min-h-10 max-w-full shrink-0 rounded-xl border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-white"
                onClick={() => navigate("/configuracoes")}>
                Voltar ao Cadastro e Gestão
              </Button>
            </div>
            {isMasterRole && !session.tenantId ? (
              <div className="min-w-0 rounded-[18px] border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <div className="min-w-0 max-w-xl">
                  <Label className="text-slate-800 dark:text-slate-100">Prefeitura a consultar</Label>
                  <Select value={selectedTenantId} onValueChange={setSelectedTenantId}>
                    <SelectTrigger className="mt-1 min-h-11 min-w-0 rounded-xl border-slate-300 bg-white text-slate-950 dark:border-slate-600 dark:bg-slate-950 dark:text-white">
                      <SelectValue placeholder="Selecione uma Prefeitura" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableInstitutions.map((item) => (
                        <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : null}
            {selectedTenantId ? legalArchiveWorkspace : (
              <div role="status" className="min-w-0 rounded-[18px] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                Selecione uma Prefeitura para conferir a legislação.
              </div>
            )}
          </section>
        </PageShell>
      </PortalFrame>
    );
  }

  return (
    <PortalFrame eyebrow="Configurações institucionais" title="Branding, dados institucionais e preferências">
      <PageShell>
      <PageHeader
        eyebrow="Identidade visual"
        title="Identidade e operação institucional"
        description="Organize identidade visual, contatos oficiais, prefixos e preferências da Prefeitura."
        icon={MonitorCog}
        className="rounded-[30px] p-5 md:p-6 lg:p-7"
      />
      <PageStatsRow>
        <StatCard label="Instituição ativa" value={tenantForm.name || "SIGAPRO"} description="Base institucional vinculada" icon={Building2} tone="default" valueClassName="max-w-[24ch] sig-fit-title text-[17px] font-semibold leading-tight text-slate-900" />
        <StatCard label="Secretaria" value={settingsForm.secretariaResponsavel || "Não informada"} description="Exibição principal do cabeçalho" icon={Flag} tone="default" valueClassName="max-w-[22ch] sig-fit-title text-[17px] font-semibold leading-tight text-slate-900" />
        <StatCard label="Prefixo do protocolo" value={settingsForm.protocoloPrefixo || "SIG"} description="Numeração oficial ativa" icon={ScrollText} tone="default" valueClassName="max-w-[18ch] sig-fit-title text-[17px] font-semibold leading-tight text-slate-900" />
        <StatCard label="Canal institucional" value={settingsForm.email || "Não informado"} description="Contato público principal" icon={Bell} tone="default" valueClassName="max-w-[22ch] sig-fit-title text-[17px] font-semibold leading-tight text-slate-900" />
      </PageStatsRow>
      <InternalTabs
        items={[
          { value: "overview", label: "Visão geral", helper: "Resumo institucional" },
          { value: "branding", label: "Identidade visual", helper: "Logo e identidade" },
          { value: "institutional", label: "Dados institucionais", helper: "Prefeitura e cadastro" },
          { value: "communication", label: "Comunicação oficial", helper: "Canais e contato público" },
          { value: "protocol", label: "Protocolo e prefixos", helper: "Numeração e DAM" },
          { value: "team", label: "Equipe responsável", helper: "Secretaria e diretoria" },
          { value: "account", label: "Preferências", helper: "Conta e alertas" },
          { value: "advanced", label: "Parâmetros avançados", helper: "Regras e base local" },
          { value: "storage", label: "Dados e armazenamento", helper: "Nuvem ou servidor da Prefeitura" },
          ...(session.role === "prefeitura_admin" && canManageTenantSettings ? [{ value: "certificates", label: "Assinaturas digitais", helper: "GOV.BR e ICP-Brasil" }] : []),
        ]}
        value={activeSettingsView}
        onChange={(value) => setActiveSettingsView(value as typeof activeSettingsView)}
      />
      {activeSettingsView === "overview" ? overviewSection : null}
      {activeSettingsView === "certificates" && session.role === "prefeitura_admin" && canManageTenantSettings ? (
        <MunicipalCertificateReadiness municipalityId={String(selectedTenantId || scopeId || session.tenantId || "")} municipalityName={tenantForm.name || municipality?.name || ""} />
      ) : null}
      {canManageTenantSettings && activeSettingsView === "storage" ? (
        <PageMainGrid className="mt-4 grid-cols-1 xl:grid-cols-1">
          <PageMainContent className="w-full">
            {(selectedTenantId || scopeId || session.tenantId) ? (
              <MunicipalStorageSettings
                municipalityId={(selectedTenantId || scopeId || session.tenantId) as string}
                municipalityName={activeInstitution?.name || municipality?.name || ""}
              />
            ) : (
              <SectionCard
                title="Dados e armazenamento"
                description="Selecione uma Prefeitura antes de configurar o repositório oficial."
                icon={ShieldPlus}
              >
                <p className="text-sm text-slate-600">
                  O vínculo de armazenamento é sempre individual por Prefeitura.
                </p>
              </SectionCard>
            )}
          </PageMainContent>
        </PageMainGrid>
      ) : null}
      {canManageTenantSettings && (activeSettingsView === "branding" || activeSettingsView === "institutional" || activeSettingsView === "communication" || activeSettingsView === "protocol" || activeSettingsView === "collection" || activeSettingsView === "team" || activeSettingsView === "advanced") ? <PageMainGrid className="mt-4 grid-cols-1 xl:grid-cols-1">
        {activeSettingsView === "branding" ? <PageMainContent className="w-full">
        <SectionCard title="Identidade visual" description="Organize prefeitura, paleta e ativos institucionais com leitura objetiva." icon={Building2} contentClassName="space-y-5" headerClassName="gap-2 pb-3">
            {session.tenantId === null ? (
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label>Selecionar prefeitura</Label>
                  <Select value={selectedTenantId} onValueChange={setSelectedTenantId}>
                    <SelectTrigger className="h-12 rounded-2xl">
                      <SelectValue placeholder="Escolha a prefeitura" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableInstitutions.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  onClick={() => {
                    setSelectedTenantId("");
                    setTenantForm({
                      name: "",
                      city: "",
                      state: "SP",
                      status: "implantacao",
                      plan: "Plano institucional",
                      subdomain: "",
                      primaryColor: "#0f3557",
                      accentColor: "#178f78",
                    });
                    setSettingsForm({
                      cnpj: "",
                      cep: "",
                      endereco: "",
                      telefone: "",
                      email: "",
                      site: "",
                      secretariaResponsavel: "",
                      secretariaTelefone: "",
                      secretariaEmail: "",
                      diretoriaResponsavel: "",
                      diretoriaTelefone: "",
                      diretoriaEmail: "",
                      protocoloSecretaria: "Secretaria de Administração",
                      protocoloDiretoria: "Diretoria de Protocolo",
                      analiseSecretaria: "Secretaria de Urbanismo",
                      analiseDiretoria: "Diretoria de Urbanismo",
                      financeiroSecretaria: "Secretaria de Finanças",
                      financeiroDiretoria: "Diretoria Financeira",
                      acessoExternoSecretaria: "Secretaria de Urbanismo",
                      acessoExternoDiretoria: "Diretoria de Atendimento e Aprovação",
                      footerContactSource: "diretoria",
                      horarioAtendimento: "",
                      resumoPlanoDiretor: "",
                      resumoUsoSolo: "",
                      leisComplementares: "",
                      linkPortalCliente: "",
                      protocoloPrefixo: "",
                      guiaPrefixo: "",
                      chavePix: "",
                      beneficiarioArrecadacao: "",
                      pixEnabled: true,
                      pixKeyType: "cnpj",
                      pixMerchantCity: "",
                      bankCode: "",
                      bankName: "",
                      bankAgency: "",
                      bankAgencyDigit: "",
                      bankAccount: "",
                      bankAccountDigit: "",
                      bankBeneficiaryDocument: "",
                      bankCollectionMode: "manual",
                      bankAgreementCode: "",
                      bankWallet: "",
                      bankInstructions: "",
                      paymentProvider: "mercado_pago",
                      paymentProviderEnvironment: "test",
                      paymentAuthenticationMode: "automatic",
                      taxaProtocolo: 35.24,
                      taxaIssPorMetroQuadrado: 0,
                      taxaAprovacaoFinal: 0,
                      registroProfissionalObrigatorio: true,
                      logoScale: 1,
                      logoOffsetX: 0,
                      logoOffsetY: 0,
                    });
                    setLogoFiles([]);
                    setDraftLogoFiles([]);
                    setDraftHeaderLogoConfig({
                      scale: 1,
                      offsetX: 0,
                      offsetY: 0,
                    });
                    setDraftFooterLogoConfig({
                      scale: 1,
                      offsetX: 0,
                      offsetY: 0,
                    });
                    setHeaderLogoStatus("");
                    setFooterLogoStatus("");
                    setBrasaoFiles([]);
                    setBandeiraFiles([]);
                    setHeroFiles([]);
                    setPlanoDiretorFiles([]);
                    setUsoSoloFiles([]);
                    setLeisFiles([]);
                  }}
                >
                  Nova prefeitura
                </Button>
              </div>
            ) : (
              <div className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">
                Esta área está vinculada a {activeInstitution?.name ?? "prefeitura atual"}.
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Nome institucional</Label>
                <Input value={tenantForm.name} onChange={(event) => setTenantField("name", event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Cidade</Label>
                <Input value={tenantForm.city} onChange={(event) => setTenantField("city", event.target.value)} />
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Estado</Label>
                <Input value={tenantForm.state} onChange={(event) => setTenantField("state", event.target.value)} />
              </div>
              <div className="space-y-2" data-contract-status-role={isPlatformContractAdmin ? "master" : "read-only"}>
                <Label>Status do contrato</Label>
                {isPlatformContractAdmin ? (
                  <Select value={tenantForm.status} onValueChange={(value) => setTenantField("status", value)}>
                    <SelectTrigger className="h-12 rounded-2xl"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ativo">Ativo</SelectItem>
                      <SelectItem value="implantacao">Implantação</SelectItem>
                      <SelectItem value="suspenso">Suspenso</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <>
                    <div role="status" aria-label="Status do contrato somente leitura"
                      className="flex h-12 items-center rounded-2xl border border-slate-200 bg-slate-100 px-4 text-sm font-semibold text-slate-700">
                      {tenantForm.status === "ativo" ? "Ativo" : tenantForm.status === "suspenso" ? "Suspenso" : "Implantação"}
                    </div>
                    <p className="text-xs text-slate-500">Alteração exclusiva do Administrador Geral da plataforma.</p>
                  </>
                )}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Plano comercial</Label>
                <Input value={tenantForm.plan} readOnly={!isPlatformContractAdmin}
                  aria-readonly={!isPlatformContractAdmin}
                  className={!isPlatformContractAdmin ? "cursor-not-allowed bg-slate-100 text-slate-700" : undefined}
                  onChange={(event) => { if (isPlatformContractAdmin) setTenantField("plan", event.target.value); }} />
              </div>
              <div className="space-y-2">
                <Label>Link do cliente</Label>
                <Textarea
                  value={tenantForm.subdomain}
                  onChange={(event) => setTenantField("subdomain", normalizeSubdomainInput(event.target.value))}
                  placeholder="campolimpo"
                  className="min-h-[54px] resize-none text-[13px] leading-5"
                />
                <p className="text-xs text-slate-500">Use apenas o subdomínio, sem .sigapromunicipal.com.br.</p>
              </div>
            </div>

            {/* Tema do layout removido desta tela para manter o padrão institucional. */}

            {(!isMasterRole || availableInstitutions.some((item) => item.id === selectedTenantId)) ? (
            <div className="grid gap-4">
              <div data-config-brand-panel="header" className="rounded-[24px] border border-slate-200 bg-[linear-gradient(180deg,#ffffff_0%,#f6f9fc_100%)] p-5">
                <div className="flex items-center gap-2 text-slate-950">
                  <ImageIcon className="h-4 w-4" />
                  <p className="text-sm text-slate-900">Logo do cabeçalho</p>
                </div>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Ajuste o enquadramento do banner principal no frame institucional.</p>
                <div className="mt-4 grid gap-5 xl:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.1fr)]">
                  <div
                    data-institutional-header-preview="true"
                    className="sig-config-live-preview relative self-start overflow-hidden rounded-[28px] border border-white/[0.16] p-4 shadow-[0_22px_48px_rgba(15,42,68,0.20)] ring-1 ring-black/5 md:p-5"
                    style={{ background: `linear-gradient(135deg, ${tenantForm.primaryColor} 0%, ${darken(tenantForm.primaryColor, -6)} 58%, ${darken(tenantForm.primaryColor, -10)} 100%)` }}
                  >
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_12%,rgba(255,255,255,0.13),transparent_34%),linear-gradient(180deg,rgba(255,255,255,0.04),transparent_48%)]" />
                    <div className="relative">
                      <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
                        <div className="min-w-0">
                          <p data-preview-copy="muted" id="cadastro-preview-visual" className="sig-dark-preview-title text-[10px] font-semibold uppercase tracking-[0.14em] text-white/70">
                            Prévia institucional
                          </p>
                          <p data-preview-copy="strong" id="cadastro-preview-cabecalho" className="mt-1 text-[15px] font-semibold leading-5 text-white">
                            Cabeçalho da Prefeitura
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full border border-emerald-200/20 bg-emerald-300/10 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-50">
                          Prévia ao vivo
                        </span>
                      </div>

                      <div className="mt-4 flex min-h-[158px] flex-col gap-5 rounded-[22px] border border-white/10 bg-slate-950/10 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] sm:flex-row sm:items-center md:p-5">
                        <div data-municipal-logo-live-preview="header"
                          className="relative mx-auto flex min-h-[120px] shrink-0 items-center justify-center sm:mx-0">
                          <InstitutionalLogo
                            branding={{
                              ...headerBranding,
                              tenantId: confirmedPreviewScope || headerBranding.tenantId,
                              logoUrl: previewHeaderDisplayUrl,
                              fallbackLogoUrl: previewHeaderFallbackUrl || headerBranding.fallbackLogoUrl,
                              logoScale: draftHeaderLogoConfig.scale,
                              logoOffsetX: draftHeaderLogoConfig.offsetX,
                              logoOffsetY: draftHeaderLogoConfig.offsetY,
                            }}
                            fallbackLabel={tenantForm.name || "Prefeitura"}
                            variant="header"
                            contextScope="municipality"
                            className="!m-0"
                            onResolvedSource={recordConfirmedHeaderSource}
                          />
                        </div>

                        <div className="min-w-0 flex-1 py-1 text-white">
                          <p data-preview-copy="strong" id="cadastro-preview-prefeitura" className="sig-dark-preview-title text-balance break-words text-[19px] font-bold leading-[1.16] tracking-[-0.015em] text-white xl:text-[21px]">
                            {tenantForm.name || "Prefeitura"}
                          </p>
                          <p
                            data-preview-copy="muted" id="cadastro-preview-secretaria"
                            className="mt-3 max-w-[38ch] text-[13px] font-medium leading-5 text-white/[0.82]"
                          >
                            {settingsForm.secretariaResponsavel || "Secretaria responsável"}
                          </p>
                          <div className="mt-5 inline-flex max-w-full items-center gap-2 rounded-full border border-white/[0.14] bg-white/10 px-4 py-2 text-[12px] font-semibold leading-5 text-white shadow-[0_10px_24px_rgba(2,6,23,0.14)]">
                            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-300 shadow-[0_0_0_3px_rgba(110,231,183,0.12)]" />
                            <span id="cadastro-preview-usuario" className="truncate">
                              {session.name} · {session.role === "prefeitura_admin" ? "Administrador da Prefeitura" : "Usuário vinculado"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <FileDropZone
                      title="Logo do cabeçalho"
                      description="A marca completa será centralizada no card, sem recorte."
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      multiple={false}
                      allowPreview={false}
                      preparePreviewUrl
                      files={draftHeaderLogoFiles}
                      onFilesSelected={(files) => {
                        setDraftHeaderLogoFiles(files);
                        setLogoRemovalRequested(files.length ? null : "header");
                        if (files.length) {
                          setDraftHeaderLogoConfig(fullMunicipalLogoFrame());
                        }
                      }}
                    />
                    <div data-header-original-reference="true"
                      className="flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-slate-800">
                      <div className="flex h-[88px] w-[88px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-1.5">
                        {previewHeaderEditorUrl ? (
                          <img src={previewHeaderEditorUrl} alt="Brasão original completo para o cabeçalho"
                            className="block h-full w-full object-contain object-center"
                            onError={() => setFailedHeaderPreviewUrl(previewHeaderLogoUrl)} />
                        ) : <Building2 className="h-7 w-7 text-slate-400" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">Imagem original completa</p>
                        <p className="mt-1 text-xs leading-5 text-slate-600">Referência fixa sem recorte. A prévia à esquerda usa o mesmo logo do cabeçalho real.</p>
                      </div>
                    </div>
                    <ImageFrameEditor
                      imageUrl={previewHeaderEditorUrl}
                      scale={draftHeaderLogoConfig.scale}
                      offsetX={draftHeaderLogoConfig.offsetX}
                      offsetY={draftHeaderLogoConfig.offsetY}
                      onChange={(next) => setDraftHeaderLogoConfig(fitMunicipalLogoFrame(next))}
                      label="Ajuste do logo do cabeçalho"
                      hint="O encaixe completo é 1,50x. Amplie até 5,00x e arraste para ajustar posição e recorte, sem deformar a imagem. Confira a prévia real antes de confirmar."
                      fitMode="contain"
                      containBaseRatio={MUNICIPAL_LOGO_BASE_RATIO}
                      keepWholeImageVisible={draftHeaderLogoConfig.scale <= MUNICIPAL_LOGO_FULL_FIT_ZOOM}
                      minScale={1}
                      maxScale={MUNICIPAL_LOGO_MAX_ZOOM}
                      zoomStep={0.05}
                      frameClassName="justify-center"
                      wrapperClassName="sig-config-logo-editor sig-config-logo-editor-header"
                      viewportClassName="!h-[188px] !w-[188px]"
                    />
                    <div className="flex flex-wrap gap-3">
                      <Button type="button" variant="outline"
                        className="rounded-2xl border-sky-200 bg-sky-50 text-sky-950"
                        onClick={() => setDraftHeaderLogoConfig(fullMunicipalLogoFrame())}>
                        Encaixar inteiro
                      </Button>
                      <Button type="button" variant="outline" className="rounded-2xl text-red-600" onClick={() => { setDraftHeaderLogoFiles([]); setLogoRemovalRequested("header"); }}>
                        Remover logo
                      </Button>
                      <Button type="button" className="sig-force-dark-action rounded-2xl bg-slate-950 !text-white hover:bg-slate-900" onClick={() => handleConfirmLogo("header")} disabled={logoSaving === "header"}>
                        {logoSaving === "header" ? "Aplicando..." : "Confirmar logo"}
                      </Button>
                      <Button type="button" variant="outline" className="rounded-2xl" onClick={handleTestMunicipality}>
                        Testar prefeitura
                      </Button>
                    </div>
                    {diagnosticStatus ? (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                        {diagnosticStatus}
                      </div>
                    ) : null}
                    {headerLogoStatus ? (
                      <div
                        className={`rounded-2xl px-4 py-3 text-sm ${
                          headerLogoStatusIsSuccess
                            ? "border border-emerald-200 bg-emerald-50/90 text-emerald-700"
                            : "border border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400"
                        }`}
                      >
                        {headerLogoStatus}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              <div data-config-brand-panel="footer" className="rounded-[24px] border border-slate-200 bg-[linear-gradient(180deg,#ffffff_0%,#f6f9fc_100%)] p-5">
                <div className="flex items-center gap-2 text-slate-950">
                  <ImageIcon className="h-4 w-4" />
                  <p className="text-sm text-slate-900">Logo do rodapé</p>
                </div>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Ajuste um enquadramento próprio para o rodapé sem afetar o cabeçalho.</p>
                <div className="mt-4 grid gap-5 xl:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.1fr)]">
                  <div
                    data-institutional-footer-preview="true"
                    className="sig-config-live-preview relative self-start overflow-hidden rounded-[28px] border border-white/[0.16] p-4 shadow-[0_20px_44px_rgba(15,42,68,0.18)] ring-1 ring-black/5 md:p-5"
                    style={{ background: `linear-gradient(135deg, ${darken(tenantForm.primaryColor, 2)} 0%, ${tenantForm.primaryColor} 48%, ${darken(tenantForm.primaryColor, 10)} 100%)` }}
                  >
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(255,255,255,0.10),transparent_42%)]" />
                    <div className="relative">
                      <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                        <div>
                          <p data-preview-copy="muted" className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/[0.65]">Prévia institucional</p>
                          <p data-preview-copy="strong" className="mt-1 text-sm font-semibold text-white">Rodapé da Prefeitura</p>
                        </div>
                        <span className="rounded-full border border-white/[0.12] bg-white/[0.08] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-white/80">
                          Rodapé
                        </span>
                      </div>
                      <div className="mt-4 flex min-h-[158px] flex-col gap-5 rounded-[22px] border border-white/10 bg-slate-950/10 p-4 sm:flex-row sm:items-center md:p-5">
                        <div
                          data-municipal-logo-live-preview="footer"
                          className="relative mx-auto flex h-[144px] w-[144px] shrink-0 items-center justify-center sm:mx-0"
                        >
                          {/* Render precisely the SAME component and scale as the
                              public footer; no separate 188px mockup geometry. */}
                          <InstitutionalLogo
                            branding={{
                              ...footerBranding,
                              tenantId: selectedTenantId || footerBranding.tenantId,
                              logoUrl: previewFooterDisplayUrl,
                              fallbackLogoUrl: previewFooterFallbackUrl || footerBranding.fallbackLogoUrl,
                              logoScale: draftFooterLogoConfig.scale,
                              logoOffsetX: draftFooterLogoConfig.offsetX,
                              logoOffsetY: draftFooterLogoConfig.offsetY,
                            }}
                            fallbackLabel={tenantForm.name || "Prefeitura"}
                            variant="footer"
                            contextScope="municipality"
                            className="!m-0"
                            onResolvedSource={recordConfirmedFooterSource}
                          />
                        </div>
                        <div className="min-w-0 flex-1 text-white">
                          <p data-preview-copy="muted" className="text-[10px] font-bold uppercase tracking-[0.13em] text-white/60">Secretaria</p>
                          <p data-preview-copy="strong" className="mt-1.5 line-clamp-2 text-[14px] font-semibold leading-5 text-white">
                            {settingsForm.secretariaResponsavel || "Secretaria responsável"}
                          </p>
                          <div className="mt-4 grid gap-3 sm:grid-cols-2">
                            <div className="rounded-[14px] border border-white/10 bg-white/[0.06] px-3 py-2.5">
                              <p data-preview-copy="subtle" className="text-[9px] font-bold uppercase tracking-[0.12em] text-white/55">Município</p>
                              <p data-preview-copy="muted" className="mt-1 truncate text-[11px] font-medium text-white/90">
                                {tenantForm.city || tenantForm.name || "Prefeitura"}{tenantForm.state ? ` / ${tenantForm.state}` : ""}
                              </p>
                            </div>
                            <div className="rounded-[14px] border border-white/10 bg-white/[0.06] px-3 py-2.5">
                              <p data-preview-copy="subtle" className="text-[9px] font-bold uppercase tracking-[0.12em] text-white/55">Contato</p>
                              <p data-preview-copy="muted" className="mt-1 truncate text-[11px] font-medium text-white/90">
                                {settingsForm.telefone || settingsForm.email || "Contato institucional"}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <FileDropZone
                      title="Logo do rodapé"
                      description="A marca completa será centralizada no card, sem recorte."
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      multiple={false}
                      allowPreview={false}
                      preparePreviewUrl
                      files={draftFooterLogoFiles}
                      onFilesSelected={(files) => {
                        setDraftFooterLogoFiles(files);
                        setLogoRemovalRequested(files.length ? null : "footer");
                        if (files.length) {
                          setDraftFooterLogoConfig(fullMunicipalLogoFrame());
                        }
                      }}
                    />
                    <div data-footer-original-reference="true" className="flex min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-slate-800">
                      <div className="flex h-[88px] w-[88px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white p-1.5">
                        {previewFooterEditorUrl ? (
                          <img src={previewFooterEditorUrl} alt="Brasão original completo, sem zoom nem recorte"
                            className="block h-full w-full object-contain object-center"
                            onError={() => setFailedFooterPreviewUrl(previewFooterLogoUrl)} />
                        ) : <Building2 className="h-7 w-7 text-slate-400" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">Imagem original completa</p>
                        <p className="mt-1 text-xs leading-5 text-slate-600">Referência fixa, sem zoom e sem recorte. A prévia ao lado mostra exatamente o rodapé real.</p>
                      </div>
                    </div>
                    <ImageFrameEditor
                      imageUrl={previewFooterEditorUrl}
                      scale={draftFooterLogoConfig.scale}
                      offsetX={draftFooterLogoConfig.offsetX}
                      offsetY={draftFooterLogoConfig.offsetY}
                      onChange={(next) => setDraftFooterLogoConfig(fitMunicipalLogoFrame(next, "footer"))}
                      label="Ajuste do logo do rodapé"
                      hint="O encaixe inteiro é 1,50x; é possível ampliar até 5,00x e reposicionar por arraste com proporção preservada."
                      fitMode="contain"
                      containBaseRatio={MUNICIPAL_LOGO_BASE_RATIO}
                      keepWholeImageVisible={draftFooterLogoConfig.scale <= MUNICIPAL_LOGO_FULL_FIT_ZOOM}
                      minScale={1}
                      maxScale={MUNICIPAL_FOOTER_LOGO_MAX_ZOOM}
                      zoomStep={0.05}
                      frameClassName="justify-center"
                      wrapperClassName="sig-config-logo-editor sig-config-logo-editor-footer"
                      viewportClassName="!h-[188px] !w-[188px]"
                    />
                    <div className="flex flex-wrap gap-3">
                      <Button type="button" variant="outline"
                        className="rounded-2xl border-sky-200 bg-sky-50 text-sky-950"
                        onClick={() => setDraftFooterLogoConfig(fullMunicipalLogoFrame())}>
                        Encaixar inteiro
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="rounded-2xl text-red-600 dark:text-red-400"
                        onClick={() => {
                          setDraftFooterLogoFiles([]);
                          setLogoRemovalRequested("footer");
                        }}
                      >
                        Remover logo
                      </Button>
                      <Button type="button" className="sig-force-dark-action rounded-2xl bg-slate-950 !text-white hover:bg-slate-900" onClick={() => handleConfirmLogo("footer")} disabled={logoSaving === "footer"}>
                        {logoSaving === "footer" ? "Aplicando..." : "Confirmar logo"}
                      </Button>
                    </div>
                    {footerLogoStatus ? (
                      <div
                        className={`rounded-2xl px-4 py-3 text-sm ${
                          footerLogoStatusIsSuccess
                            ? "border border-emerald-200 bg-emerald-50/90 text-emerald-700"
                            : "border border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400"
                        }`}
                      >
                        {footerLogoStatus}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="rounded-[28px] border border-slate-200 bg-[linear-gradient(180deg,#fbfdff_0%,#f6f9fc_100%)] p-4 shadow-[0_14px_36px_rgba(15,23,42,0.05)] md:p-5">
                <div className="mb-4 flex flex-col gap-3 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <ImageIcon className="h-4 w-4 text-sky-700" />
                      <p className="text-sm font-bold text-slate-950">Identidade institucional da Prefeitura</p>
                    </div>
                    <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">
                      Brasão, bandeira e imagem do portal ficam armazenados de forma persistente e vinculados somente a esta Prefeitura.
                    </p>
                  </div>
                  <span className="w-fit rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    Ativos oficiais
                  </span>
                </div>

                <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                  <FileDropZone
                    stacked
                    title="Brasão oficial"
                    description="Imagem usada em documentos, cabeçalhos e áreas institucionais."
                    accept="image/*"
                    multiple={false}
                    allowPreview
                    busy={institutionalAssetsSaving}
                    savedLabel="Salvo no armazenamento oficial"
                    files={brasaoFiles}
                    onFilesSelected={setBrasaoFiles}
                  />
                  <FileDropZone
                    stacked
                    title="Bandeira municipal"
                    description="Imagem complementar da identidade visual da Prefeitura."
                    accept="image/*"
                    multiple={false}
                    allowPreview
                    busy={institutionalAssetsSaving}
                    savedLabel="Salvo no armazenamento oficial"
                    files={bandeiraFiles}
                    onFilesSelected={setBandeiraFiles}
                  />
                  <FileDropZone
                    stacked
                    title="Imagem do portal"
                    description="Imagem institucional utilizada no portal e nas áreas de apresentação."
                    accept="image/*"
                    multiple={false}
                    allowPreview
                    busy={institutionalAssetsSaving}
                    savedLabel="Salvo no armazenamento oficial"
                    files={heroFiles}
                    onFilesSelected={setHeroFiles}
                  />
                </div>
              </div>

              <div className="min-w-0 rounded-[22px] border border-slate-200 bg-white p-4 md:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-bold text-slate-950">Salvar os arquivos da identidade visual</p>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                      Brasão, bandeira e imagem institucional ficam nesta área. Leis e parâmetros têm
                      um espaço próprio e não serão modificados ao salvar a identidade visual.
                    </p>
                    {institutionalAssetsStatus ? (
                      <p role="status" className="mt-2 break-words text-xs font-semibold text-slate-700">
                        {institutionalAssetsStatus}
                      </p>
                    ) : null}
                  </div>
                  <Button type="button"
                    className="sig-force-dark-action min-h-11 rounded-xl bg-slate-950 !text-white"
                    disabled={institutionalAssetsSaving}
                    onClick={() => void handleSaveInstitutionalAssets("branding")}>
                    {institutionalAssetsSaving ? "Salvando..." : "Salvar identidade visual"}
                  </Button>
                </div>
              </div>
            </div>
            ) : (
              <div className="rounded-[24px] border border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
                Você está no ambiente Master. O branding da prefeitura é editado apenas no escopo da prefeitura.
              </div>
            )}
        </SectionCard>
        </PageMainContent> : null}
        {isPlatformSettingsView && isMasterRole ? (
          <PageMainContent className="w-full">
            <SectionCard
              title="Administração da plataforma"
              description="Defina a identidade visual exclusiva do ambiente Master."
              icon={MonitorCog}
              contentClassName="space-y-5"
              headerClassName="gap-2 pb-3"
            >
              <div className="grid gap-4">
                  <div className="rounded-[24px] border border-slate-200 bg-[linear-gradient(180deg,#ffffff_0%,#f6f9fc_100%)] p-5">
                  <div className="flex min-w-0 items-center gap-2 text-slate-950">
                    <ImageIcon className="h-4 w-4 text-slate-700" />
                    <p className="min-w-0 break-words text-sm text-slate-900">Logo institucional da plataforma (Master)</p>
                  </div>
                  <p className="mt-2 max-w-2xl break-words text-sm leading-6 text-slate-500">
                    Configure o logo exibido no cabeçalho e no rodapé do ambiente Master, sem misturar com a Prefeitura.
                  </p>
                  <div className="mt-4 grid min-w-0 gap-6 2xl:grid-cols-[minmax(460px,0.9fr)_minmax(560px,1.1fr)]">
                    <div
                      className="sig-fixed-dark-surface min-w-0 overflow-hidden rounded-[30px] p-6 text-white shadow-[0_24px_52px_rgba(15,42,68,0.16)]"
                      style={{ background: `linear-gradient(135deg, ${masterPrimaryColor} 0%, ${darken(masterPrimaryColor, -6)} 58%, ${darken(masterPrimaryColor, -10)} 100%)` }}
                    >
                      <div
                        className="rounded-[22px] px-5 pb-4 pt-4"
                        style={{ background: `linear-gradient(90deg, ${darken(masterPrimaryColor, 28)} 0%, ${darken(masterPrimaryColor, 18)} 46%, ${darken(masterPrimaryColor, 10)} 100%)` }}
                      >
                        <p className="text-[10px] uppercase tracking-[0.12em] text-[#d4e7f7]">Visual institucional</p>
                        <p className="sig-dark-preview-title mt-2 text-sm leading-6 md:text-[15px]">Cabeçalho Master</p>
                      </div>
                      <div className="mt-6 grid min-w-0 gap-5 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-center xl:grid-cols-[240px_minmax(0,1fr)]">
                        <InstitutionalLogo
                          branding={previewMasterHeaderBranding}
                          fallbackLabel="SIGAPRO"
                          variant="header"
                          className="mx-auto shrink-0 lg:mx-0"
                        />
                        <div className="min-w-0 flex-1 text-white">
                          <p className="text-balance break-words text-[15px] font-semibold leading-tight text-white md:text-[17px] xl:text-[18px]">
                            SIGAPRO
                          </p>
                          <p className="mt-3 max-w-[30ch] break-words text-sm font-normal leading-6 md:text-sm" style={{ color: masterAccentColor }}>
                            Plataforma institucional
                          </p>
                          <div className="mt-4 inline-flex max-w-full rounded-full border border-white/[0.12] bg-white/10 px-4 py-2 text-sm font-normal leading-5 text-white shadow-[0_12px_26px_rgba(2,6,23,0.16)]">
                            <span className="sig-dark-preview-copy truncate">Ambiente Master</span>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="min-w-0 space-y-3">
                      <ImageFrameEditor
                        imageUrl={masterHeaderActiveUrl}
                        scale={draftMasterHeaderConfig.scale}
                        offsetX={draftMasterHeaderConfig.offsetX}
                        offsetY={draftMasterHeaderConfig.offsetY}
                        onChange={updateMasterLogoFrame("header")}
                        label="Enquadramento do cabeçalho"
                        hint="Clique e arraste o logo para posicionar. Use – e + para ajustar o zoom com precisão."
                        fitMode="contain"
                        minScale={0.35}
                        maxScale={5}
                        zoomStep={0.1}
                        frameClassName="justify-center"
                        wrapperClassName="sig-master-logo-editor"
                        viewportClassName="h-[300px] w-full max-w-[560px]"
                        darkLogoPreview
                      />
                      <div className="flex flex-wrap gap-3">
                        <Button
                          type="button"
                          variant="outline"
                          className="rounded-2xl"
                          onClick={() => setDraftMasterHeaderConfig({ scale: 1, offsetX: 0, offsetY: 0 })}
                        >
                          Resetar posição
                        </Button>
                        <Button
                          type="button"
                          className="sig-force-dark-action rounded-2xl bg-slate-950 !text-white hover:bg-slate-900"
                          onClick={() => handleConfirmMasterLogo("header")}
                          disabled={masterLogoSaving === "header"}
                        >
                          {masterLogoSaving === "header" ? "Aplicando..." : "Confirmar logo"}
                        </Button>
                      </div>
                      {masterHeaderStatus ? (
                        <div
                          className={`rounded-2xl px-4 py-3 text-sm ${
                            masterHeaderStatusIsSuccess
                              ? "border border-emerald-200 bg-emerald-50/90 text-emerald-700"
                              : "border border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400"
                          }`}
                        >
                          {masterHeaderStatus}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-6 grid min-w-0 gap-5 xl:grid-cols-[minmax(320px,0.9fr)_minmax(0,1.1fr)]">
                    <div
                      className="sig-fixed-dark-surface min-w-0 rounded-[28px] p-5 text-white shadow-sm"
                      style={{ background: `linear-gradient(135deg, ${darken(masterPrimaryColor, 2)} 0%, ${masterPrimaryColor} 48%, ${darken(masterPrimaryColor, 10)} 100%)` }}
                    >
                      <div className="flex items-center justify-center py-3">
                        <InstitutionalLogo branding={previewMasterFooterBranding} fallbackLabel="SIGAPRO" variant="footer" />
                      </div>
                    </div>
                    <div className="min-w-0 space-y-3">
                      <ImageFrameEditor
                        imageUrl={masterFooterActiveUrl}
                        scale={draftMasterFooterConfig.scale}
                        offsetX={draftMasterFooterConfig.offsetX}
                        offsetY={draftMasterFooterConfig.offsetY}
                        onChange={updateMasterLogoFrame("footer")}
                        label="Enquadramento do rodapé"
                        hint="Clique e arraste o logo para posicionar. Use – e + para ajustar o zoom com precisão."
                        fitMode="contain"
                        minScale={0.35}
                        maxScale={5}
                        zoomStep={0.1}
                        frameClassName="justify-center"
                        wrapperClassName="sig-master-logo-editor"
                        viewportClassName="h-[300px] w-full max-w-[560px]"
                        darkLogoPreview
                      />
                      <div className="flex flex-wrap gap-3">
                        <Button
                          type="button"
                          variant="outline"
                          className="rounded-2xl"
                          onClick={() => setDraftMasterFooterConfig({ scale: 1, offsetX: 0, offsetY: 0 })}
                        >
                          Resetar posição
                        </Button>
                        <Button
                          type="button"
                          className="sig-force-dark-action rounded-2xl bg-slate-950 !text-white hover:bg-slate-900"
                          onClick={() => handleConfirmMasterLogo("footer")}
                          disabled={masterLogoSaving === "footer"}
                        >
                          {masterLogoSaving === "footer" ? "Aplicando..." : "Confirmar logo"}
                        </Button>
                      </div>
                      {masterFooterStatus ? (
                        <div
                          className={`rounded-2xl px-4 py-3 text-sm ${
                            masterFooterStatusIsSuccess
                              ? "border border-emerald-200 bg-emerald-50/90 text-emerald-700"
                              : "border border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400"
                          }`}
                        >
                          {masterFooterStatus}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-6 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
                    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                      <FileDropZone
                        title="Logo do cabeçalho Master"
                        description="Logo usado no cabeçalho institucional do SIGAPRO."
                        accept="image/*"
                        multiple={false}
                        allowPreview
                        files={draftMasterHeaderLogoFiles}
                        onFilesSelected={setDraftMasterHeaderLogoFiles}
                      />
                      <FileDropZone
                        title="Logo do rodapé Master"
                        description="Logo usado no rodapé institucional do SIGAPRO."
                        accept="image/*"
                        multiple={false}
                        allowPreview
                        files={draftMasterFooterLogoFiles}
                        onFilesSelected={setDraftMasterFooterLogoFiles}
                      />
                    </div>
                    <div className="min-w-0 space-y-2">
                      <Label>Texto do rodapé Master</Label>
                      <Textarea
                        rows={3}
                        value={masterFooterText}
                        onChange={(event) => setMasterFooterText(event.target.value)}
                        className="min-h-[90px]"
                        placeholder="SIGAPRO — Plataforma institucional para aprovação de projetos"
                      />
                      <p className="break-words text-xs text-slate-500">Esse texto aparece no rodapé institucional do ambiente Master.</p>
                    </div>
                  </div>
                </div>
              </div>
            </SectionCard>
          </PageMainContent>
        ) : null}

        {(activeSettingsView === "institutional" || activeSettingsView === "communication" || activeSettingsView === "protocol" || activeSettingsView === "collection" || activeSettingsView === "team" || activeSettingsView === "advanced") ? <PageSideContent className="w-full">
        <SectionCard title={settingsSectionMeta.title} description={settingsSectionMeta.description} icon={settingsSectionMeta.icon} className="sig-institutional-config-panel" headerClassName="gap-2 pb-3">
            <form className="space-y-4" onSubmit={handleSubmit}>
              {activeSettingsView === "institutional" ? (
                <>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>CNPJ</Label>
                  <Input value={settingsForm.cnpj} onChange={(event) => setSettingsField("cnpj", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Telefone</Label>
                  <Input value={settingsForm.telefone} onChange={(event) => setSettingsField("telefone", event.target.value)} />
                </div>
              </div>
                </>
              ) : null}

              {activeSettingsView === "communication" ? (
                <>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>E-mail oficial</Label>
                  <Input value={settingsForm.email} onChange={(event) => setSettingsField("email", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Site institucional</Label>
                  <Input value={settingsForm.site} onChange={(event) => setSettingsField("site", event.target.value)} />
                </div>
              </div>
                </>
              ) : null}

              {activeSettingsView === "institutional" ? (
                <>
              <div className="grid gap-4 md:grid-cols-[minmax(230px,0.8fr)_minmax(0,2fr)]">
                <div className="space-y-2">
                  <Label htmlFor="municipality-cep">CEP</Label>
                  <div className="flex gap-2">
                    <Input id="municipality-cep" inputMode="numeric" autoComplete="postal-code" maxLength={9} placeholder="00000-000" value={settingsForm.cep} onChange={(event) => handleCepChange(event.target.value)} />
                    <Button type="button" variant="outline" disabled={cepLoading} onClick={() => void handleCepLookup()} className="shrink-0 rounded-xl">
                      {cepLoading ? "Buscando..." : "Buscar"}
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="municipality-address">Endereço</Label>
                  <Input id="municipality-address" autoComplete="street-address" placeholder="Logradouro, número e bairro" value={settingsForm.endereco} onChange={(event) => setSettingsField("endereco", event.target.value)} />
                </div>
              </div>
              {cepStatus ? <p role="status" className="text-xs leading-5 text-slate-600">{cepStatus}</p> : null}
              <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(120px,0.6fr)]">
                <div className="space-y-2">
                  <Label htmlFor="municipality-city">Cidade</Label>
                  <Input id="municipality-city" autoComplete="address-level2" value={tenantForm.city} onChange={(event) => setTenantField("city", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="municipality-state">Estado (UF)</Label>
                  <Input id="municipality-state" autoComplete="address-level1" maxLength={2} placeholder="SP" value={tenantForm.state} onChange={(event) => setTenantField("state", event.target.value.toUpperCase())} />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Secretaria institucional padrão</Label>
                  <Input value={settingsForm.secretariaResponsavel} onChange={(event) => setSettingsField("secretariaResponsavel", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Horário de atendimento</Label>
                  <Input value={settingsForm.horarioAtendimento} onChange={(event) => setSettingsField("horarioAtendimento", event.target.value)} />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Telefone da secretaria</Label>
                  <Input value={settingsForm.secretariaTelefone} onChange={(event) => setSettingsField("secretariaTelefone", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>E-mail da secretaria</Label>
                  <Input value={settingsForm.secretariaEmail} onChange={(event) => setSettingsField("secretariaEmail", event.target.value)} />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Diretoria institucional padrão</Label>
                  <Input value={settingsForm.diretoriaResponsavel} onChange={(event) => setSettingsField("diretoriaResponsavel", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Telefone da diretoria</Label>
                  <Input value={settingsForm.diretoriaTelefone} onChange={(event) => setSettingsField("diretoriaTelefone", event.target.value)} />
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
                <div className="mb-4">
                  <p className="text-sm font-semibold text-slate-950">Secretarias e diretorias por departamento</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    O administrador da Prefeitura pode adaptar os nomes à estrutura administrativa local. Estes nomes aparecem somente no módulo correspondente.
                  </p>
                </div>
                <div className="grid gap-5 xl:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">Protocolo</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Secretaria</Label>
                        <Input value={settingsForm.protocoloSecretaria} onChange={(event) => setSettingsField("protocoloSecretaria", event.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Diretoria</Label>
                        <Input value={settingsForm.protocoloDiretoria} onChange={(event) => setSettingsField("protocoloDiretoria", event.target.value)} />
                      </div>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">Análise</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Secretaria</Label>
                        <Input value={settingsForm.analiseSecretaria} onChange={(event) => setSettingsField("analiseSecretaria", event.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Diretoria</Label>
                        <Input value={settingsForm.analiseDiretoria} onChange={(event) => setSettingsField("analiseDiretoria", event.target.value)} />
                      </div>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">Financeiro</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Secretaria</Label>
                        <Input value={settingsForm.financeiroSecretaria} onChange={(event) => setSettingsField("financeiroSecretaria", event.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Diretoria</Label>
                        <Input value={settingsForm.financeiroDiretoria} onChange={(event) => setSettingsField("financeiroDiretoria", event.target.value)} />
                      </div>
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">Acesso externo</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Secretaria</Label>
                        <Input value={settingsForm.acessoExternoSecretaria} onChange={(event) => setSettingsField("acessoExternoSecretaria", event.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Diretoria</Label>
                        <Input value={settingsForm.acessoExternoDiretoria} onChange={(event) => setSettingsField("acessoExternoDiretoria", event.target.value)} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>E-mail da diretoria</Label>
                  <Input value={settingsForm.diretoriaEmail} onChange={(event) => setSettingsField("diretoriaEmail", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Contato exibido no rodapé</Label>
                  <Select
                    value={settingsForm.footerContactSource}
                    onValueChange={(value) => setSettingsField("footerContactSource", value as "secretaria" | "diretoria")}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Escolha o contato" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="diretoria">Diretoria responsável</SelectItem>
                      <SelectItem value="secretaria">Secretaria responsável</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs leading-5 text-slate-500">
                    Define qual telefone e e-mail institucionais serão exibidos publicamente no rodapé.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Plano diretor</Label>
                <Textarea rows={4} value={settingsForm.resumoPlanoDiretor} onChange={(event) => setSettingsField("resumoPlanoDiretor", event.target.value)} />
              </div>

              <div className="space-y-2">
                <Label>Uso e Ocupação do Solo</Label>
                <Textarea rows={4} value={settingsForm.resumoUsoSolo} onChange={(event) => setSettingsField("resumoUsoSolo", event.target.value)} />
              </div>

              <div className="space-y-2">
                <Label>Leis Complementares e Orientações Técnicas</Label>
                <Textarea rows={4} value={settingsForm.leisComplementares} onChange={(event) => setSettingsField("leisComplementares", event.target.value)} />
              </div>

                </>
              ) : null}

              {activeSettingsView === "communication" ? (
                <>
              <div className="space-y-2">
                <Label>Link publico do cliente</Label>
                <Textarea
                  value={settingsForm.linkPortalCliente}
                  onChange={(event) => setSettingsField("linkPortalCliente", event.target.value)}
                  className="min-h-[64px] resize-none text-[13px] leading-5"
                />
              </div>

                </>
              ) : null}

              {activeSettingsView === "protocol" ? (
                <>
              <div className="grid gap-4 xl:grid-cols-4">
                {guideSettingsCards.map((item) => (
                  <div key={item.label} className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <p className="sig-label">{item.label}</p>
                      <item.icon className="h-4 w-4 text-slate-500" />
                    </div>
                    <p className="mt-2 sig-fit-title text-lg font-semibold leading-tight text-slate-900" title={item.value}>
                      {item.value}
                    </p>
                    <p className="mt-1 text-sm leading-6 text-slate-500">{item.helper}</p>
                  </div>
                ))}
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                  <p className="sig-label">Simulação de referência</p>
                  <p className="mt-2 sig-fit-title text-lg font-semibold leading-tight text-slate-900">
                    {formatCurrency(protocolSimulationTotal)}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-slate-500">
                    Exemplo com protocolo + ISS de 250 m² + guia final.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 text-sm leading-6 text-slate-700">
                Ao confirmar, os novos valores passam a valer automaticamente para novas emissões e para guias pendentes ainda não compensadas desta Prefeitura.
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Prefixo do protocolo</Label>
                  <Input value={settingsForm.protocoloPrefixo} onChange={(event) => setSettingsField("protocoloPrefixo", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Prefixo da guia DAM</Label>
                  <Input value={settingsForm.guiaPrefixo} onChange={(event) => setSettingsField("guiaPrefixo", event.target.value)} />
                </div>
              </div>

                </>
              ) : null}

              {activeSettingsView === "collection" ? (
                <>
                  <div className="grid gap-4 lg:grid-cols-3">
                    <div className={`rounded-2xl border p-4 ${
                      settingsForm.pixEnabled && settingsForm.chavePix.trim() && settingsForm.beneficiarioArrecadacao.trim()
                        ? "border-emerald-200 bg-emerald-50/80"
                        : "border-amber-200 bg-amber-50/80"
                    }`}>
                      <div className="flex items-center justify-between gap-3">
                        <p className="sig-label">PIX municipal</p>
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.1em] ${
                          settingsForm.pixEnabled && settingsForm.chavePix.trim() && settingsForm.beneficiarioArrecadacao.trim()
                            ? "bg-emerald-600 text-white"
                            : "bg-amber-500 text-white"
                        }`}>
                          {settingsForm.pixEnabled && settingsForm.chavePix.trim() && settingsForm.beneficiarioArrecadacao.trim()
                            ? "Pronto"
                            : "Pendente"}
                        </span>
                      </div>
                      <p className="mt-2 text-sm font-semibold text-slate-900">
                        {settingsForm.pixEnabled ? "QR Code e Copia e Cola" : "PIX desativado"}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">
                        O SIGAPRO gera o BR Code com valor e identificação da guia.
                      </p>
                    </div>

                    <div className={`rounded-2xl border p-4 ${
                      mercadoPagoHealth?.ok
                        ? "border-sky-200 bg-sky-50/80"
                        : mercadoPagoHealth?.configured
                          ? "border-rose-200 bg-rose-50/80"
                          : "border-slate-200 bg-slate-50/80"
                    }`}>
                      <div className="flex items-center justify-between gap-3">
                        <p className="sig-label">Provedor de cobrança</p>
                        {mercadoPagoHealth?.ok ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Landmark className="h-4 w-4 text-sky-700" />
                        )}
                      </div>
                      <p className="mt-2 text-sm font-semibold text-slate-900">
                        {mercadoPagoChecking
                          ? "Verificando integração de pagamentos..."
                          : mercadoPagoHealth?.ok
                            ? "SIGAPRO Pagamentos conectado"
                            : mercadoPagoHealth?.configured
                              ? "SIGAPRO Pagamentos com erro"
                              : "SIGAPRO Pagamentos não configurado"}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">
                        {mercadoPagoHealth?.ok
                          ? `Ambiente ${mercadoPagoHealth.environment === "test" ? "de teste" : "de produção"} · credencial validada`
                          : mercadoPagoHealth?.error || "Clique em testar conexão após configurar o Access Token no servidor."}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-3 h-8 rounded-xl bg-white"
                        disabled={mercadoPagoChecking}
                        onClick={() => void checkMercadoPagoConnection()}
                      >
                        <RefreshCw className={`mr-2 h-3.5 w-3.5 ${mercadoPagoChecking ? "animate-spin" : ""}`} />
                        {mercadoPagoChecking ? "Testando..." : "Testar conexão"}
                      </Button>
                    </div>

                    <div className={`rounded-2xl border p-4 ${
                      mercadoPagoHealth?.ok && mercadoPagoHealth.boletoAvailable
                        ? "border-violet-200 bg-violet-50/80"
                        : "border-amber-200 bg-amber-50/80"
                    }`}>
                      <div className="flex items-center justify-between gap-3">
                        <p className="sig-label">Boleto / código de barras</p>
                        <ReceiptText className="h-4 w-4 text-violet-700" />
                      </div>
                      <p className="mt-2 text-sm font-semibold text-slate-900">
                        {mercadoPagoChecking
                          ? "Consultando meios de pagamento..."
                          : mercadoPagoHealth?.ok && mercadoPagoHealth.boletoAvailable
                            ? "Boleto disponível no SIGAPRO Pagamentos"
                            : mercadoPagoHealth?.ok
                              ? "Boleto não retornado nesta credencial"
                              : "Aguardando conexão com o provedor"}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-slate-600">
                        {mercadoPagoHealth?.ok
                          ? mercadoPagoHealth.boletoAvailable
                            ? "Ao abrir uma guia sem dados bancários, o SIGAPRO solicita a cobrança pelo provedor habilitado e incorpora a linha digitável e o código de barras na própria DAM."
                            : `PIX: ${mercadoPagoHealth.pixAvailable ? "disponível" : "não retornado"} · Boleto: não retornado`
                          : "O código de barras será utilizado somente quando fornecido pela cobrança oficial do provedor contratado."}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-[22px] border border-slate-200 bg-slate-50/70 p-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-semibold text-slate-950">PIX da Prefeitura</p>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          Configure a chave oficial usada nas guias. Nenhuma chave é criada automaticamente.
                        </p>
                      </div>
                      <div className="flex items-center gap-3 rounded-full border border-slate-200 bg-white px-4 py-2">
                        <span className="text-xs font-semibold text-slate-700">Habilitar PIX</span>
                        <Switch
                          checked={settingsForm.pixEnabled}
                          onCheckedChange={(checked) => setSettingsField("pixEnabled", checked)}
                        />
                      </div>
                    </div>

                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Beneficiário oficial</Label>
                        <Input
                          value={settingsForm.beneficiarioArrecadacao}
                          onChange={(event) => setSettingsField("beneficiarioArrecadacao", event.target.value)}
                          placeholder="Prefeitura Municipal de ..."
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>CNPJ/CPF do beneficiário</Label>
                        <Input
                          value={settingsForm.bankBeneficiaryDocument}
                          onChange={(event) => setSettingsField("bankBeneficiaryDocument", event.target.value)}
                          placeholder="Documento da conta arrecadadora"
                        />
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4 md:grid-cols-[minmax(160px,0.55fr)_minmax(0,1.45fr)]">
                      <div className="space-y-2">
                        <Label>Tipo da chave PIX</Label>
                        <Select
                          value={settingsForm.pixKeyType}
                          onValueChange={(value) => setSettingsField("pixKeyType", value as "cpf" | "cnpj" | "email" | "phone" | "random")}
                        >
                          <SelectTrigger className="h-11 rounded-xl bg-white">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="cnpj">CNPJ</SelectItem>
                            <SelectItem value="cpf">CPF</SelectItem>
                            <SelectItem value="email">E-mail</SelectItem>
                            <SelectItem value="phone">Telefone</SelectItem>
                            <SelectItem value="random">Chave aleatória</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Chave PIX</Label>
                        <Input
                          value={settingsForm.chavePix}
                          onChange={(event) => setSettingsField("chavePix", event.target.value)}
                          disabled={!settingsForm.pixEnabled}
                          placeholder="Chave registrada para a Prefeitura"
                        />
                        <p className="text-xs leading-5 text-slate-500">
                          {settingsForm.pixKeyType === "phone"
                            ? "Informe telefone com DDD; o SIGAPRO normaliza para +55."
                            : settingsForm.pixKeyType === "random"
                              ? "Use a chave aleatória UUID fornecida pelo banco/PSP."
                              : `Formato selecionado: ${settingsForm.pixKeyType.toUpperCase()}.`}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4 md:grid-cols-2">
                      <div className="space-y-2">
                        <Label>Cidade do recebedor no PIX</Label>
                        <Input
                          value={settingsForm.pixMerchantCity}
                          onChange={(event) => setSettingsField("pixMerchantCity", event.target.value)}
                          disabled={!settingsForm.pixEnabled}
                          placeholder={tenantForm.city || "Campo Limpo Paulista"}
                        />
                      </div>
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs leading-5 text-emerald-800">
                        O QR Code é gerado com o valor exato da guia e TXID vinculado ao número da cobrança. A chave precisa existir e estar ativa no PSP/banco da Prefeitura.
                      </div>
                    </div>
                  </div>

                  <div className="rounded-[22px] border border-slate-200 bg-white p-5">
                    <div>
                      <p className="text-sm font-semibold text-slate-950">Provedor e autenticação da arrecadação</p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        Esta configuração é individual por Prefeitura. Credenciais secretas permanecem somente no servidor.
                      </p>
                    </div>
                    <div className="mt-5 grid gap-4 md:grid-cols-3">
                      <div className="space-y-2">
                        <Label>Provedor de cobrança</Label>
                        <Select
                          value={settingsForm.paymentProvider}
                          onValueChange={(value) => setSettingsField("paymentProvider", value as "mercado_pago" | "bank_direct" | "manual")}
                        >
                          <SelectTrigger className="h-11 rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="mercado_pago">Mercado Pago</SelectItem>
                            <SelectItem value="bank_direct">Banco / convênio direto</SelectItem>
                            <SelectItem value="manual">PIX / baixa manual</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Ambiente do provedor</Label>
                        <Select
                          value={settingsForm.paymentProviderEnvironment}
                          onValueChange={(value) => setSettingsField("paymentProviderEnvironment", value as "test" | "production")}
                        >
                          <SelectTrigger className="h-11 rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="test">Homologação / teste</SelectItem>
                            <SelectItem value="production">Produção</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Autenticação da baixa</Label>
                        <Select
                          value={settingsForm.paymentAuthenticationMode}
                          onValueChange={(value) => setSettingsField("paymentAuthenticationMode", value as "automatic" | "manual")}
                        >
                          <SelectTrigger className="h-11 rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="automatic">Automática por webhook/API</SelectItem>
                            <SelectItem value="manual">Manual pela Tesouraria</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600">
                      <strong>Autenticação bancária:</strong> em modo automático, a guia mostra a situação retornada pelo provedor e, após a compensação, registra referência, pagamento e data/hora. A autenticação mecânica permanece reservada ao atendimento presencial/Tesouraria.
                    </div>
                  </div>

                  {mercadoPagoHealth?.ok && settingsForm.paymentProvider === "mercado_pago" ? (
                    <div className="rounded-[18px] border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs leading-5 text-sky-900">
                      <strong>SIGAPRO Pagamentos conectado em ambiente {mercadoPagoHealth.environment === "test" ? "de teste" : "de produção"}.</strong>{" "}
                      Para o teste via Mercado Pago, os campos de banco/convênio abaixo não são obrigatórios; eles ficam disponíveis para uma futura integração bancária direta.
                    </div>
                  ) : null}

                  {(selectedTenantId || scopeId || session.tenantId) ? (
                    <MunicipalPaymentSettings
                      municipalityId={(selectedTenantId || scopeId || session.tenantId) as string}
                      municipalityName={activeInstitution?.name || municipality?.name || tenantForm.name || ""}
                    />
                  ) : (
                    <div className="rounded-[22px] border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
                      Selecione uma Prefeitura para configurar as credenciais seguras do provedor de pagamento.
                    </div>
                  )}

                  <div className="rounded-[22px] border border-slate-200 bg-white p-5">
                    <div>
                      <p className="text-sm font-semibold text-slate-950">Banco arrecadador e convênio <span className="font-normal text-slate-500">(opcional para integração direta)</span></p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">
                        Cadastre os dados fornecidos pela Tesouraria ou pelo banco. Credenciais, tokens e certificados de API nunca devem ser gravados nesta tela.
                      </p>
                    </div>

                    <div className="mt-5 grid gap-4 md:grid-cols-[minmax(160px,0.5fr)_minmax(0,1.5fr)]">
                      <div className="space-y-2">
                        <Label>Código COMPE</Label>
                        <Input
                          inputMode="numeric"
                          maxLength={3}
                          value={settingsForm.bankCode}
                          onChange={(event) => setSettingsField("bankCode", event.target.value.replace(/\D/g, "").slice(0, 3))}
                          placeholder="001"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Nome do banco</Label>
                        <Input
                          value={settingsForm.bankName}
                          onChange={(event) => setSettingsField("bankName", event.target.value)}
                          placeholder="Banco arrecadador"
                        />
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4 md:grid-cols-4">
                      <div className="space-y-2">
                        <Label>Agência</Label>
                        <Input value={settingsForm.bankAgency} onChange={(event) => setSettingsField("bankAgency", event.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Dígito agência</Label>
                        <Input value={settingsForm.bankAgencyDigit} onChange={(event) => setSettingsField("bankAgencyDigit", event.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Conta</Label>
                        <Input value={settingsForm.bankAccount} onChange={(event) => setSettingsField("bankAccount", event.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Dígito conta</Label>
                        <Input value={settingsForm.bankAccountDigit} onChange={(event) => setSettingsField("bankAccountDigit", event.target.value)} />
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4 md:grid-cols-3">
                      <div className="space-y-2">
                        <Label>Modo de arrecadação bancária</Label>
                        <Select
                          value={settingsForm.bankCollectionMode}
                          onValueChange={(value) => setSettingsField("bankCollectionMode", value as "manual" | "agreement" | "api")}
                        >
                          <SelectTrigger className="h-11 rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="manual">PIX / baixa municipal</SelectItem>
                            <SelectItem value="agreement">Convênio bancário</SelectItem>
                            <SelectItem value="api">API bancária</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>Número do convênio</Label>
                        <Input
                          value={settingsForm.bankAgreementCode}
                          onChange={(event) => setSettingsField("bankAgreementCode", event.target.value)}
                          placeholder="Fornecido pelo banco"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Carteira / modalidade</Label>
                        <Input
                          value={settingsForm.bankWallet}
                          onChange={(event) => setSettingsField("bankWallet", event.target.value)}
                          placeholder="Quando aplicável"
                        />
                      </div>
                    </div>

                    <div className="mt-4 space-y-2">
                      <Label>Instruções bancárias para a guia</Label>
                      <Textarea
                        rows={3}
                        value={settingsForm.bankInstructions}
                        onChange={(event) => setSettingsField("bankInstructions", event.target.value)}
                        placeholder="Ex.: pagável até o vencimento nos canais oficiais indicados pela Prefeitura."
                      />
                    </div>

                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs leading-5 text-amber-900">
                      <strong>Código de barras bancário:</strong> o SIGAPRO não inventa números de cobrança. Para imprimir código de barras e linha digitável válidos, o banco deve fornecer o padrão do convênio ou uma API que retorne a cobrança registrada. O sistema ficará pronto para consumir esses dados sem alterar o fluxo da guia.
                    </div>
                  </div>
                </>
              ) : null}

              {activeSettingsView === "protocol" ? (
                <>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-2">
                  <Label>Guia de protocolo</Label>
                  <Input type="number" step="0.01" value={settingsForm.taxaProtocolo} onChange={(event) => setSettingsField("taxaProtocolo", Number(event.target.value))} />
                </div>
                <div className="space-y-2">
                  <Label>ISS da obra por m²</Label>
                  <Input type="number" step="0.01" value={settingsForm.taxaIssPorMetroQuadrado} onChange={(event) => setSettingsField("taxaIssPorMetroQuadrado", Number(event.target.value))} />
                </div>
                <div className="space-y-2">
                  <Label>Guia final de aprovação / habite-se</Label>
                  <Input type="number" step="0.01" value={settingsForm.taxaAprovacaoFinal} onChange={(event) => setSettingsField("taxaAprovacaoFinal", Number(event.target.value))} />
                </div>
              </div>
                </>
              ) : null}

              {status ? (
                <div
                  className={`rounded-2xl border p-4 text-sm ${
                    statusIsSuccess
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {status}
                </div>
              ) : null}

              <Button type="submit" className="h-12 w-full rounded-2xl bg-slate-950 !text-white hover:bg-slate-900">
                {activeSettingsView === "collection" ? "Salvar arrecadação e banco" : "Atualizar perfil da prefeitura"}
              </Button>
            </form>

            <div className="mt-6 grid gap-3 md:grid-cols-2">
              <div className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-900">
                  <Landmark className="h-4 w-4" />
                  Conteudo juridico local
                </div>
                O cadastro municipal fica preparado para plano diretor, uso do solo, código de obras e normas específicas da contratante.
              </div>
              <div className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-900">
                  <Link2 className="h-4 w-4" />
                  Entrega ao cliente
                </div>
                O link do portal fica salvo e pronto para uso na implantação da prefeitura.
              </div>
              <div className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-900">
                  <Palette className="h-4 w-4" />
                  Identidade visual
                </div>
                Logo, brasao, bandeira e imagem institucional podem ser atualizados a qualquer momento.
              </div>
              <div className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-900">
                  <ScrollText className="h-4 w-4" />
                  Parametrização Local
                </div>
                O sistema fica pronto para receber regras e textos específicos de cada prefeitura contratada.
              </div>
            </div>
        </SectionCard>
        </PageSideContent> : null}
      </PageMainGrid> : null}
      {activeSettingsView === "account" ? accountSettingsSection : null}
      </PageShell>
    </PortalFrame>
  );
}
