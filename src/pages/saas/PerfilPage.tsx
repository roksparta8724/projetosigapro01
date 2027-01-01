import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Camera,
  IdCard,
  KeyRound,
  Mail,
  Settings2,
  ShieldPlus,
  UserRound,
} from "lucide-react";
import { FileDropZone, type UploadedFileItem } from "@/components/platform/FileDropZone";
import { ImageFrameEditor } from "@/components/platform/ImageFrameEditor";
import { InstitutionalLogo } from "@/components/platform/InstitutionalLogo";
import { PageHero } from "@/components/platform/PageHero";
import { PortalFrame } from "@/components/platform/PortalFrame";
import { InternalTabs } from "@/components/platform/InternalTabs";
import { SectionCard } from "@/components/platform/SectionCard";
import { MunicipalSelfPosition, municipalPositionRoles } from "@/components/platform/MunicipalSelfPosition";
import { StatCard } from "@/components/platform/StatCard";
import { PageMainContent, PageMainGrid, PageShell, PageSideContent, PageStatsRow } from "@/components/platform/PageShell";
import { UserAvatar } from "@/components/platform/UserAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAuthGateway } from "@/hooks/useAuthGateway";
import { useMunicipality } from "@/hooks/useMunicipality";
import { usePlatformData } from "@/hooks/usePlatformData";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import { useUserMenuPreferences, type MenuPreferenceKey } from "@/hooks/useUserMenuPreferences";
import { hasBackendEnv } from "@/integrations/backend/databaseClient";
import { uploadFileToStorage } from "@/integrations/r2/storage";
import { formatCep, lookupCepAddress } from "@/lib/cep";
import { formatDisplayText, humanizeRoleLabel } from "@/lib/displayText";
import { cn } from "@/lib/utils";
import { DEFAULT_AVATAR_EDITOR_DIAMETER } from "@/lib/avatarCropGeometry";
import { resolveProfileAvatarDisplayUrl } from "@/lib/profileAvatarDisplay";
import { useAuthorizedAvatarUrl } from "@/hooks/useAuthorizedAvatarUrl";
import { resolveAuthorizedAvatarUrl } from "@/lib/privateAvatarRead";
import { calculateMasterLogoCrop, findOpaqueWhiteFooterHeight } from "@/lib/masterLogoCrop";
import type { InstitutionalLogoConfigVariant } from "@/lib/institutionBranding";
import {
  getMasterInstitutionBranding,
  loadMasterBranding,
  saveMasterBranding,
  updateMasterBranding,
} from "@/lib/masterBranding";
import { getObjectKeyFromPublicUrl, getSignedUrlForObjectStrict } from "@/integrations/r2/client";
import { loadPlatformBranding, savePlatformBranding, uploadPlatformBrandingAsset } from "@/integrations/backend/platform";
import type { UserProfile } from "@/lib/platform";

function normalizeProfileEmail(email: string | null | undefined) {
  return email?.trim().toLowerCase() ?? "";
}

function imageFiles(url: string, label: string): UploadedFileItem[] {
  return url
    ? [
        {
          id: `${label}-${encodeURIComponent(url)}`,
          fileName: label,
          mimeType: "image/*",
          sizeLabel: "imagem salva",
          previewUrl: url,
        },
      ]
    : [];
}

function sameFileList(a: UploadedFileItem[], b: UploadedFileItem[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]?.previewUrl !== b[i]?.previewUrl) return false;
  }
  return true;
}

function isRenderablePreviewUrl(value?: string | null) {
  if (!value) return false;
  return (
    value.startsWith("http") ||
    value.startsWith("data:") ||
    value.startsWith("blob:")
  );
}

function loadImageElement(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    if (/^https?:\/\//i.test(src)) {
      image.crossOrigin = "anonymous";
    }
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Não foi possível carregar a imagem para recorte."));
    image.src = src;
  });
}

async function createCroppedMasterLogoFile(input: {
  sourceUrl: string;
  objectKey?: string;
  fileName: string;
  scale: number;
  offsetX: number;
  offsetY: number;
}) {
  let sourceUrl = input.sourceUrl;
  let objectUrl = "";
  if (input.objectKey) {
    const response = await fetch("/api/r2-master-logo-source", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ objectKey: input.objectKey }),
    });
    if (!response.ok) throw new Error("Não foi possível ler o logo salvo. Tente selecionar o arquivo novamente.");
    objectUrl = URL.createObjectURL(await response.blob());
    sourceUrl = objectUrl;
  }
  let image: HTMLImageElement;
  try {
    image = await loadImageElement(sourceUrl);
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
  const outputSize = 512;
  const canvas = document.createElement("canvas");
  canvas.width = outputSize;
  canvas.height = outputSize;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Não foi possível preparar o logo para salvar.");

  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = image.naturalWidth;
  sourceCanvas.height = image.naturalHeight;
  const sourceContext = sourceCanvas.getContext("2d");
  if (!sourceContext) throw new Error("Não foi possível analisar a imagem do logo.");
  sourceContext.drawImage(image, 0, 0);
  const pixels = sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height).data;
  const whiteFooterHeight = findOpaqueWhiteFooterHeight(pixels, sourceCanvas.width, sourceCanvas.height);

  // Match the square editor's contain geometry so the uploaded image is the approved crop.
  const crop = calculateMasterLogoCrop({
    naturalWidth: image.naturalWidth,
    naturalHeight: image.naturalHeight,
    scale: input.scale,
    offsetX: input.offsetX,
    offsetY: input.offsetY,
    outputSize,
  });
  context.clearRect(0, 0, outputSize, outputSize);
  const contentHeight = image.naturalHeight - whiteFooterHeight;
  const contentRenderHeight = crop.height * (contentHeight / image.naturalHeight);
  context.drawImage(
    sourceCanvas,
    0, 0, image.naturalWidth, contentHeight,
    crop.x, crop.y + (crop.height - contentRenderHeight) / 2, crop.width, contentRenderHeight,
  );

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Não foi possível gerar o recorte final do logo.");
  const baseName = input.fileName.replace(/\.[^.]+$/, "") || "logo-master";
  return new File([blob], `${baseName}-enquadrado.png`, { type: "image/png", lastModified: Date.now() });
}

type ProfileSection =
  | "visao-geral"
  | "dados-pessoais"
  | "foto-identidade"
  | "dados-profissionais"
  | "conta-seguranca"
  | "cargo-funcao"
  | "vinculos"
  | "historico";

// Uma gravação RPC só confirma o registro; a foto precisa poder ser LIDA
// pelo mesmo endpoint que a página e o cabeçalho usarão após o F5.
async function confirmSavedAvatarReadable(url: string): Promise<boolean> {
  // Um avatar recém-salvo pode ser aberto por URL R2 assinada (HTTPS) ou
  // pela rota protegida same-origin. fetch() de imagens cross-origin pode
  // falhar por CORS mesmo quando a imagem é exibível; Image testa a leitura real.
  if (!/^https:\/\//i.test(url) && !url.startsWith("/api/profile-avatar-open?objectKey=")) {
    return false;
  }

  // The stable R2 path is never loaded anonymously or saved as a blob URL.
  // Only this check creates a disposable, same-origin image URL.
  let asset: Awaited<ReturnType<typeof resolveAuthorizedAvatarUrl>>;
  try {
    asset = await resolveAuthorizedAvatarUrl(url);
  } catch {
    return false;
  }

  try {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const readable = await new Promise<boolean>((resolve) => {
      const image = new Image();
      let finished = false;
      const complete = (ok: boolean) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timeout);
        image.onload = null;
        image.onerror = null;
        resolve(ok);
      };
      const timeout = window.setTimeout(() => complete(false), 8000);
      image.onload = () => complete(image.naturalWidth > 0 && image.naturalHeight > 0);
      image.onerror = () => complete(false);
      image.src = asset.url;
    });
    if (readable) return true;
    if (attempt < 2) await new Promise<void>((resolve) => window.setTimeout(resolve, 250 * (attempt + 1)));
  }

  return false;
  } finally {
    asset.revoke();
  }
}

export function PerfilPage() {
  const { session } = usePlatformSession();
  const { municipality, scopeId, name: municipalityName, tenantSettingsCompat } = useMunicipality();
  const { authenticatedEmail, authenticatedUserId, authenticatedProfileId, updateEmail, updatePassword } = useAuthGateway();
  const { getUserProfile, saveUserProfile, institutions, getInstitutionSettings } = usePlatformData();
  const { hiddenItems, loading: menuPrefsLoading, setItemHidden } = useUserMenuPreferences();
  const staffMunicipalityId = session.municipalityId || session.tenantId;
  const canInformMunicipalPosition = municipalPositionRoles.includes(session.role) && Boolean(staffMunicipalityId) && session.id !== "unknown" && (authenticatedProfileId === session.id || (!authenticatedProfileId && authenticatedUserId === session.id));
  const isMasterRole = session.role === "master_admin" || session.role === "master_ops";
  const brandingUpdatedBy = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(session.id)
    ? session.id
    : session.email || session.name;
  const profileLookupEmail = authenticatedEmail || session.email;
  const profile = getUserProfile(authenticatedProfileId || session.id, profileLookupEmail);
  const profileUserId =
    profile?.userId ||
    authenticatedProfileId ||
    (session.id !== "unknown" ? session.id : authenticatedUserId || "");
  const activeInstitutionId = municipality?.id ?? scopeId ?? session.tenantId ?? null;
  const tenant = institutions.find((item) => item.id === activeInstitutionId) ?? null;
  const tenantSettings = tenantSettingsCompat ?? getInstitutionSettings(activeInstitutionId);
  const [status, setStatus] = useState("");
  const [cepStatus, setCepStatus] = useState("");
  const [accountStatus, setAccountStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [avatarFiles, setAvatarFiles] = useState<UploadedFileItem[]>([]);
  const [avatarDraftDirty, setAvatarDraftDirty] = useState(false);
  const [avatarMaskDiameter, setAvatarMaskDiameter] = useState(DEFAULT_AVATAR_EDITOR_DIAMETER);
  const [section, setSection] = useState<ProfileSection>("visao-geral");
  const avatarObjectUrlRef = useRef<string | null>(null);
  const avatarFrameDirtyRef = useRef(false);
  const avatarFrameEditVersionRef = useRef(0);
  const lastCepLookupRef = useRef("");
  const [masterBranding, setMasterBranding] = useState(() => loadMasterBranding());
  const [platformBranding, setPlatformBranding] = useState<Awaited<ReturnType<typeof loadPlatformBranding>> | null>(null);
  const platformBrandingLoadedRef = useRef(false);
  const [masterHeaderPersistedUrl, setMasterHeaderPersistedUrl] = useState("");
  const [masterFooterPersistedUrl, setMasterFooterPersistedUrl] = useState("");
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
    scale: masterBranding.headerLogoScale ?? 1,
    offsetX: masterBranding.headerLogoOffsetX ?? 0,
    offsetY: masterBranding.headerLogoOffsetY ?? 0,
  });
  const [draftMasterFooterConfig, setDraftMasterFooterConfig] = useState({
    scale: masterBranding.footerLogoScale ?? 1,
    offsetX: masterBranding.footerLogoOffsetX ?? 0,
    offsetY: masterBranding.footerLogoOffsetY ?? 0,
  });
  const [masterHeaderStatus, setMasterHeaderStatus] = useState("");
  const [masterFooterStatus, setMasterFooterStatus] = useState("");
  const [masterLogoSaving, setMasterLogoSaving] = useState<InstitutionalLogoConfigVariant | null>(null);
  const withTimeoutLogged = async <T,>(label: string, promise: Promise<T>, ms = 20000): Promise<T> => {
    console.log("[FinalState] Iniciando etapa", { label, ms });
    try {
      return await new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          reject(new Error(`Timeout: ${label}`));
        }, ms);
        promise
          .then((result) => {
            window.clearTimeout(timer);
            resolve(result);
          })
          .catch((error) => {
            window.clearTimeout(timer);
            reject(error);
          });
      });
    } catch (error) {
      console.error("[Timeout]", { label, error });
      throw error;
    }
  };
  const [form, setForm] = useState({
    fullName: session.name,
    email: session.email,
    phone: "",
    cpfCnpj: "",
    rg: "",
    birthDate: "",
    professionalType: "",
    registrationNumber: "",
    companyName: "",
    addressLine: "",
    addressNumber: "",
    addressComplement: "",
    neighborhood: "",
    city: "",
    state: "",
    zipCode: "",
    avatarUrl: "",
    avatarScale: 1,
    avatarOffsetX: 0,
    avatarOffsetY: 0,
    useAvatarInHeader: false,
    bio: "",
  });
  const [accountForm, setAccountForm] = useState({
    currentEmail: authenticatedEmail ?? session.email,
    nextEmail: authenticatedEmail ?? session.email,
    currentPassword: "",
    nextPassword: "",
    confirmPassword: "",
  });

  const menuPreferencesCatalog: {
    key: MenuPreferenceKey;
    label: string;
    description: string;
  }[] = [
    { key: "notifications", label: "Notificações", description: "Alertas e avisos institucionais." },
    { key: "history", label: "Histórico", description: "Linha do tempo das atividades do usuário." },
    { key: "legislation", label: "Legislação", description: "Referências e normas da prefeitura." },
    { key: "finance", label: "Financeiro", description: "Acesso rápido às rotinas financeiras." },
    { key: "external", label: "Acesso Externo", description: "Portal para protocolos de profissionais externos." },
    { key: "protocols", label: "Protocolos", description: "Atalhos de fluxo e criação de protocolos." },
    { key: "analysis", label: "Análise", description: "Fila de análise técnica e etapas de revisão." },
  ];

  useEffect(() => {
    if (!isMasterRole) {
      platformBrandingLoadedRef.current = false;
      return;
    }
    if (platformBrandingLoadedRef.current) return;
    platformBrandingLoadedRef.current = true;
    let active = true;
    const loadRemote = async () => {
      try {
        const remote = await loadPlatformBranding();
        if (active) setPlatformBranding(remote);
      } catch {
        if (active) setPlatformBranding(null);
      }
    };
    void loadRemote();
    return () => {
      active = false;
    };
  }, [isMasterRole]);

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
    return () => {
      if (avatarObjectUrlRef.current) {
        URL.revokeObjectURL(avatarObjectUrlRef.current);
      }
    };
  }, []);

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
      if (!hasLocalHeader && !isRenderablePreviewUrl(currentHeaderPreview) && url) {
        setDraftMasterHeaderLogoFiles(imageFiles(url, "master-header-logo"));
      }
    });

    void resolveUrl(footerRaw).then((url) => {
      if (url && url !== masterFooterPersistedUrl) {
        setMasterFooterPersistedUrl(url);
      }
      if (!hasLocalFooter && !isRenderablePreviewUrl(currentFooterPreview) && url) {
        setDraftMasterFooterLogoFiles(imageFiles(url, "master-footer-logo"));
      }
    });
  }, [
    draftMasterFooterLogoFiles,
    draftMasterHeaderLogoFiles,
    isMasterRole,
    masterFooterPersistedUrl,
    masterHeaderPersistedUrl,
    platformBranding,
  ]);

  useEffect(() => {
    if (!profile) return;

    setForm((current) => ({
      ...current,
      fullName: profile.fullName,
      email: profile.email,
      phone: profile.phone,
      cpfCnpj: profile.cpfCnpj,
      rg: profile.rg,
      birthDate: profile.birthDate,
      professionalType: profile.professionalType,
      registrationNumber: profile.registrationNumber,
      companyName: profile.companyName,
      addressLine: profile.addressLine,
      addressNumber: profile.addressNumber,
      addressComplement: profile.addressComplement,
      neighborhood: profile.neighborhood,
      city: profile.city,
      state: profile.state,
      zipCode: profile.zipCode,
      ...(avatarDraftDirty || avatarFrameDirtyRef.current || saving
        ? {}
        : {
            avatarUrl: profile.avatarUrl,
            avatarScale: profile.avatarScale ?? 1,
            avatarOffsetX: profile.avatarOffsetX ?? 0,
            avatarOffsetY: profile.avatarOffsetY ?? 0,
            useAvatarInHeader: Boolean(profile.avatarUrl || profile.avatarStorageRef),
          }),
      bio: profile.bio,
    }));

    if (avatarDraftDirty || avatarFrameDirtyRef.current || saving) return;

    // O registro persistente no R2 é a fonte de verdade, inclusive quando
    // avatar_url legado está vazio ou contém uma prévia temporária do navegador.
    const savedAvatarDisplayUrl = resolveProfileAvatarDisplayUrl(profile);
    if (savedAvatarDisplayUrl && !/^(?:blob:|data:)/i.test(savedAvatarDisplayUrl)) {
      setAvatarFiles([
        {
          id: "avatar-atual",
          fileName: "foto-perfil",
          mimeType: "image/*",
          sizeLabel: "imagem salva",
          previewUrl: savedAvatarDisplayUrl,
        },
      ]);
    } else {
      setAvatarFiles([]);
    }
  }, [avatarDraftDirty, saving, profile]);

  useEffect(() => {
    setDraftMasterHeaderConfig({
      scale: masterBranding.headerLogoScale ?? 1,
      offsetX: masterBranding.headerLogoOffsetX ?? 0,
      offsetY: masterBranding.headerLogoOffsetY ?? 0,
    });
    setDraftMasterFooterConfig({
      scale: masterBranding.footerLogoScale ?? 1,
      offsetX: masterBranding.footerLogoOffsetX ?? 0,
      offsetY: masterBranding.footerLogoOffsetY ?? 0,
    });
    setMasterFooterText(masterBranding.footerText ?? "");
  }, [masterBranding]);

  useEffect(() => {
    if (platformBranding?.headerLogoFileName.endsWith("-enquadrado.png")) {
      setDraftMasterHeaderConfig({ scale: 1, offsetX: 0, offsetY: 0 });
    }
    if (platformBranding?.footerLogoFileName.endsWith("-enquadrado.png")) {
      setDraftMasterFooterConfig({ scale: 1, offsetX: 0, offsetY: 0 });
    }
  }, [platformBranding?.headerLogoFileName, platformBranding?.footerLogoFileName]);

  useEffect(() => {
    setAccountForm((current) => ({
      ...current,
      currentEmail: authenticatedEmail ?? session.email,
      nextEmail: authenticatedEmail ?? session.email,
    }));
  }, [authenticatedEmail, session.email]);

  const setField = (field: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleAvatarFilesSelected = (files: UploadedFileItem[]) => {
    const nextFile = files[0];
    if (!nextFile) {
      setAvatarFiles([]);
      setAvatarDraftDirty(true);
      setStatus("Remoção da foto preparada. Clique em “Salvar ajustes da foto” para confirmar.");
      setForm((current) => ({
        ...current,
        avatarUrl: "",
        avatarScale: 1,
        avatarOffsetX: 0,
        avatarOffsetY: 0,
      }));
      return;
    }

    if (!nextFile.mimeType.startsWith("image/")) {
      setStatus("Selecione uma imagem JPG, PNG ou WEBP para a foto de perfil.");
      return;
    }

    if (nextFile.file && nextFile.file.size > 12 * 1024 * 1024) {
      setStatus("A foto de perfil deve ter no máximo 12 MB.");
      return;
    }

    const selectedFiles = files.slice(0, 1);
    setAvatarFiles(selectedFiles);
    setAvatarDraftDirty(Boolean(nextFile.file));
    if (nextFile.file) setForm((current) => ({ ...current, useAvatarInHeader: true }));
    setStatus(
      nextFile.file
        ? "Pré-visualização pronta. A foto ainda não foi salva; clique em “Salvar ajustes da foto”."
        : "",
    );
    setForm((current) => ({
      ...current,
      avatarScale: nextFile.file ? 1 : current.avatarScale,
      avatarOffsetX: nextFile.file ? 0 : current.avatarOffsetX,
      avatarOffsetY: nextFile.file ? 0 : current.avatarOffsetY,
    }));
  };

  useEffect(() => {
    const cep = form.zipCode.replace(/\D/g, "");
    if (cep.length !== 8 || cep === lastCepLookupRef.current) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void (async () => {
        try {
          const address = await lookupCepAddress(cep);
          lastCepLookupRef.current = cep;

          if (!address) {
            setCepStatus("CEP não encontrado. Confira o número informado.");
            return;
          }

          setForm((current) => ({
            ...current,
            zipCode: formatCep(cep),
            addressLine: current.addressLine || address.street,
            neighborhood: current.neighborhood || address.neighborhood,
            city: current.city || address.city,
            state: current.state || address.state,
            addressComplement: current.addressComplement || address.complement,
          }));
          setCepStatus("Endereço preenchido automaticamente pelo CEP.");
        } catch (lookupError) {
          setCepStatus(lookupError instanceof Error ? lookupError.message : "Não foi possível consultar o CEP agora.");
        }
      })();
    }, 350);

    return () => window.clearTimeout(timeoutId);
  }, [form.zipCode]);

  const updateAvatarFrame = ({ scale, offsetX, offsetY }: { scale: number; offsetX: number; offsetY: number }) => {
    const referenceRatio = DEFAULT_AVATAR_EDITOR_DIAMETER / Math.max(avatarMaskDiameter, 1);
    avatarFrameEditVersionRef.current += 1;
    avatarFrameDirtyRef.current = true;
    setAvatarDraftDirty(true);
    setStatus("Enquadramento alterado. Clique em “Salvar ajustes da foto” para confirmar no banco.");
    setForm((current) => ({
      ...current,
      avatarScale: scale,
      avatarOffsetX: offsetX * referenceRatio,
      avatarOffsetY: offsetY * referenceRatio,
    }));
  };

  // Ajustes da foto e do cabeçalho são confirmados juntos por handleSubmit.
  // Não fazer gravações automáticas separadas: poderiam sobrescrever a foto.

  const setAccountField = (field: keyof typeof accountForm, value: string) => {
    setAccountForm((current) => ({ ...current, [field]: value }));
  };

  const updateMasterLogoFrame =
    (variant: InstitutionalLogoConfigVariant) =>
    ({ scale, offsetX, offsetY }: { scale: number; offsetX: number; offsetY: number }) => {
      if (variant === "footer") {
        setDraftMasterFooterConfig({ scale, offsetX, offsetY });
        return;
      }
      setDraftMasterHeaderConfig({ scale, offsetX, offsetY });
    };

  const masterHeaderActiveUrl = useMemo(() => {
    const entry = draftMasterHeaderLogoFiles[0];
    const localPreview = entry?.previewUrl ?? "";
    const isLocalPreview = Boolean(entry?.file) || localPreview.startsWith("blob:") || localPreview.startsWith("data:");
    const safeLocal = isLocalPreview && isRenderablePreviewUrl(localPreview) ? localPreview : "";
    return safeLocal || masterHeaderPersistedUrl;
  }, [draftMasterHeaderLogoFiles, masterHeaderPersistedUrl]);

  const masterFooterActiveUrl = useMemo(() => {
    const entry = draftMasterFooterLogoFiles[0];
    const localPreview = entry?.previewUrl ?? "";
    const isLocalPreview = Boolean(entry?.file) || localPreview.startsWith("blob:") || localPreview.startsWith("data:");
    const safeLocal = isLocalPreview && isRenderablePreviewUrl(localPreview) ? localPreview : "";
    return safeLocal || masterFooterPersistedUrl;
  }, [draftMasterFooterLogoFiles, masterFooterPersistedUrl]);

  const previewMasterHeaderBranding = useMemo(() => {
    const draftLogoUrl = masterHeaderActiveUrl || "";
    const nextState = updateMasterBranding(masterBranding, {
      logoUrl: isRenderablePreviewUrl(draftLogoUrl) ? draftLogoUrl : masterBranding.logoUrl,
      headerLogoUrl: isRenderablePreviewUrl(draftLogoUrl) ? draftLogoUrl : masterBranding.headerLogoUrl,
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
    const nextState = updateMasterBranding(masterBranding, {
      logoUrl: isRenderablePreviewUrl(draftLogoUrl) ? draftLogoUrl : masterBranding.logoUrl,
      footerLogoUrl: isRenderablePreviewUrl(draftLogoUrl) ? draftLogoUrl : masterBranding.footerLogoUrl,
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

  const handleConfirmMasterLogo = async (variant: InstitutionalLogoConfigVariant) => {
    try {
      setMasterHeaderStatus("");
      setMasterFooterStatus("");
      setMasterLogoSaving(variant);
      const draftFiles = variant === "footer" ? draftMasterFooterLogoFiles : draftMasterHeaderLogoFiles;
      const frame = variant === "footer" ? draftMasterFooterConfig : draftMasterHeaderConfig;
      const logoUrl = variant === "footer" ? masterFooterActiveUrl : masterHeaderActiveUrl;
      const existingObjectKey = variant === "footer"
        ? platformBranding?.footerLogoObjectKey || ""
        : platformBranding?.headerLogoObjectKey || "";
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
      if (draftFiles[0]?.file && !draftFiles[0].previewUrl) {
        throw new Error("Não foi possível ler o arquivo selecionado. Selecione a imagem novamente.");
      }

      if (isRenderablePreviewUrl(logoUrl)) {
        const croppedFile = await createCroppedMasterLogoFile({
          sourceUrl: logoUrl,
          objectKey: draftFiles[0]?.file ? undefined : existingObjectKey,
          fileName: draftFiles[0]?.fileName || "logo-master",
          scale: frame.scale,
          offsetX: frame.offsetX,
          offsetY: frame.offsetY,
        });
        const assetKey = variant === "footer" ? "footer-logo" : "header-logo";
        const uploaded = await withTimeoutLogged(
          "upload master",
          uploadPlatformBrandingAsset({
            file: croppedFile,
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

      const existingFileName =
        platformBranding && variant === "header"
          ? platformBranding.headerLogoFileName || ""
          : platformBranding?.footerLogoFileName || "";
      const existingMimeType =
        platformBranding && variant === "header"
          ? platformBranding.headerLogoMimeType || ""
          : platformBranding?.footerLogoMimeType || "";
      const existingPublicUrl =
        platformBranding && variant === "header"
          ? platformBranding.headerLogoUrl || ""
          : platformBranding?.footerLogoUrl || "";

      const nextPublicUrlForSave = nextObjectKey ? "" : existingPublicUrl;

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
          headerLogoScale: variant === "header" ? 1 : draftMasterHeaderConfig.scale,
          headerLogoOffsetX: variant === "header" ? 0 : draftMasterHeaderConfig.offsetX,
          headerLogoOffsetY: variant === "header" ? 0 : draftMasterHeaderConfig.offsetY,
          headerLogoFrameMode: masterBranding.headerLogoFrameMode,
          headerLogoFitMode: masterBranding.headerLogoFitMode,
          footerLogoScale: variant === "footer" ? 1 : draftMasterFooterConfig.scale,
          footerLogoOffsetX: variant === "footer" ? 0 : draftMasterFooterConfig.offsetX,
          footerLogoOffsetY: variant === "footer" ? 0 : draftMasterFooterConfig.offsetY,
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
          throw new Error("Logo salvo, mas a visualização ainda não pôde ser confirmada. Tente abrir o perfil novamente.");
        }
      }

      if (isRenderablePreviewUrl(nextPublicUrl)) {
        if (variant === "footer") {
          setMasterFooterPersistedUrl(nextPublicUrl);
        } else {
          setMasterHeaderPersistedUrl(nextPublicUrl);
        }
      }

      try {
        const remote = await withTimeoutLogged("reload platform_branding", loadPlatformBranding(), 15000);
        setPlatformBranding(remote);
      } catch {
        // no-op
      }

      const persistedUrl = nextPublicUrl || (isRenderablePreviewUrl(logoUrl) ? logoUrl : "");
      const safePersistedUrl = isRenderablePreviewUrl(persistedUrl) ? persistedUrl : "";
      const updated = updateMasterBranding(masterBranding, {
        logoUrl: safePersistedUrl || masterBranding.logoUrl,
        headerLogoUrl:
          variant === "header" && safePersistedUrl ? safePersistedUrl : masterBranding.headerLogoUrl,
        footerLogoUrl:
          variant === "footer" && safePersistedUrl ? safePersistedUrl : masterBranding.footerLogoUrl,
        logoAlt: "Logo institucional do SIGAPRO",
        logoUpdatedAt: new Date().toISOString(),
        logoUpdatedBy: brandingUpdatedBy,
        footerText: masterFooterText,
        headerLogoScale: variant === "header" ? 1 : draftMasterHeaderConfig.scale,
        headerLogoOffsetX: variant === "header" ? 0 : draftMasterHeaderConfig.offsetX,
        headerLogoOffsetY: variant === "header" ? 0 : draftMasterHeaderConfig.offsetY,
        footerLogoScale: variant === "footer" ? 1 : draftMasterFooterConfig.scale,
        footerLogoOffsetX: variant === "footer" ? 0 : draftMasterFooterConfig.offsetX,
        footerLogoOffsetY: variant === "footer" ? 0 : draftMasterFooterConfig.offsetY,
      });

      setMasterBranding(updated);
      const nextLogoPreview =
        nextPublicUrl ||
        updated.logoUrl ||
        "";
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
        setMasterFooterStatus("Enquadramento do rodapé salvo na imagem final.");
      } else {
        setMasterHeaderStatus("Enquadramento do cabeçalho salvo na imagem final.");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível atualizar o logo agora.";
      if (variant === "footer") {
        setMasterFooterStatus(message);
      } else {
        setMasterHeaderStatus(message);
      }
    } finally {
      setMasterLogoSaving(null);
    }
  };

  const handleUpdateEmail = async () => {
    setAccountStatus("");
    if (!accountForm.nextEmail.trim()) {
      setAccountStatus("Informe o novo e-mail da conta.");
      return;
    }

    const result = await updateEmail(accountForm.nextEmail);
    if (!result.ok) {
      setAccountStatus(result.message || "Não foi possível atualizar o e-mail.");
      return;
    }

    await saveUserProfile({
      ...(profile ?? {
        userId: profileUserId || session.id,
        fullName: form.fullName,
        email: form.email,
        phone: form.phone,
        cpfCnpj: form.cpfCnpj,
        rg: form.rg,
        birthDate: form.birthDate,
        professionalType: form.professionalType,
        registrationNumber: form.registrationNumber,
        companyName: form.companyName,
        addressLine: form.addressLine,
        addressNumber: form.addressNumber,
        addressComplement: form.addressComplement,
        neighborhood: form.neighborhood,
        city: form.city,
        state: form.state,
        zipCode: form.zipCode,
        avatarUrl: form.avatarUrl,
        avatarScale: form.avatarScale,
        avatarOffsetX: form.avatarOffsetX,
        avatarOffsetY: form.avatarOffsetY,
        useAvatarInHeader: form.useAvatarInHeader,
        bio: form.bio,
      }),
      email: accountForm.nextEmail.trim().toLowerCase(),
    });

    setForm((current) => ({ ...current, email: accountForm.nextEmail.trim().toLowerCase() }));
    setAccountStatus(result.message || "Solicitação de troca de e-mail enviada.");
  };

  const handleUpdatePassword = async () => {
    setAccountStatus("");
    if (!accountForm.currentPassword) {
      setAccountStatus("Informe a senha atual.");
      return;
    }
    if (accountForm.nextPassword.length < 8) {
      setAccountStatus("A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (accountForm.nextPassword !== accountForm.confirmPassword) {
      setAccountStatus("A confirmação da senha não confere.");
      return;
    }

    const result = await updatePassword(accountForm.nextPassword, accountForm.currentPassword);
    if (!result.ok) {
      setAccountStatus(result.message || "Não foi possível atualizar a senha.");
      return;
    }

    setAccountForm((current) => ({
      ...current,
      currentPassword: "",
      nextPassword: "",
      confirmPassword: "",
    }));
    setAccountStatus(result.message || "Senha atualizada com sucesso.");
  };

  const handleSubmit = async (event: FormEvent, avatarOverride?: UploadedFileItem[]) => {
    event.preventDefault();
    if (saving) return;
    const editVersion = avatarFrameEditVersionRef.current;
    setSaving(true);
    setStatus("");

    try {
      const stableSessionUserId = session.id && session.id !== "unknown" ? session.id : "";
      const userId = profileUserId || stableSessionUserId || authenticatedUserId || "";
      if (!userId || userId === "unknown") {
        setStatus("Não foi possível identificar a conta atual para vincular os dados salvos.");
        return;
      }

      const effectiveAvatarFiles = avatarOverride ?? avatarFiles;
      let avatarUrl = avatarDraftDirty && effectiveAvatarFiles.length === 0
        ? ""
        : effectiveAvatarFiles[0]?.previewUrl ?? form.avatarUrl;
      let avatarStorageRef = avatarDraftDirty && effectiveAvatarFiles.length === 0
        ? ""
        : profile?.avatarStorageRef || profile?.avatarUrl || form.avatarUrl;
      const avatarUploadFile = effectiveAvatarFiles[0]?.file;
      const avatarScale = form.avatarScale;
      const avatarOffsetX = form.avatarOffsetX;
      const avatarOffsetY = form.avatarOffsetY;

      if (avatarUploadFile) {
        try {
          setStatus("Enviando a foto ao SIGAPRO Nuvem...");
          const uploaded = await uploadFileToStorage({
            bucket: "profile-assets",
            tenantId: activeInstitutionId,
            platformScope: isMasterRole,
            userId,
            file: avatarUploadFile,
            folder: "avatars",
          });
          avatarStorageRef = uploaded.persistentRef;
          // Nunca persistir blob:/data: do preview local como URL de foto.
          // O backend não publica avatares no CDN; a referência R2 é estável.
          avatarUrl = resolveProfileAvatarDisplayUrl({ avatarStorageRef });
          if (!avatarUrl) {
            throw new Error("Não foi possível validar a referência permanente da foto enviada.");
          }
        } catch (error) {
          setStatus(error instanceof Error ? error.message : "Falha ao enviar a foto ao armazenamento SIGAPRO.");
          return;
        }
      }

      // Recuperar também perfis históricos cujo avatar_url não foi preenchido,
      // sem gravar outro blob temporário quando o usuário editar dados ou enquadramento.
      if (!avatarUploadFile) {
        const stableAvatarUrl = resolveProfileAvatarDisplayUrl({ avatarStorageRef });
        if (stableAvatarUrl) avatarUrl = stableAvatarUrl;
      }
      if (/^(?:blob:|data:)/i.test(avatarUrl)) avatarUrl = "";

      const resolvedFullName = form.fullName.trim() || profile?.fullName || session.name || "Usuário autenticado";
      const resolvedEmail = normalizeProfileEmail(form.email || profile?.email || authenticatedEmail || session.email);

      // Foto cadastrada aparece automaticamente em todos os avatares.
      // O valor legado false não pode esconder imagens salvas de contas antigas.
      const showPhotoInHeader = Boolean(avatarUrl || avatarStorageRef);
      const nextProfile: UserProfile = {
        userId,
        fullName: resolvedFullName,
        email: resolvedEmail,
        phone: form.phone,
        cpfCnpj: form.cpfCnpj,
        rg: form.rg,
        birthDate: form.birthDate,
        professionalType: form.professionalType,
        registrationNumber: form.registrationNumber,
        companyName: form.companyName,
        addressLine: form.addressLine,
        addressNumber: form.addressNumber,
        addressComplement: form.addressComplement,
        neighborhood: form.neighborhood,
        city: form.city,
        state: form.state,
        zipCode: form.zipCode,
        avatarUrl,
        avatarStorageRef,
        avatarScale,
        avatarOffsetX,
        avatarOffsetY,
        useAvatarInHeader: showPhotoInHeader,
        bio: form.bio,
      };

      // Ajustar a foto não deve sobrescrever endereço, documentos ou dados
      // profissionais que possam ter sido atualizados em outra tela.
      if (section === "foto-identidade" && profile) {
        Object.assign(nextProfile, {
          ...profile,
          userId,
          avatarUrl,
          avatarStorageRef,
          avatarScale,
          avatarOffsetX,
          avatarOffsetY,
          useAvatarInHeader: showPhotoInHeader,
        });
      }

      setStatus("Confirmando foto e preferências no SIGAPRO...");
      const savedProfile = await saveUserProfile(nextProfile);
      const savedAvatarUrl = resolveProfileAvatarDisplayUrl({
        avatarStorageRef: savedProfile.avatarStorageRef || avatarStorageRef,
        avatarUrl: savedProfile.avatarUrl || avatarUrl,
      });
      // Novo upload só é sucesso quando a imagem gravada volta a abrir, sem
      // usar blob local como prova. Alterações apenas do enquadramento não
      // precisam repetir a consulta da imagem.
      if (savedAvatarUrl && section === "foto-identidade") setStatus("Verificando a leitura da foto salva...");
      const avatarReadConfirmed = !savedAvatarUrl ||
        (!(avatarUploadFile || section === "foto-identidade") || await confirmSavedAvatarReadable(savedAvatarUrl));
      if (avatarReadConfirmed) {
        setAvatarDraftDirty(false);
        if (avatarFrameEditVersionRef.current === editVersion) avatarFrameDirtyRef.current = false;
      }
      if (savedAvatarUrl && avatarReadConfirmed) {
        setAvatarFiles([
          {
            id: `avatar-saved-${crypto.randomUUID()}`,
            fileName: "foto-perfil",
            mimeType: "image/*",
            sizeLabel: "imagem salva",
            previewUrl: savedAvatarUrl,
          },
        ]);
      } else if (!savedAvatarUrl) {
        setAvatarFiles([]);
      }
      setForm((current) => ({
        ...current,
        fullName: savedProfile.fullName || resolvedFullName,
        email: savedProfile.email || resolvedEmail,
        avatarUrl: avatarReadConfirmed ? savedAvatarUrl : current.avatarUrl,
        avatarScale: savedProfile.avatarScale ?? avatarScale,
        avatarOffsetX: savedProfile.avatarOffsetX ?? avatarOffsetX,
        avatarOffsetY: savedProfile.avatarOffsetY ?? avatarOffsetY,
        useAvatarInHeader: avatarReadConfirmed ? Boolean(savedAvatarUrl) : current.useAvatarInHeader,
      }));
      setStatus(
        avatarReadConfirmed
          ? section === "foto-identidade"
            ? savedAvatarUrl
              ? "Foto, enquadramento e exibição confirmados no perfil institucional."
              : "Preferências salvas. Nenhuma foto de perfil está cadastrada."
            : "Dados do perfil confirmados no banco institucional."
          : "A foto foi registrada no perfil, mas o servidor não confirmou sua leitura após o upload. Não foi possível validar a exibição após F5.",
      );
    } catch (error) {
      setStatus(
        error instanceof Error
          ? `Não foi possível salvar o perfil no banco oficial: ${error.message}`
          : "Não foi possível salvar o perfil no banco oficial.",
      );
    } finally {
      setSaving(false);
    }
  };

  const navItems = [
    { value: "visao-geral", label: "Visão geral", helper: "Resumo e atalhos" },
    { value: "dados-pessoais", label: "Dados pessoais", helper: "Contato e identificação" },
    { value: "foto-identidade", label: "Foto e identidade", helper: "Imagem, corte e exibição" },
    { value: "dados-profissionais", label: "Dados profissionais", helper: "Registro e atuação" },
    { value: "conta-seguranca", label: "Conta e segurança", helper: "Acesso e proteção" },
    ...(canInformMunicipalPosition ? [{ value: "cargo-funcao", label: "Cargo / função", helper: "Identificação institucional" }] : []),
    { value: "vinculos", label: "Vínculos institucionais", helper: "Prefeitura, cargo e papel" },
    { value: "historico", label: "Histórico", helper: "Ações recentes da conta" },
  ] as const;

  const avatarPreviewSourceUrl =
    avatarFiles[0]?.previewUrl ||
    (avatarDraftDirty
      ? ""
      : resolveProfileAvatarDisplayUrl({
          avatarUrl: form.avatarUrl,
          avatarStorageRef: profile?.avatarStorageRef,
        }));
  const avatarPreviewUrl = useAuthorizedAvatarUrl(avatarPreviewSourceUrl, authenticatedUserId || authenticatedProfileId);
  const avatarPreviewCrop = useMemo(
    () => ({
      scale: form.avatarScale,
      offsetX: form.avatarOffsetX,
      offsetY: form.avatarOffsetY,
      editorSize: DEFAULT_AVATAR_EDITOR_DIAMETER,
    }),
    [form.avatarOffsetX, form.avatarOffsetY, form.avatarScale],
  );

  const displayFullName = formatDisplayText(form.fullName || session.name, "name", {
    fallback: "Usuário institucional",
    maxLength: 38,
  });
  const displayProfessionalRole = humanizeRoleLabel(form.professionalType || session.role, "Não informado");
  const displayTechnicalProfile = formatDisplayText(session.role, "role", {
    fallback: "Perfil não informado",
    maxLength: 28,
  });
  const displayCurrentEmail = formatDisplayText(accountForm.currentEmail || session.email, "email", {
    fallback: "E-mail não informado",
    maxLength: 28,
  });
  const displayMunicipalityName = formatDisplayText(municipalityName || tenant?.name, "municipality", {
    fallback: "Não vinculada",
    maxLength: 48,
  });
  const displaySecretariat = formatDisplayText(tenantSettings?.secretariaResponsavel, "generic", {
    fallback: "Não informada",
    maxLength: 42,
  });
  const displayInstitutionEmail = formatDisplayText(tenantSettings?.email, "email", {
    fallback: "Não informado",
    maxLength: 28,
  });
  const displayRegistrationNumber = formatDisplayText(form.registrationNumber, "generic", {
    fallback: "Não informado",
    maxLength: 24,
  });
  const professionalDataState = form.registrationNumber ? displayRegistrationNumber : "Não informado";

  const profileSummary = [
    {
      label: "Nome",
      value: form.fullName.trim() || session.name || displayFullName,
      helper: "Identificação principal da conta.",
    },
    {
      label: "Perfil",
      value: displayProfessionalRole,
      helper: "Exibição nos fluxos institucionais.",
    },
    {
      label: "Contato",
      value: formatDisplayText(form.phone, "generic", {
        fallback: "Telefone não informado",
        maxLength: 26,
      }),
      helper: displayCurrentEmail,
    },
    {
      label: "Secretaria",
      value: displaySecretariat,
      helper: "Área institucional associada ao acesso.",
    },
  ] as const;

  const quickActions = [
    { label: "Atualizar dados pessoais", value: "dados-pessoais" },
    { label: "Atualizar dados profissionais", value: "dados-profissionais" },
    { label: "Gerenciar conta e senha", value: "conta-seguranca" },
  ] as const;

  const statusIsError = /não foi possível|não confirmou|não foi validada|não foi salva|falha|erro|permission denied|indisponível|inválid/i.test(status);
  const statusMessage = status ? (
    <div
      className={cn(
        "rounded-2xl border px-4 py-3 text-sm",
        statusIsError
          ? "border-rose-200 bg-rose-50 text-rose-700"
          : "border-emerald-100 bg-emerald-50 text-emerald-700",
      )}
    >
      {status}
    </div>
  ) : null;

  const historyItems = useMemo(
    () => [
      {
        id: "perfil",
        title: "Perfil institucional ativo",
        detail: `Acesso principal com perfil ${displayTechnicalProfile}.`,
        at: "Agora",
      },
      {
        id: "conta",
        title: "Canal da conta",
        detail: displayCurrentEmail,
        at: "Conta atual",
      },
      {
        id: "vinculo",
        title: "Vínculo institucional",
        detail: displayMunicipalityName,
        at: "Prefeitura vinculada",
      },
    ],
    [displayCurrentEmail, displayMunicipalityName, displayTechnicalProfile],
  );

  return (
    <PortalFrame eyebrow="MEU PERFIL" title="Conta, identidade e vínculos institucionais">
      <style>{`
        html body #profile-preview-topbar-card,
        html body #profile-master-header-card,
        html body #profile-master-footer-card {
          background: #020617 !important;
          background-color: #020617 !important;
          border-color: #334155 !important;
          color: #ffffff !important;
          -webkit-text-fill-color: #ffffff !important;
        }

        html body #profile-preview-topbar-title,
        html body #profile-master-header-title,
        html body #profile-master-header-brand,
        html body #profile-master-footer-title {
          color: #ffffff !important;
          -webkit-text-fill-color: #ffffff !important;
          opacity: 1 !important;
          visibility: visible !important;
          filter: none !important;
          mix-blend-mode: normal !important;
        }

        html body #profile-preview-topbar-copy,
        html body #profile-master-header-copy,
        html body #profile-master-header-meta,
        html body #profile-master-footer-copy,
        html body #profile-master-footer-card p {
          color: #e2e8f0 !important;
          -webkit-text-fill-color: #e2e8f0 !important;
          opacity: 1 !important;
          visibility: visible !important;
          filter: none !important;
          mix-blend-mode: normal !important;
        }

        html body #profile-preview-topbar-card svg,
        html body #profile-master-header-card svg,
        html body #profile-master-footer-card svg {
          color: #ffffff !important;
          stroke: #ffffff !important;
          opacity: 1 !important;
          visibility: visible !important;
        }
      `}</style>
      <PageShell className="sig-personal-profile-v98">
        <PageHero
          eyebrow="Conta do usuário"
          title="Gerencie seus dados pessoais, profissionais e de acesso"
          description="Organize identidade, vínculos institucionais e segurança da conta em uma estrutura mais clara e agradável."
          icon={UserRound}
        />

        <InternalTabs
          items={navItems as unknown as Array<{ value: string; label: string; helper?: string }>}
          value={section}
          onChange={(value) => setSection(value as ProfileSection)}
          urlParam="secao"
          persistInUrl
        />

        {section === "visao-geral" ? (
          <>
            {canInformMunicipalPosition && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"><div className="min-w-0"><p className="text-xs text-slate-500 dark:text-slate-300">Cargo / função</p><p className="break-words font-semibold">{session.title || "Cargo ainda não cadastrado"}</p></div><Button type="button" variant="outline" onClick={() => setSection("cargo-funcao")}>Informar ou atualizar cargo</Button></div>}
            <PageStatsRow className="xl:grid-cols-4">
              <StatCard
                label="Perfil"
                value={displayTechnicalProfile}
                description="Permissão ativa na plataforma"
                icon={ShieldPlus}
                tone="default"
                valueTitle={displayProfessionalRole}
                valueClassName="line-clamp-1 text-[1.15rem] sm:text-[1.22rem]"
              />
              <StatCard
                label="Prefeitura vinculada"
                value={displayMunicipalityName}
                description="Vínculo institucional em uso"
                icon={Building2}
                tone="blue"
                valueTitle={municipalityName || tenant?.name || "Não vinculada"}
                valueClassName="line-clamp-2 text-[1.08rem] sm:text-[1.16rem]"
              />
              <StatCard
                label="Dados profissionais"
                value={professionalDataState}
                description="Registro usado nos fluxos técnicos"
                icon={IdCard}
                tone="amber"
                valueTitle={form.registrationNumber || "Não informado"}
                valueClassName={form.registrationNumber ? "line-clamp-1 text-[1.15rem] sm:text-[1.22rem]" : "line-clamp-1 text-[1.02rem] font-medium text-slate-500 sm:text-[1.08rem]"}
              />
              <StatCard
                label="Conta verificada"
                value={displayCurrentEmail}
                description="Canal principal da conta"
                icon={Mail}
                tone="emerald"
                valueTitle={accountForm.currentEmail || "Sem e-mail"}
                valueClassName="line-clamp-1 text-[1.08rem] sm:text-[1.15rem]"
              />
            </PageStatsRow>

            <SectionCard
              title="Preferências do menu"
              description="Escolha quais atalhos opcionais aparecem no menu lateral. Itens essenciais permanecem visíveis."
              icon={Settings2}
            >
              <div className="space-y-3">
                {menuPreferencesCatalog.map((item) => {
                  const isHidden = hiddenItems.includes(item.key);
                  return (
                    <div
                      key={item.key}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white/80 px-4 py-3 shadow-sm"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">{item.label}</p>
                        <p className="text-xs text-slate-500">{item.description}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">
                          {isHidden ? "Oculto" : "Visível"}
                        </span>
                        <Switch
                          checked={!isHidden}
                          disabled={menuPrefsLoading}
                          onCheckedChange={async (checked) => {
                            await setItemHidden(item.key, !checked);
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </SectionCard>

            <PageMainGrid>
              <PageMainContent>
                <SectionCard title="Resumo do perfil" description="Identidade, vínculo institucional e dados mais usados na rotina.">
                  <div className="grid gap-4 md:grid-cols-2">
                    {profileSummary.map((item) => (
                      <div key={item.label} data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                        <p className="sig-label">{item.label}</p>
                        <p className="sig-fit-title mt-2 line-clamp-2 text-base font-semibold leading-6 text-slate-950" title={item.value}>
                          {item.value}
                        </p>
                        <p className="sig-fit-copy mt-1 line-clamp-2 text-sm leading-6 text-slate-500" title={item.helper}>
                          {item.helper}
                        </p>
                      </div>
                    ))}
                  </div>
                </SectionCard>
              </PageMainContent>

              <PageSideContent>
                <SectionCard title="Painel da conta" description="Identidade visual, atalhos e status institucional em uma leitura curta.">
                  <div className="space-y-4">
                    <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                      <p className="sig-label">Foto no cabeçalho</p>
                      <p className="mt-2 text-base font-semibold text-slate-950">{form.avatarUrl ? "Foto exibida automaticamente" : "Aguardando foto cadastrada"}</p>
                      <p className="mt-1 text-sm text-slate-500">A foto salva é exibida no cabeçalho e nos cartões institucionais.</p>
                    </div>

                    <div className="space-y-3">
                      {quickActions.map((action) => (
                        <Button
                          key={action.value}
                          type="button"
                          variant="outline"
                          className="w-full justify-start rounded-2xl"
                          onClick={() => setSection(action.value)}
                        >
                          {action.label}
                        </Button>
                      ))}
                    </div>

                    <div className="grid gap-3">
                      <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="flex items-start justify-between gap-3">
                          <p className="sig-label">Conta verificada</p>
                          <Button type="button" variant="ghost" className="h-8 rounded-xl px-3 text-[11px] font-semibold text-slate-500 hover:text-slate-900" onClick={() => setSection("conta-seguranca")}>
                            Editar
                          </Button>
                        </div>
                        <p className="sig-fit-copy mt-2 text-sm font-semibold leading-6 text-slate-950" title={accountForm.currentEmail || session.email}>
                          {displayCurrentEmail}
                        </p>
                        <p className="mt-1 text-sm text-slate-500">E-mail protegido exibido de forma resumida.</p>
                      </div>
                      <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-white p-4">
                        <div className="flex items-start justify-between gap-3">
                          <p className="sig-label">Prefeitura</p>
                          <Button type="button" variant="ghost" className="h-8 rounded-xl px-3 text-[11px] font-semibold text-slate-500 hover:text-slate-900" onClick={() => setSection("vinculos")}>
                            Editar
                          </Button>
                        </div>
                        <p className="sig-fit-title mt-2 line-clamp-2 text-sm font-semibold leading-6 text-slate-950" title={municipalityName || tenant?.name || "Não vinculada"}>
                          {displayMunicipalityName}
                        </p>
                        <p className="mt-1 text-sm text-slate-500">Vínculo institucional ativo no momento.</p>
                      </div>
                    </div>
                  </div>
                </SectionCard>

              </PageSideContent>
            </PageMainGrid>
          </>
        ) : null}

        {section === "dados-pessoais" ? (
          <SectionCard title="Dados pessoais" description="Identificação, contato e endereço do usuário." icon={UserRound} className="sig-personal-form-v98">
            <form className="space-y-5" onSubmit={handleSubmit}>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="profile-full-name">Nome completo</Label>
                  <Input id="profile-full-name" autoComplete="name" value={form.fullName} onChange={(event) => setField("fullName", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="profile-personal-email">E-mail</Label>
                  <Input id="profile-personal-email" autoComplete="email" value={form.email} onChange={(event) => setField("email", event.target.value)} />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Telefone</Label>
                  <Input value={form.phone} onChange={(event) => setField("phone", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>CPF ou CNPJ</Label>
                  <Input value={form.cpfCnpj} onChange={(event) => setField("cpfCnpj", event.target.value)} />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>RG</Label>
                  <Input value={form.rg} onChange={(event) => setField("rg", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Data de nascimento</Label>
                  <Input type="date" value={form.birthDate} onChange={(event) => setField("birthDate", event.target.value)} />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-[1.4fr_0.6fr]">
                <div className="space-y-2">
                  <Label>Endereço</Label>
                  <Input value={form.addressLine} onChange={(event) => setField("addressLine", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Número</Label>
                  <Input value={form.addressNumber} onChange={(event) => setField("addressNumber", event.target.value)} />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Complemento</Label>
                  <Input value={form.addressComplement} onChange={(event) => setField("addressComplement", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Bairro</Label>
                  <Input value={form.neighborhood} onChange={(event) => setField("neighborhood", event.target.value)} />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-[1fr_0.4fr_0.7fr]">
                <div className="space-y-2">
                  <Label>Cidade</Label>
                  <Input value={form.city} onChange={(event) => setField("city", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>UF</Label>
                  <Input value={form.state} onChange={(event) => setField("state", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>CEP</Label>
                  <Input
                    value={form.zipCode}
                    onChange={(event) => {
                      lastCepLookupRef.current = "";
                      setCepStatus("");
                      setField("zipCode", formatCep(event.target.value));
                    }}
                  />
                </div>
              </div>
              {cepStatus ? (
                <div className="rounded-2xl border border-blue-500/20 bg-blue-500/10 px-4 py-3 text-sm text-blue-700 dark:text-blue-400">
                  {cepStatus}
                </div>
              ) : null}
              {statusMessage}
              <Button type="submit" className="sig-force-dark-action h-11 rounded-2xl bg-slate-950 px-6 !text-white hover:bg-slate-900" disabled={saving}>
                {saving ? "Salvando..." : "Salvar dados pessoais"}
              </Button>
            </form>
          </SectionCard>
        ) : null}

        {section === "foto-identidade" ? (
          <SectionCard title="Foto e identidade" description="Imagem de perfil, corte e exibição institucional." icon={Camera}>
            <div className="space-y-5">
              <FileDropZone
                title="Foto de perfil"
                description="Arraste uma imagem ou selecione um arquivo para personalizar a conta."
                accept="image/*"
                multiple={false}
                allowPreview
                files={avatarFiles}
                onFilesSelected={handleAvatarFilesSelected}
                onFilesRemoved={handleAvatarFilesSelected}
              />

              {avatarFiles[0]?.previewUrl ? (
                <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="mb-4">
                    <p className="text-base font-semibold text-slate-950">Enquadramento</p>
                    <p className="mt-1 text-sm text-slate-500">O preview final é circular e 1:1. A imagem preenche todo o círculo, como em foto de perfil de rede social, sem faixas vazias nem deformação.</p>
                  </div>
                  <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
                    <ImageFrameEditor
                      imageUrl={avatarFiles[0].previewUrl}
                      scale={form.avatarScale}
                      offsetX={form.avatarOffsetX * avatarMaskDiameter / DEFAULT_AVATAR_EDITOR_DIAMETER}
                      offsetY={form.avatarOffsetY * avatarMaskDiameter / DEFAULT_AVATAR_EDITOR_DIAMETER}
                      onChange={updateAvatarFrame}
                      onMetricsChange={({ frameWidth }) => {
                        if (frameWidth > 0) setAvatarMaskDiameter((current) => Math.abs(current - frameWidth) > 0.1 ? frameWidth : current);
                      }}
                      label="Foto do perfil"
                      hint="A imagem preenche todo o círculo. Arraste para escolher o enquadramento e use o zoom se quiser aproximar."
                      fitMode="cover"
                      minScale={1}
                      shape="circle"
                      frameClassName="w-full"
                      wrapperClassName="border-slate-200 bg-white"
                    />
                    <div className="space-y-4 rounded-[24px] border border-slate-200 bg-[linear-gradient(180deg,#f8fbff_0%,#eef4fb_100%)] p-5">
                      <div>
                        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-500">Preview final</p>
                        <p className="mt-1 text-sm leading-6 text-slate-500">Veja como a foto vai aparecer no perfil e no topo da plataforma.</p>
                      </div>
                      <div className="flex items-center gap-4 rounded-[24px] border border-white/80 bg-white/90 p-4 shadow-[0_10px_25px_rgba(15,23,42,0.08)]">
                        <UserAvatar authenticatedOwnerId={authenticatedUserId || authenticatedProfileId}
                          name={form.fullName || session.name}
                          imageUrl={avatarPreviewUrl}
                          size="xl"
                          crop={avatarPreviewCrop}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-base font-semibold text-slate-950" title={form.fullName || session.name}>
                            {form.fullName || session.name}
                          </p>
                          <p className="mt-1 truncate text-sm text-slate-500" title={displayProfessionalRole}>
                            {displayProfessionalRole}
                          </p>
                        </div>
                      </div>
                      <div id="profile-preview-topbar-card" data-profile-dark-card="true" className="rounded-[24px] border border-slate-700 bg-slate-950 p-4 text-white">
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p id="profile-preview-topbar-title" className="text-xs font-semibold uppercase tracking-[0.18em]">Topbar</p>
                            <p id="profile-preview-topbar-copy" className="mt-1 text-sm">{avatarPreviewUrl ? "Foto exibida automaticamente no cabeçalho após salvar." : "Sem foto cadastrada: o topo mostra as iniciais."}</p>
                          </div>
                          <UserAvatar authenticatedOwnerId={authenticatedUserId || authenticatedProfileId}
                            name={form.fullName || session.name}
                            imageUrl={avatarPreviewUrl}
                            size="md"
                            className="border-white/20 bg-white/10"
                            crop={avatarPreviewCrop}
                            fallbackClassName="!bg-[linear-gradient(180deg,#ffffff_0%,#dde7f1_100%)] !text-[#17324a]"
                          />
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                        <p className="text-sm font-semibold text-slate-950">Enquadramento premium</p>
                        <p className="mt-1 text-sm leading-6 text-slate-500">
                          A imagem original é preservada em alta definição; o enquadramento fica salvo separadamente e pode ser reajustado depois.
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    <p className="text-sm font-semibold text-slate-950">Foto institucional no cabeçalho</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Exibição automática após o salvamento. A imagem também aparece nos cartões que identificam a conta;
                      as iniciais são usadas somente quando não há foto disponível.
                    </p>
                  </div>
                </div>
              ) : null}

              {statusMessage}

              <Button type="button" className="sig-force-dark-action h-11 rounded-2xl bg-slate-950 px-6 !text-white hover:bg-slate-900" onClick={(event) => void handleSubmit(event as unknown as FormEvent)} disabled={saving}>
                {saving ? "Salvando..." : "Salvar ajustes da foto"}
              </Button>

              {isMasterRole ? (
                <div className="pt-2">
                  <SectionCard
                    title="Identidade visual do Master"
                    description="Logo de cabeçalho e rodapé exclusivos do ambiente Master."
                    icon={Building2}
                  >
                    <div className="space-y-6">
                      <div id="profile-master-header-card" data-profile-dark-card="true" className="rounded-[22px] border border-slate-700 bg-slate-950 p-5 text-white">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p id="profile-master-header-title" className="text-xs font-semibold uppercase tracking-[0.22em]">Cabeçalho Master</p>
                            <p id="profile-master-header-copy" className="mt-2 text-sm">Pré-visualização do topo institucional.</p>
                          </div>
                          <div className="flex items-center gap-3">
                            <InstitutionalLogo branding={previewMasterHeaderBranding} fallbackLabel="SIGAPRO" variant="header" />
                            <div className="min-w-[120px]">
                              <p id="profile-master-header-brand" className="break-words text-sm font-semibold">SIGAPRO</p>
                              <p id="profile-master-header-meta" className="text-xs">Ambiente Master</p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                        <FileDropZone
                          title="Logo do cabeçalho Master"
                          description="Logo usado no cabeçalho institucional do SIGAPRO."
                          accept="image/*"
                          multiple={false}
                          allowPreview
                          files={draftMasterHeaderLogoFiles}
                          onFilesSelected={setDraftMasterHeaderLogoFiles}
                        />
                        <div className="space-y-3">
                          {isRenderablePreviewUrl(masterHeaderActiveUrl) ? (
                            <ImageFrameEditor
                              imageUrl={masterHeaderActiveUrl}
                              scale={draftMasterHeaderConfig.scale}
                              offsetX={draftMasterHeaderConfig.offsetX}
                              offsetY={draftMasterHeaderConfig.offsetY}
                              onChange={updateMasterLogoFrame("header")}
                              label="Enquadramento do cabeçalho"
                              hint="Ajuste o logo para o cabeçalho Master."
                              darkLogoPreview
                              frameClassName="justify-start"
                              viewportClassName="h-[160px] w-[160px] rounded-[18px]"
                              wrapperClassName="border-slate-200 bg-white"
                            />
                          ) : (
                            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-500">
                              Envie o logo do SIGAPRO para liberar o ajuste do cabeçalho Master.
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-3">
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
                            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-700">
                              {masterHeaderStatus}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      <div id="profile-master-footer-card" data-profile-dark-card="true" className="rounded-[22px] border border-slate-700 bg-slate-950 p-5 text-white">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <p id="profile-master-footer-title" className="text-xs font-semibold uppercase tracking-[0.22em]">Rodapé Master</p>
                            <p id="profile-master-footer-copy" className="mt-2 text-sm">Pré-visualização do rodapé institucional.</p>
                          </div>
                          <div className="flex items-center gap-3">
                            <InstitutionalLogo branding={previewMasterFooterBranding} fallbackLabel="SIGAPRO" variant="footer" />
                            <p className="max-w-[220px] break-words text-xs">{masterFooterText || "SIGAPRO — Plataforma institucional"}</p>
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                        <div className="space-y-3">
                          <FileDropZone
                            title="Logo do rodapé Master"
                            description="Logo usado no rodapé institucional do SIGAPRO."
                            accept="image/*"
                            multiple={false}
                            allowPreview
                            files={draftMasterFooterLogoFiles}
                            onFilesSelected={setDraftMasterFooterLogoFiles}
                          />
                          {isRenderablePreviewUrl(masterFooterActiveUrl) ? (
                            <ImageFrameEditor
                              imageUrl={masterFooterActiveUrl}
                              scale={draftMasterFooterConfig.scale}
                              offsetX={draftMasterFooterConfig.offsetX}
                              offsetY={draftMasterFooterConfig.offsetY}
                              onChange={updateMasterLogoFrame("footer")}
                              label="Enquadramento do rodapé"
                              hint="Ajuste o logo especificamente para o rodapé Master."
                              darkLogoPreview
                              frameClassName="justify-start"
                              viewportClassName="h-[160px] w-[160px] rounded-[18px]"
                              wrapperClassName="border-slate-200 bg-white"
                            />
                          ) : (
                            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-sm text-slate-500">
                              Envie o logo do SIGAPRO para liberar o ajuste do rodapé Master.
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-3">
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
                            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-700">
                              {masterFooterStatus}
                            </div>
                          ) : null}
                        </div>

                        <div className="space-y-2">
                          <Label>Texto do rodapé Master</Label>
                          <Textarea
                            rows={3}
                            value={masterFooterText}
                            onChange={(event) => setMasterFooterText(event.target.value)}
                            className="min-h-[96px]"
                            placeholder="SIGAPRO — Plataforma institucional de projetos"
                          />
                          <p className="break-words text-xs text-slate-500">Esse texto aparece no rodapé institucional do ambiente Master.</p>
                        </div>
                      </div>
                    </div>
                  </SectionCard>
                </div>
              ) : null}
            </div>
          </SectionCard>
        ) : null}

        {section === "dados-profissionais" ? (
          <SectionCard title="Dados profissionais" description="Registro, atuação e apresentação profissional do usuário." icon={IdCard} className="sig-personal-form-v98">
            <form className="space-y-5" onSubmit={handleSubmit}>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Tipo profissional</Label>
                  <Input value={form.professionalType} onChange={(event) => setField("professionalType", event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Número do cadastro profissional</Label>
                  <Input value={form.registrationNumber} onChange={(event) => setField("registrationNumber", event.target.value)} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Empresa ou órgão</Label>
                <Input value={form.companyName} onChange={(event) => setField("companyName", event.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Resumo profissional</Label>
                <Textarea rows={5} value={form.bio} onChange={(event) => setField("bio", event.target.value)} />
              </div>
              {statusMessage}
              <Button type="submit" className="sig-force-dark-action h-11 rounded-2xl bg-slate-950 px-6 !text-white hover:bg-slate-900" disabled={saving}>
                {saving ? "Salvando..." : "Salvar dados profissionais"}
              </Button>
            </form>
          </SectionCard>
        ) : null}

        {section === "conta-seguranca" ? (
          <div className="grid gap-6 xl:grid-cols-[0.8fr_1.2fr]">
            <SectionCard title="Situação da conta" description="Resumo do acesso e das credenciais principais." icon={ShieldPlus}>
              <div className="grid gap-4">
                <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="sig-label">Conta do usuário</p>
                    <Button type="button" variant="ghost" className="h-8 rounded-xl px-3 text-[11px] font-semibold text-slate-500 hover:text-slate-900" onClick={() => setSection("conta-seguranca")}>
                      Editar
                    </Button>
                  </div>
                  <p className="sig-fit-copy mt-2 text-sm leading-6 text-slate-900" title={accountForm.currentEmail || "E-mail não informado"}>
                    {displayCurrentEmail}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">Canal principal para autenticação e notificações.</p>
                </div>
                <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="sig-label">Nome vinculado</p>
                    <Button type="button" variant="ghost" className="h-8 rounded-xl px-3 text-[11px] font-semibold text-slate-500 hover:text-slate-900" onClick={() => setSection("dados-pessoais")}>
                      Editar
                    </Button>
                  </div>
                  <p className="sig-fit-title mt-2 line-clamp-1 text-base font-semibold leading-6 text-slate-950" title={form.fullName || session.name}>
                    {form.fullName.trim() || session.name || displayFullName}
                  </p>
                  <p className="mt-1 truncate text-sm text-slate-500" title={displayProfessionalRole}>
                    {displayProfessionalRole}
                  </p>
                </div>
              </div>
            </SectionCard>

            <SectionCard title="Conta e segurança" description="Atualize e-mail, senha e preferências críticas da conta." icon={KeyRound}>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="mb-3 flex items-center gap-2 text-slate-950">
                    <Mail className="h-4 w-4" />
                    <p className="text-sm font-semibold">Alterar e-mail da conta</p>
                  </div>
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label>E-mail atual</Label>
                      <Input value={accountForm.currentEmail} readOnly />
                    </div>
                    <div className="space-y-2">
                      <Label>Novo e-mail</Label>
                      <Input value={accountForm.nextEmail} onChange={(event) => setAccountField("nextEmail", event.target.value)} />
                    </div>
                    <Button type="button" variant="outline" className="w-full rounded-2xl" onClick={handleUpdateEmail}>
                      Atualizar e-mail
                    </Button>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="mb-3 flex items-center gap-2 text-slate-950">
                    <KeyRound className="h-4 w-4" />
                    <p className="text-sm font-semibold">Alterar senha</p>
                  </div>
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <Label>Senha atual</Label>
                      <Input type="password" value={accountForm.currentPassword} onChange={(event) => setAccountField("currentPassword", event.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <Label>Nova senha</Label>
                      <Input type="password" value={accountForm.nextPassword} onChange={(event) => setAccountField("nextPassword", event.target.value)} />
                    </div>
                    <div className="space-y-2">
                      <Label>Confirmar nova senha</Label>
                      <Input type="password" value={accountForm.confirmPassword} onChange={(event) => setAccountField("confirmPassword", event.target.value)} />
                    </div>
                    <p className="sig-field-help">Use no mínimo 8 caracteres para proteger o acesso institucional.</p>
                    <Button type="button" className="sig-force-dark-action w-full rounded-2xl bg-slate-950 !text-white hover:bg-slate-900" onClick={handleUpdatePassword}>
                      Atualizar senha
                    </Button>
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                <div className="mb-2 flex items-center gap-2 text-red-600 dark:text-red-400">
                  <AlertTriangle className="h-4 w-4" />
                  <p className="text-sm font-semibold">Solicitar exclusão da conta</p>
                </div>
                <p className="text-sm leading-6 text-red-600 dark:text-red-400">
                  A exclusão definitiva da autenticação exige validação administrativa. Em ambiente produtivo, a solicitação deve ser concluída pelo suporte ou pelo administrador master.
                </p>
              </div>

              {accountStatus ? (
                <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                  {accountStatus}
                </div>
              ) : null}
            </SectionCard>
          </div>
        ) : null}

        {section === "cargo-funcao" && canInformMunicipalPosition && staffMunicipalityId ? <MunicipalSelfPosition key={staffMunicipalityId + ":" + session.id} municipalityId={staffMunicipalityId} profileId={session.id} /> : null}

        {section === "vinculos" ? (
          <SectionCard title="Vínculos institucionais" description="Prefeitura vinculada, secretaria, perfil e relacionamento institucional." icon={Building2}>
            <div className="grid gap-4 md:grid-cols-2">
              <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="sig-label">Prefeitura vinculada</p>
                  <Button type="button" variant="ghost" className="h-8 rounded-xl px-3 text-[11px] font-semibold text-slate-500 hover:text-slate-900" onClick={() => setSection("vinculos")}>
                    Editar
                  </Button>
                </div>
                <p className="sig-fit-title mt-2 line-clamp-2 text-base font-semibold leading-6 text-slate-950" title={municipalityName || tenant?.name || "Não vinculada"}>
                  {displayMunicipalityName}
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  {municipality?.state || tenant?.state
                    ? `${municipalityName || tenant?.name || "Prefeitura"} / ${municipality?.state || tenant?.state}`
                    : "Sem vínculo institucional ativo"}
                </p>
              </div>
              <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="sig-label">Secretaria</p>
                  <Button type="button" variant="ghost" className="h-8 rounded-xl px-3 text-[11px] font-semibold text-slate-500 hover:text-slate-900" onClick={() => setSection("vinculos")}>
                    Editar
                  </Button>
                </div>
                <p className="sig-fit-title mt-2 line-clamp-2 text-base font-semibold leading-6 text-slate-950" title={tenantSettings?.secretariaResponsavel || "Não informada"}>
                  {displaySecretariat}
                </p>
                <p className="mt-1 text-sm text-slate-500">Área institucional associada a este acesso.</p>
              </div>
              <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="sig-label">Perfil de acesso</p>
                <span
                  className="mt-2 inline-flex max-w-full items-center rounded-full border border-sky-100 bg-sky-50 px-3 py-1.5 text-sm font-semibold text-sky-800"
                  title={displayProfessionalRole}
                >
                  <span className="truncate">{displayTechnicalProfile}</span>
                </span>
                <p className="mt-1 text-sm text-slate-500">Permissão ativa na plataforma.</p>
              </div>
              <div data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="sig-label">Contato institucional</p>
                <p className="sig-fit-copy mt-2 text-base font-semibold leading-6 text-slate-950" title={tenantSettings?.email || "Não informado"}>
                  {displayInstitutionEmail}
                </p>
                <p className="mt-1 text-sm text-slate-500">Canal principal da comunicação oficial.</p>
              </div>
            </div>
          </SectionCard>
        ) : null}

        {section === "historico" ? (
          <SectionCard title="Histórico da conta" description="Referências recentes da conta e do vínculo institucional." icon={ShieldPlus}>
            <div className="space-y-3">
              {historyItems.map((item) => (
                <div key={item.id} data-personal-summary="true" className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="line-clamp-1 text-sm font-semibold text-slate-950" title={item.title}>{item.title}</p>
                      <p className="mt-1 line-clamp-2 text-sm text-slate-500" title={item.detail}>{item.detail}</p>
                    </div>
                    <span className="shrink-0 text-xs text-slate-400">{item.at}</span>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        ) : null}
      </PageShell>
    </PortalFrame>
  );
}
