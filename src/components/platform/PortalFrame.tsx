import {canManageMunicipalFees,TI_SECTIONS,canOpenTiSection,tiSectionFromPath,tiCanonicalAdminLanding,tiSettingsAvailable,type TiCapabilities} from "@/lib/municipalTiSections";
import {MunicipalTiSessionAccessContext,useMunicipalTiAdminAccess,useMunicipalTiSessionAccess,useConfirmedMunicipalTiAdminAccess} from "@/hooks/useMunicipalTiAdminAccess";
import {institutionalMenuLabel,SIGAPRO_INSTITUTIONAL_NAME} from "@/lib/institutionalTypography";
import {
  AccountCard,
  Bell,
  BookOpenText,
  Building2,
  Check,
  ChevronDown,
  CreditCard,
  FileText,
  History,
  IdCard,
  Landmark,
  LayoutDashboard,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MonitorCog,
  Palette,
  PencilLine,
  Phone,
  Power,
  ScrollText,
  Search,
  Settings2,
  UserRound,
  Wallet,
  Layers,
  PlusCircle,
  ListChecks,
  FileBarChart2,
  Trash2,
  Flag,
  X,
} from "@/components/platform/PremiumIcons";
import {
  createContext, Suspense, useCallback, useContext, useEffect,
  useLayoutEffect, useMemo, useRef, useState,
} from "react";
import { Network } from "lucide-react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { usePortalPageScroll } from "@/hooks/usePortalPageScroll";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DEFAULT_AVATAR_EDITOR_DIAMETER } from "@/lib/avatarCropGeometry";
import { resolveProfileAvatarDisplayUrl } from "@/lib/profileAvatarDisplay";
import { readCachedProfileAvatar } from "@/lib/profileAvatarCache";
import { hasValidRefreshContinuity, readCachedSessionIdentity } from "@/lib/refreshContinuity";
import { useAuthGateway } from "@/hooks/useAuthGateway";
import { useInstitutionBranding } from "@/hooks/useInstitutionBranding";
import { useMunicipality } from "@/hooks/useMunicipality";
import { usePlatformData } from "@/hooks/usePlatformData";
import {MunicipalIdentityPrefix} from "@/components/platform/MunicipalIdentityPrefix";
import {useMunicipalIdentityBadges} from "@/hooks/useMunicipalAuthority";
import {MunicipalLeadershipSummary,useOwnMunicipalLeadership} from "@/components/platform/MunicipalLeadershipSummary";
import { usePlatformSession } from "@/hooks/usePlatformSession";
import {municipalItCommand} from "@/integrations/backend/platform";
import { useNotifications } from "@/hooks/useNotifications";
import { useUserMenuPreferences, type MenuPreferenceKey } from "@/hooks/useUserMenuPreferences";
import { usePlanEntitlements } from "@/hooks/usePlanEntitlements";
import { useLivePlatformRefresh } from "@/hooks/useLivePlatformRefresh";
import { getPublicAssetUrl } from "@/lib/assetUrl";
import { formatDisplayText, humanizeRoleLabel } from "@/lib/displayText";
import { formatInstitutionPhone, hasInstitutionEmail, formatInstitutionAddress, splitInstitutionTitle } from "@/lib/institutionFooterPresentation";
import { resolveTopbarProcessDestination } from "@/lib/topbarProcessDestination";
import { buildProcessPath, can, canAccessMunicipalArea,
  getSessionLandingPath, isMunicipalHousingDepartment, isMunicipalTiDepartmentLabel, municipalCultureHealthArea, municipalSpecialistWorkspace, municipalAdministrativeServiceDepartment, desktopThemePresets, getVisibleProcessesByScope, isExternalProfessionalRole, isInternalRole, mobileThemePresets, parseMarker, roleLabels, type Permission } from "@/lib/platform";
import type { PlanModuleName } from "@/lib/planEntitlements";
import { AppSidebar, type AppSidebarItem } from "@/components/platform/AppSidebar";
import { isCommunicationReadingRoute, communicationSidebarExpanded } from "@/lib/communicationRouteContinuity";
import {sidebarBelongsTo,sidebarBasePath, MUNICIPAL_ADMIN_SECTIONS } from "@/lib/municipalAdminNavigation";
import { InstitutionalLogo } from "@/components/platform/InstitutionalLogo";
import { MasterPortalBrandMark } from "@/components/platform/MasterPortalBrandMark";
import { UserAvatar } from "@/components/platform/UserAvatar";
import { TopbarBrandMark } from "@/components/platform/TopbarBrandMark";
import { MunicipalDepartmentSwitcher } from "@/components/platform/MunicipalDepartmentSwitcher";
import { useMunicipalDepartmentMenu } from "@/hooks/useMunicipalDepartmentMenu";
import { useAtomicAccountMenu } from "@/hooks/useAtomicAccountMenu";
import { useMunicipalSessionGeneration } from "@/lib/municipalSessionCache";
import { SecureRoutePending } from "@/components/platform/SecureRoutePending";
import { composeProfessionalMarkerLabel, canApplyPersonalProcessMarker, MAX_PERSONAL_PROCESS_MARKERS, parseProfessionalMarkerSymbol } from "@/lib/processMarkerLimits";
import { MARKER_COLOR_OPTIONS, SYSTEM_MARKER_IDS, useMarkerPresets, type MarkerPreset } from "@/hooks/useMarkerPresets";

interface PortalFrameProps {
  title: string;
  eyebrow: string;
  children: React.ReactNode;
  focusMode?: boolean;
  compactHeader?: boolean;
  /** Suppress the redundant institutional banner on purpose-built workspace pages. */
  hideSectionHeader?: boolean;
}

type LayoutThemeOverride = {
  primary?: string;
  accent?: string;
  background?: string;
  inverseMain?: boolean;
};

const LEGACY_LIGHT_BLUE_BACKGROUNDS = new Set(["#f5f8fc", "#f3f7fb", "#eef4fb", "#eef4fa", "#edf3f9", "#e7eef7"]);

function normalizeLayoutThemeOverride(theme: LayoutThemeOverride | null): LayoutThemeOverride | null {
  if (!theme) return null;
  const normalizedBackground = theme.background?.trim().toLowerCase();
  if (!normalizedBackground || !LEGACY_LIGHT_BLUE_BACKGROUNDS.has(normalizedBackground)) {
    return theme;
  }

  return {
    ...theme,
    background: theme.inverseMain ? theme.background : "#ffffff",
  };
}

function readEffectiveThemeCache(): LayoutThemeOverride | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("sigapro.effective-theme.v2");
    if (!raw) return null;
    return normalizeLayoutThemeOverride(JSON.parse(raw) as LayoutThemeOverride);
  } catch {
    return null;
  }
}


const navItems = [
  { key: "dashboard", to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "manage_own_profile" as Permission, essential: true, module: undefined as PlanModuleName | undefined },
  { key: "dashboard-tenant", to: "/prefeitura", label: "Prefeitura", icon: Landmark, permission: "manage_tenant_users" as Permission, essential: true, module: undefined as PlanModuleName | undefined },
  { key: "municipal-ti", to: "/prefeitura/ti", label: "Tecnologia da Informação", icon: MonitorCog, permission: "manage_own_profile" as Permission, essential: true, module: undefined as PlanModuleName | undefined, children: [
    ...TI_SECTIONS.map(s=>({to:s.path,label:s.label,icon:s.key==="overview"?LayoutDashboard:s.key==="staff"||s.key==="team"?UserRound:s.key==="organization"?Network:s.key==="history"?History:s.key==="grants"?MonitorCog:FileText})),
  ] },
  { key: "municipal-comunicacoes", to: "/prefeitura/comunicacoes", label: "Comunicações oficiais", icon: FileText, permission: "manage_own_profile" as Permission, essential: true, internalOnly: true, module: undefined as PlanModuleName | undefined },
  { key: "municipal-organogram", to: "/prefeitura/organograma", label: "Organograma", icon: Network, permission: "manage_own_profile" as Permission, essential: true, module: undefined as PlanModuleName | undefined },
  {
    key: "dashboard-master",
    to: "/master",
    label: "Administrador Geral",
    icon: MonitorCog,
    permission: "view_master_dashboard" as Permission,
    essential: true,
    module: undefined as PlanModuleName | undefined,
  },
  { key: "master-plans", to: "/master/planos", label: "Planos e níveis", icon: AccountCard, permission: "manage_commercial_plans" as Permission, essential: true, module: undefined as PlanModuleName | undefined },
  {
    key: "protocols",
    to: "/prefeitura/protocolos",
    label: "Protocolos",
    icon: ScrollText,
    permission: "manage_protocols" as Permission,
    module: "Protocolo digital" as PlanModuleName,
    children: [
      { to: "/prefeitura/protocolos", label: "Visão geral", icon: LayoutDashboard },
      { to: "/prefeitura/protocolos/novo", label: "Novo protocolo", icon: PlusCircle },
      { to: "/prefeitura/servicos", label: "Numeração Predial", icon: FileText },
    ],
  },
  { key: "municipal-housing", to: "/prefeitura/habitacao", label: "Habitação e Regularização Fundiária", icon: Building2, permission: "manage_own_profile" as Permission, essential: true, internalOnly: true, module: undefined as PlanModuleName | undefined },
  { key: "citizen-housing", to: "/externo/habitacao", label: "Regularização Fundiária", icon: Building2, permission: "manage_own_profile" as Permission, essential: true, module: "Acesso externo" as PlanModuleName },
  { key: "municipal-licenses", to: "/prefeitura/alvaras", label: "Alvarás e Licenças", icon: FileText, permission: "manage_own_profile" as Permission, essential: true, internalOnly: true, module: undefined as PlanModuleName | undefined },
  { key: "citizen-licenses", to: "/externo/alvaras", label: "Alvarás e Licenças", icon: FileText, permission: "manage_own_profile" as Permission, essential: true, module: "Acesso externo" as PlanModuleName },
  { key: "municipal-services", to: "/prefeitura/servicos", label: "Numeração Predial", icon: FileText, permission: "manage_own_profile" as Permission, essential: true, internalOnly: true, module: undefined as PlanModuleName | undefined },
  { key: "analysis", to: "/prefeitura/analise", label: "Análise", icon: Search, permission: "review_processes" as Permission, module: "Analise tecnica" as PlanModuleName },
  {
    key: "finance",
    to: "/prefeitura/financeiro",
    label: "Financeiro",
    icon: Wallet,
    permission: "manage_financial" as Permission,
    module: "Financeiro" as PlanModuleName,
    children: [
      { to: "/prefeitura/financeiro", label: "Visão geral", icon: LayoutDashboard, permission: "manage_financial" as Permission },
      { to: "/prefeitura/financeiro/protocolos", label: "Guias e recolhimentos", icon: FileBarChart2, permission: "manage_financial" as Permission },
      { to: "/prefeitura/financeiro/iptu", label: "IPTU e ISSQN", icon: Layers, permission: "manage_fiscal_financial" as Permission },
    ],
  },
  { key: "profile", to: "/perfil", label: "Meu perfil", icon: UserRound, permission: "manage_own_profile" as Permission, essential: true, internalOnly: true, module: undefined as PlanModuleName | undefined },
  { key: "notifications", to: "/notificacoes", label: "Notificações", icon: Bell, permission: "manage_own_profile" as Permission, module: undefined as PlanModuleName | undefined },
  { key: "history", to: "/historico", label: "Histórico", icon: History, permission: "manage_own_profile" as Permission, module: undefined as PlanModuleName | undefined },
  {
    key: "legislation",
    to: "/legislacao",
    label: "Legislação",
    icon: BookOpenText,
    permission: "manage_own_profile" as Permission,
    module: undefined as PlanModuleName | undefined,
    children: [
      { to: "/legislacao", label: "Visão geral", icon: BookOpenText },
      { to: "/legislacao/zoneamento", label: "Zoneamento", icon: Layers },
    ],
  },
  {
      key: "external",
      to: "/externo/controle",
      label: "Processos",
      icon: IdCard,
      permission: "submit_processes" as Permission,
      module: "Acesso externo" as PlanModuleName,
      children: [
        { to: "/externo/controle", label: "Meus processos", icon: FileBarChart2 },
        { to: "/externo/viabilidade", label: "Consulta prévia", icon: MapPin },
        { to: "/externo/protocolar", label: "Novo protocolo", icon: ListChecks },
        { to: "/externo/habite-se", label: "Habite-se", icon: FileText },
        { to: "/externo/servicos", label: "Numeração predial", icon: FileText },
        { to: "/externo/alvaras", label: "Alvarás e licenças", icon: FileText },
        { to: "/externo/habitacao", label: "Regularização fundiária", icon: Building2 },
        { to: "/externo/pagamentos", label: "Pagamentos", icon: Wallet },
        { to: "/externo/historico", label: "Histórico", icon: History },
        { to: "/externo/mensagens", label: "Mensagens", icon: Mail },
        { to: "/externo/comunicacoes", label: "Comunicações da Prefeitura", icon: FileText },
        { to: "/externo/fiscalizacao", label: "Fale com a Fiscalização", icon: Mail },
        { to: "/externo", label: "Resumo da conta", icon: LayoutDashboard },
      ],
    },
  {
    key: "settings",
    to: "/configuracoes",
    label: "Cadastro e Gestão",
    icon: Building2,
    permission: "manage_tenant_branding" as Permission,
    essential: true,
    module: "Configurações" as PlanModuleName,
    children: [
      { to: "/configuracoes", label: "Visão geral", icon: LayoutDashboard },
      { to: "/cadastro-gestao/legislacao", label: "Gestão de leis e parâmetros", icon: ScrollText },
    ],
  },
  { key: "collection", to: "/prefeitura/arrecadacao", label: "Guias e Arrecadação", icon: Landmark, permission: "view_collection_settings" as Permission, essential: true, module: "Configurações" as PlanModuleName },
];

const managementNavItems = ["/prefeitura/taxas", "/master", "/master/planos", "/prefeitura", "/prefeitura/organograma", "/prefeitura/arrecadacao", "/configuracoes"];

const operationalNavItems = [
  "/prefeitura/servicos",
  "/prefeitura/alvaras",
  "/prefeitura/habitacao",
  "/prefeitura/fiscalizacao",
  "/prefeitura/cadastro-imobiliario",
  "/dashboard",
  "/prefeitura/ti",
  "/prefeitura/ti/memorandos",
  "/prefeitura/ti/equipe",
  "/prefeitura/comunicacoes",
  "/prefeitura/protocolos",
  "/prefeitura/analise",
  "/prefeitura/financeiro",
  "/perfil",
  "/notificacoes",
  "/historico",
  "/legislacao",
  "/externo",
];
const financeNavItems = ["/prefeitura/financeiro"];
const supportNavItems = ["/perfil", "/notificacoes", "/historico", "/legislacao"];

function markerIconSurface(color: string) {
  return {
    backgroundColor: `${color}18`,
    borderColor: `${color}44`,
    boxShadow: `inset 0 1px 0 rgba(255,255,255,0.45), 0 10px 20px ${color}18`,
  } as const;
}

function markerSwatchSurface(color: string) {
  return {
    backgroundColor: `${color}16`,
    borderColor: `${color}38`,
    color,
  } as const;
}

function darken(hex: string, amount: number) {
  const clean = hex.replace("#", "");
  const value = clean.length === 3 ? clean.split("").map((part) => part + part).join("") : clean;
  const clamp = (n: number) => Math.max(0, Math.min(255, n));
  const r = clamp(parseInt(value.slice(0, 2), 16) - amount);
  const g = clamp(parseInt(value.slice(2, 4), 16) - amount);
  const b = clamp(parseInt(value.slice(4, 6), 16) - amount);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function withAlpha(hex: string, alpha: string) {
  const clean = hex.replace("#", "");
  const value = clean.length === 3 ? clean.split("").map((part) => part + part).join("") : clean;
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isDarkSurface(hex: string, threshold = 0.56) {
  const clean = hex.replace("#", "");
  const value = clean.length === 3 ? clean.split("").map((part) => part + part).join("") : clean;
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < threshold;
}

function resolveBrandingLogoUrl(
  branding:
    | (Partial<{
        logoUrl: string;
        headerLogoUrl: string;
        footerLogoUrl: string;
        coatOfArmsUrl: string;
      }> & { [key: string]: unknown })
    | null
    | undefined,
  variant: "header" | "footer",
) {
  if (!branding) return "";
  return variant === "footer"
    ? branding.footerLogoUrl ?? branding.logoUrl ?? ""
    : branding.headerLogoUrl ?? branding.logoUrl ?? "";
}

type PortalFramePresentation = Omit<PortalFrameProps, "children">;

// A single mounted institutional shell owns topbar, profile, sidebar and footer.
// Pages only publish their header title/section and provide their actual content.
// This eliminates the unmount/remount cycle caused by each routed page creating
// an entirely new PortalFrame (including avatar/network hooks).
const PersistentPortalFrameContext = createContext<
  ((presentation: PortalFramePresentation) => void) | null
>(null);

export function PersistentPortalFrameLayout() {
  const auth = useAuthGateway();
  const { session } = usePlatformSession();
  const {storeIdentityConfirmed}=usePlatformData();
  const [presentation, setPresentation] = useState<PortalFramePresentation>({
    title: "SIGAPRO", eyebrow: "Ambiente institucional",
    focusMode: false, compactHeader: true, hideSectionHeader: false,
  });
  const setPresentationIfChanged = useCallback((next: PortalFramePresentation) => {
    setPresentation((prev) =>
      prev.title === next.title &&
      prev.eyebrow === next.eyebrow &&
      Boolean(prev.focusMode) === Boolean(next.focusMode) &&
      (prev.compactHeader ?? true) === (next.compactHeader ?? true) &&
      Boolean(prev.hideSectionHeader) === Boolean(next.hideSectionHeader)
        ? prev : next,
    );
  }, []);

  // Unauthorized bootstrap and logout never acquire a privileged frame:
  // route-level PermissionRoute continues to make every authorization decision.
  const admissibleSession = session.id !== "unknown" && Boolean(session.role) &&
    session.accountStatus !== "blocked" &&
    session.accountStatus !== "inactive" && !session.deletedAt;
  const verifiedSession = auth.authResolved && auth.isAuthenticated &&
    Boolean(auth.authenticatedUserId) &&
    session.id === (auth.authenticatedProfileId || auth.authenticatedUserId) &&
    admissibleSession;
  // On a same-tab F5, PermissionRoute already knows the exact owner/route
  // snapshot and can temporarily present that account while auth hydrates.
  // Mount the SAME persistent frame immediately instead of first mounting a
  // temporary page-owned shell and then replacing it once auth resolves.
  // The snapshot is never authorization: each child still passes PermissionRoute.
  const cachedSessionIdentity = readCachedSessionIdentity();
  const sameAccountRefresh = !auth.authResolved &&
    admissibleSession && cachedSessionIdentity?.id === session.id &&
    hasValidRefreshContinuity();
  const canMountInstitutionalFrame = verifiedSession || sameAccountRefresh;
  const tiSessionAccess=useMunicipalTiAdminAccess(session,verifiedSession&&storeIdentityConfirmed);

  if (!canMountInstitutionalFrame) return <Outlet />;

  return (
    <MunicipalTiSessionAccessContext.Provider value={tiSessionAccess}>
    <PersistentPortalFrameContext.Provider value={setPresentationIfChanged}>
      <PortalFrameSurface {...presentation}>
        {/* Only the page BODY suspends. The institutional topbar, menu, avatar
            and footer never suspend or unmount while a lazy route downloads. */}
        <Suspense fallback={<div data-sigapro-route-reserve="true"><SecureRoutePending surface="route" title="Abrindo módulo do SIGAPRO" /></div>}>
          <Outlet />
        </Suspense>
      </PortalFrameSurface>
    </PersistentPortalFrameContext.Provider>
    </MunicipalTiSessionAccessContext.Provider>
  );
}

// Backward compatible page API. Outside the persistent route layout (e.g.
// isolated legacy pages/tests) the component still renders the full frame.
export function PortalFrame({ children, ...presentation }: PortalFrameProps) {
  const register = useContext(PersistentPortalFrameContext);
  const { title, eyebrow, focusMode, compactHeader, hideSectionHeader } = presentation;
  useLayoutEffect(() => {
    if (!register) return;
    register({ title, eyebrow, focusMode, compactHeader, hideSectionHeader });
  }, [register, title, eyebrow, focusMode, compactHeader, hideSectionHeader]);
  if (register) return <>{children}</>;
  return <PortalFrameSurface {...presentation}>{children}</PortalFrameSurface>;
}

function PortalFrameSurface({ title, eyebrow, children, focusMode = false, compactHeader = true, hideSectionHeader = false }: PortalFrameProps) {
  const [accountDock, setAccountDock] = useState<HTMLDivElement | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [sidebarExpanded, setSidebarExpanded] = useState(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem("sigapro.sidebar.expanded") !== "0";
  });
  const [readingSidebarExpanded, setReadingSidebarExpanded] = useState(false);
  const [focusSidebarOpen, setFocusSidebarOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 767px)").matches : false,
  );
  const [isDesktopTopbarViewport, setIsDesktopTopbarViewport] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 1024px)").matches : true,
  );
  const [markerLabel, setMarkerLabel] = useState("");
  const [markerColor, setMarkerColor] = useState("#2563eb");
  const [markerSavePulse, setMarkerSavePulse] = useState(false);
  const [pendingMarkerRemovalId, setPendingMarkerRemovalId] = useState<string | null>(null);
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [editingMarkerLabel, setEditingMarkerLabel] = useState("");
  const [editingMarkerColor, setEditingMarkerColor] = useState("#2563eb");
  const [markerActionBusy, setMarkerActionBusy] = useState(false);
  const [markerActionStatus, setMarkerActionStatus] = useState("");
  const [themeOverride, setThemeOverride] = useState<LayoutThemeOverride | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem("sigapro-layout-theme.v2");
      return raw ? normalizeLayoutThemeOverride(JSON.parse(raw) as LayoutThemeOverride) : null;
    } catch {
      return null;
    }
  });
  const [effectiveThemeCache, setEffectiveThemeCache] = useState<LayoutThemeOverride | null>(
    () => readEffectiveThemeCache(),
  );
  const navigate = useNavigate();
  const location = useLocation();
  usePortalPageScroll();
  const communicationReading = isCommunicationReadingRoute(location.pathname, location.search);
  const effectiveSidebarExpanded = communicationSidebarExpanded(sidebarExpanded, communicationReading, readingSidebarExpanded);
  useLayoutEffect(() => {
    if (communicationReading) setMobileSidebarOpen(false);
    else setReadingSidebarExpanded(false);
  }, [communicationReading]);
  const isConfigPage = location.pathname.startsWith("/configuracoes");
  const { signOut, authenticatedProfileId, authenticatedUserId, authenticatedEmail } = useAuthGateway();
  const { session, sessions, setActiveSession } = usePlatformSession();
  const { unreadCount: notificationCount } = useNotifications({
    includeItems: false,
    pollMs: 10000,
  });
  const {
    municipality,
    tenantSettingsCompat,
    theme: municipalityTheme,
    name: municipalityName,
    scopeId,
    loading: municipalityLoading,
  } = useMunicipality();
  const {
    source,
    loading,
    dataError,
    dataReadyForCurrentUser,
    storeIdentityConfirmed,
    refreshRemoteStore,
    institutions,
    sessionUsers,
    getInstitutionSettings,
    getUserProfile,
    processes,
    addProcessMarkerWithColor,
    removeProcessMarker,
  } = usePlatformData();
  // Revalidate permissions across logged-in devices after Master changes a contract.
  // This is a background refresh: never replace a visible page with a loading shell.
  useLivePlatformRefresh(refreshRemoteStore, {
    enabled: session.id !== "unknown" && Boolean(session.role),
    intervalMs: 20000,
    refreshOnMount: false,
  });

  const { isItemVisible } = useUserMenuPreferences();
  const planEntitlements = usePlanEntitlements();
  const { presets: markerPresets, addPreset, updatePreset, togglePresetActive, removePreset } = useMarkerPresets();
  const activeInstitutionId = municipality?.id ?? scopeId ?? session.tenantId ?? null;
  const isMasterUser = session.role === "master_admin" || session.role === "master_ops";
  const brandingTenantId = isMasterUser ? null : activeInstitutionId;
  const { headerBranding, footerBranding, officialHeaderText, officialFooterText } = useInstitutionBranding(brandingTenantId);
  const resolvedHeaderLogoUrl = resolveBrandingLogoUrl(headerBranding as Record<string, unknown>, "header");
  const resolvedFooterLogoUrl = resolveBrandingLogoUrl(footerBranding as Record<string, unknown>, "footer");
  const stableHeaderBranding = useMemo(
    () => ({
      ...headerBranding,
      logoUrl: resolvedHeaderLogoUrl || headerBranding.logoUrl,
    }),
    [headerBranding, resolvedHeaderLogoUrl],
  );
  const stableFooterBranding = useMemo(
    () => ({
      ...footerBranding,
      logoUrl: resolvedFooterLogoUrl || footerBranding.logoUrl,
    }),
    [footerBranding, resolvedFooterLogoUrl],
  );

  const hasUsableScopedData = Boolean(
    processes.length > 0 ||
    sessionUsers.some(
      (user) =>
        user.id === session.id ||
        (user.email?.trim().toLowerCase() &&
          user.email.trim().toLowerCase() === session.email?.trim().toLowerCase()),
    ),
  );
  const hasBlockingOfficialDataError = Boolean(
    dataError &&
    !loading &&
    !dataReadyForCurrentUser &&
    source !== "remote" &&
    source !== "warm" &&
    !hasUsableScopedData,
  );
  const officialErrorKey=hasBlockingOfficialDataError?`${session.id}:${session.department??""}:${dataError}`:null;
  const [visibleOfficialErrorKey,setVisibleOfficialErrorKey]=useState<string|null>(null);
  useEffect(()=>{if(!officialErrorKey){setVisibleOfficialErrorKey(null);return;}const id=window.setTimeout(()=>setVisibleOfficialErrorKey(officialErrorKey),1200);return()=>window.clearTimeout(id);},[officialErrorKey]);
  const showBlockingOfficialDataError=Boolean(officialErrorKey&&visibleOfficialErrorKey===officialErrorKey);

  const activeInstitution = municipality ?? institutions.find((item) => item.id === activeInstitutionId) ?? null;
  const tenantSettings = tenantSettingsCompat ?? getInstitutionSettings(activeInstitutionId);
  const activeInstitutionTheme =
    activeInstitution && "theme" in activeInstitution
      ? activeInstitution.theme
      : null;
  // Auth identity survives profile hydration and municipal route switches.
  const authenticatedAvatarOwnerId = authenticatedUserId || authenticatedProfileId || "";
  const signedInProfileId = authenticatedProfileId || authenticatedUserId || "";
  const userProfile = getUserProfile(authenticatedProfileId || session.id, authenticatedEmail || session.email);
  // Route-level PortalFrame mounts must not blank the Master avatar while the
  // remote profile refresh is in progress. The fallback is bound to the
  // authenticated account, never to the municipality being viewed.
  // Uma resposta parcial do perfil pode chegar antes de avatarStorageRef.
  // Enquanto a identidade for a MESMA conta, usar a última foto localmente
  // conhecida em vez de substituí-la pelas iniciais. O cache fica vinculado
  // ao userId/e-mail; uma foto explicitamente removida o invalida.
  const cachedHeaderProfile = signedInProfileId
    ? readCachedProfileAvatar(signedInProfileId, authenticatedEmail)
    : null;
  const profileHasAvatar = Boolean(resolveProfileAvatarDisplayUrl(userProfile));
  const cachedHasAvatar = Boolean(resolveProfileAvatarDisplayUrl(cachedHeaderProfile));
  const displayProfile = userProfile && (profileHasAvatar || !cachedHasAvatar)
    ? userProfile
    : cachedHeaderProfile;
  const canonicalSignedInUser =
    sessionUsers.find((item) => item.id === session.id) ??
    sessionUsers.find(
      (item) =>
        item.email?.trim().toLowerCase() &&
        item.email.trim().toLowerCase() === session.email?.trim().toLowerCase(),
    ) ??
    null;

  useEffect(() => {
    if (!canonicalSignedInUser || session.id === "unknown") return;
    if (canonicalSignedInUser.role === session.role) return;

    const nextSession = {
      ...session,
      ...canonicalSignedInUser,
      id: session.id,
      municipalityId:
        canonicalSignedInUser.municipalityId ??
        canonicalSignedInUser.tenantId ??
        session.municipalityId ??
        session.tenantId ??
        null,
      tenantId:
        canonicalSignedInUser.tenantId ??
        canonicalSignedInUser.municipalityId ??
        session.tenantId ??
        session.municipalityId ??
        null,
    };

    window.dispatchEvent(
      new CustomEvent("sigapro-platform-session-updated", { detail: nextSession }),
    );

    navigate(getSessionLandingPath(nextSession), { replace: true, state:{sigaproContextLanding:true} });
  }, [canonicalSignedInUser, navigate, session]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      // V1 could contain an old per-origin dark theme (especially on localhost).
      // It is intentionally ignored after the visual contract was unified with
      // the official municipality theme.
      window.localStorage.removeItem("sigapro-layout-theme");
      window.localStorage.removeItem("sigapro.effective-theme.v1");
      window.localStorage.removeItem("sigapro.last-page-background.v1");
    }

    const syncTheme = () => {
      if (typeof window === "undefined") return;
      try {
        const raw = window.localStorage.getItem("sigapro-layout-theme.v2");
        setThemeOverride(raw ? normalizeLayoutThemeOverride(JSON.parse(raw) as LayoutThemeOverride) : null);
      } catch {
        setThemeOverride(null);
      }
    };

    window.addEventListener("sigapro-theme-change", syncTheme as EventListener);
    window.addEventListener("storage", syncTheme);
    return () => {
      window.removeEventListener("sigapro-theme-change", syncTheme as EventListener);
      window.removeEventListener("storage", syncTheme);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const mobileMedia = window.matchMedia("(max-width: 767px)");
    const desktopTopbarMedia = window.matchMedia("(min-width: 1024px)");
    const syncViewport = () => {
      setIsMobileViewport(mobileMedia.matches);
      setIsDesktopTopbarViewport(desktopTopbarMedia.matches);
    };

    syncViewport();
    mobileMedia.addEventListener("change", syncViewport);
    desktopTopbarMedia.addEventListener("change", syncViewport);
    return () => {
      mobileMedia.removeEventListener("change", syncViewport);
      desktopTopbarMedia.removeEventListener("change", syncViewport);
    };
  }, []);

  const availableThemePresets = isMobileViewport ? mobileThemePresets : desktopThemePresets;
  const defaultSigaproThemePreset =
    desktopThemePresets.find((preset) => preset.id === "claro-verde") ?? desktopThemePresets[0];

  const appliedTheme = themeOverride ?? null;
  const resolvedThemePreset =
    desktopThemePresets.find(
      (preset) =>
        preset.primary === appliedTheme?.primary &&
        preset.accent === appliedTheme?.accent &&
        preset.background === appliedTheme?.background &&
        !!preset.inverseMain === !!appliedTheme?.inverseMain,
    ) ??
    desktopThemePresets.find(
      (preset) =>
        preset.primary === municipalityTheme.primary &&
        preset.accent === municipalityTheme.accent,
    ) ??
    defaultSigaproThemePreset;
  const stableMunicipalityTheme =
    municipalityLoading && effectiveThemeCache
      ? {
          primary: effectiveThemeCache.primary || municipalityTheme.primary,
          accent: effectiveThemeCache.accent || municipalityTheme.accent,
        }
      : municipalityTheme;

  const primaryColor =
    appliedTheme?.primary ||
    stableMunicipalityTheme.primary ||
    municipalityTheme.primary ||
    activeInstitutionTheme?.primary ||
    resolvedThemePreset.primary ||
    "#123f32";
  const accentColor =
    appliedTheme?.accent ||
    stableMunicipalityTheme.accent ||
    activeInstitutionTheme?.accent ||
    resolvedThemePreset.accent ||
    "#22c55e";
  const inverseThemeHint = appliedTheme?.inverseMain ?? resolvedThemePreset.inverseMain ?? false;
  const pageBackground =
    appliedTheme?.background ||
    (municipalityLoading ? effectiveThemeCache?.background : undefined) ||
    resolvedThemePreset.background ||
    "#f3faf7";
  const sidebarFill = darken(primaryColor, 9);
  const topbarFill = darken(primaryColor, -5);
  const topbarHighlight = darken(primaryColor, -11);
  const topbarDepth = darken(primaryColor, 2);
  const footerFill = sidebarFill;
  const darkSidebar = isDarkSurface(sidebarFill);
  const bannerMid = darken(primaryColor, -4);
  const activeBg = darken(primaryColor, -14);

  const itScope=session.municipalityId??session.tenantId??"";
  const activeTiDepartment=isInternalRole(session.role)&&session.role!=="prefeitura_admin"&&isMunicipalTiDepartmentLabel(session.department);
  const specialistWorkspace=session.role!=="prefeitura_admin"&&isInternalRole(session.role)?municipalSpecialistWorkspace(session.department):null;
  const cultureHealthArea=session.role!=="prefeitura_admin"&&isInternalRole(session.role)?municipalCultureHealthArea(session.department):null;
  const serviceDepartment=session.role!=="prefeitura_admin"&&isInternalRole(session.role)?municipalAdministrativeServiceDepartment(session.department):null;
  const itIdentity=String(session.id)+":"+itScope+":"+session.role+":"+(session.department??"");
  const tiSessionAccess=useMunicipalTiSessionAccess();
  const routeTiAccess=useConfirmedMunicipalTiAdminAccess();
  const sharedTiAccess=tiSessionAccess?.data??routeTiAccess;
  const [itPermissionState,setItPermission]=useState<TiCapabilities&{key:string}>({key:"",allowed:false});
  const itPermission=sharedTiAccess?{...sharedTiAccess,key:itIdentity}:itPermissionState;
  useEffect(()=>{
    let active=true;
    if((tiSessionAccess&&activeTiDepartment)||sharedTiAccess||!itScope||!["prefeitura_admin","prefeitura_supervisor","analista","financeiro","fiscal","setor_intersetorial"].includes(session.role))return ()=>{active=false;};
    void municipalItCommand<TiCapabilities>(itScope,"access").then(result=>{if(active)setItPermission({...result,key:itIdentity,allowed:result.allowed===true});}).catch(()=>{if(active)setItPermission({key:itIdentity,allowed:false});});
    return ()=>{active=false;};
  },[itScope,itIdentity,session.role,sharedTiAccess,activeTiDepartment,Boolean(tiSessionAccess)]);
  const tiSharedHome=activeTiDepartment&&itPermission.key===itIdentity?tiCanonicalAdminLanding(itPermission):null;
  const tiSharedAdmin=!!tiSharedHome;
  const tiSettings=activeTiDepartment&&itPermission.key===itIdentity?tiSettingsAvailable(itPermission):[];
  const feeAdmin = canManageMunicipalFees(session.role,activeTiDepartment, itPermission.key===itIdentity ? itPermission : null);
  const visibleNavItems = navItems
    .map((item) => {
      if ("internalOnly" in item && item.internalOnly && !isInternalRole(session.role)) return null;

      const isExternalProfessional = isExternalProfessionalRole(session.role);
      if(item.to==="/prefeitura/servicos"&&session.role!=="prefeitura_admin"&&!serviceDepartment&&!/protocolo/i.test(session.department||"")&&!(session.role==="prefeitura_supervisor"&&!activeTiDepartment&&canAccessMunicipalArea(session,"analise")))return null;
      if(item.to==="/prefeitura/servicos"&&serviceDepartment&&planEntitlements.isDenialConfirmed&&!planEntitlements.canUseModule(serviceDepartment==="fiscal"?"Analise tecnica":"Financeiro"))return null;
      if(item.to==="/prefeitura/servicos"&&session.role!=="prefeitura_admin"&&canAccessMunicipalArea(session,"protocolos")&&can(session,"manage_protocols")&&!(planEntitlements.isDenialConfirmed&&!planEntitlements.canUseModule("Protocolo digital")))return null;
      if(item.to==="/prefeitura/comunicacoes"&&(!itScope||!["prefeitura_admin","prefeitura_supervisor","analista","financeiro","fiscal","setor_intersetorial"].includes(session.role)||activeTiDepartment&&!itPermission.communicationsRead))return null;
      // Keep municipal administration accessible alongside TI.
      if(activeTiDepartment&&item.to!=="/prefeitura/ti"&&item.to!=="/perfil"&&item.to!=="/notificacoes"&&item.to!=="/dashboard"&&!(tiSharedAdmin&&["/prefeitura","/prefeitura/comunicacoes"].includes(item.to))&&!(item.to==="/configuracoes"&&tiSettings.length))return null;
      if(item.to==="/prefeitura/ti"&&!activeTiDepartment&&!(itScope&&session.role==="prefeitura_admin")&&!(itPermission.key===itIdentity&&itPermission.allowed))return null;

      if(item.to==="/prefeitura/habitacao"&&!(session.role==="prefeitura_admin"||isInternalRole(session.role)&&(isMunicipalHousingDepartment(session.department)||canAccessMunicipalArea(session,"financeiro")||canAccessMunicipalArea(session,"protocolos")&&/protocolo|^prot$/i.test(session.department||""))))return null;
      const citizenLicenseItem=item.to==="/externo/alvaras"||item.to==="/externo/habitacao";
      if(citizenLicenseItem&&!["property_owner","proprietario_consulta"].includes(session.role))return null;
      if (item.to.startsWith("/externo") && !isExternalProfessional && !citizenLicenseItem) return null;
      if(item.to==="/prefeitura/alvaras"&&!["prefeitura_admin","prefeitura_supervisor","setor_intersetorial","fiscal","analista","financeiro"].includes(session.role))return null;

      // Cadastro institucional e organograma completo são exclusivos da administração.
      if (
        session.role !== "master_admin" &&
        session.role !== "master_ops" &&
        session.role !== "prefeitura_admin" &&
        (item.to === "/prefeitura" || item.to === "/prefeitura/organograma" || item.to === "/configuracoes") && !(tiSharedAdmin&&item.to==="/prefeitura")&&!(item.to==="/configuracoes"&&tiSettings.length)
      ) {
        return null;
      }

      // Funcionários comuns visualizam apenas a pasta operacional do próprio departamento.
      if (item.to.startsWith("/prefeitura/protocolos") && !canAccessMunicipalArea(session, "protocolos")) return null;
      if (item.to.startsWith("/prefeitura/analise") && !canAccessMunicipalArea(session, "analise")) return null;
      if (item.to.startsWith("/prefeitura/financeiro") && !canAccessMunicipalArea(session, "financeiro")) return null;

      // Durante F5/login o contrato ainda pode estar sincronizando.
      // Não remova itens do menu nesse intervalo: isso fazia toda a lateral
      // encolher/reorganizar e depois voltar. A filtragem só ocorre quando
      // o estado contratual atual estiver definitivamente resolvido.
      if (
        item.module &&
        planEntitlements.isDenialConfirmed &&
        !planEntitlements.canUseModule(item.module)
      ) {
        return null;
      }
      const visibleChildren = (item.children ?? []).filter(
        (child) => child.to!=="/prefeitura/servicos"||(session.role!=="prefeitura_admin"&&!serviceDepartment)
      ).filter(
        (child) =>
          !("permission" in child) ||
          !child.permission ||
          can(session, child.permission as Permission),
      );
      const parentAllowed = can(session, item.permission)||(tiSharedAdmin&&item.to==="/prefeitura")||(item.to==="/configuracoes"&&tiSettings.length>0);
      if (!parentAllowed && visibleChildren.length === 0) return null;
      if (item.key && !item.essential && !isItemVisible(item.key as MenuPreferenceKey)) return null;
      return { ...item, children: item.to==="/prefeitura/ti"?visibleChildren.filter(child=>{const section=tiSectionFromPath(child.to);return !!section&&(!tiSharedAdmin||!["overview","staff","organization","docs","history"].includes(section))&&canOpenTiSection(section,session.role==="prefeitura_admin"?{admin:true}:itPermission.key===itIdentity?itPermission:null);}):visibleChildren };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const visibleNavItemsResolved = visibleNavItems.flatMap<AppSidebarItem>((item) => {
    if(activeTiDepartment&&item.to==="/dashboard")return [];
    if(item.to==="/prefeitura/alvaras"&&cultureHealthArea)return [{...item,label:cultureHealthArea==="cultura"?"Cultura e Eventos":"Vigilância Sanitária"}];
    if(item.to==="/prefeitura/servicos"&&serviceDepartment)return serviceDepartment==="fiscal"?[{...item,to:"/prefeitura/fiscalizacao",label:"Fiscalização",children:[{to:"/prefeitura/fiscalizacao/atendimentos",label:"Manifestações do cidadão",icon:Mail},{to:"/prefeitura/fiscalizacao",label:"Vistorias e solicitações",icon:ListChecks}]}]:[{...item,to:"/prefeitura/cadastro-imobiliario",label:"Cadastro Imobiliário / IPTU",children:[{to:"/prefeitura/cadastro-imobiliario?secao=inscricoes",label:"Inscrições municipais",icon:Layers},{to:"/prefeitura/cadastro-imobiliario?secao=solicitacoes",label:"Solicitações",icon:ListChecks}]}];
    if(item.to==="/prefeitura/servicos"&&session.role==="prefeitura_admin")return [item,{...item,to:"/prefeitura/fiscalizacao",label:"Fiscalização"},{...item,to:"/prefeitura/cadastro-imobiliario",label:"Cadastro Imobiliário / IPTU"}];
    if(session.role==="prefeitura_admin"&&item.to==="/prefeitura/organograma")return [];
    if(activeTiDepartment&&item.to==="/configuracoes"&&tiSettings.length)return [{...item,label:"Cadastro e Gestão",children:tiSettings.map(s=>({to:"/configuracoes?secao="+s.section,label:s.label,icon:s.section==="ti-armazenamento"?Layers:s.section==="ti-diagnostico"?Network:s.section==="ti-contatos"?Mail:s.section==="ti-incidentes"?ListChecks:s.section==="ti-operacao"?History:MonitorCog}))}];
    if(session.role==="prefeitura_admin"&&item.to==="/configuracoes")return [{...item,children:[...(item.children??[]),...tiSettingsAvailable({admin:true}).map(s=>({to:"/configuracoes?secao="+s.section,label:s.label,icon:MonitorCog}))]}];
    if(tiSharedAdmin&&item.to==="/prefeitura"&&!itPermission.requestRead&&!itPermission.orgRead&&!itPermission.historyRead)return [];
    if(tiSharedAdmin&&item.to==="/prefeitura")return [{...item,label:"Administração municipal",children:MUNICIPAL_ADMIN_SECTIONS.filter(s=>s.value==="usuarios"?itPermission.requestRead:s.value==="organograma"?itPermission.orgRead:s.value==="historico"?itPermission.historyRead:false).map(s=>({to:s.to,label:s.label,icon:s.value==="usuarios"?UserRound:s.value==="historico"?History:Network}))}];
    if(tiSharedAdmin&&item.to==="/prefeitura/ti")return item.children?.length===1?[{...item,to:item.children[0].to,label:item.children[0].label,children:undefined}]:item.children?.length?[{...item,label:"Atendimento de TI"}]:[];
    if(session.role==="prefeitura_admin"&&item.to==="/prefeitura")return [{...item,label:"Administração municipal",children:MUNICIPAL_ADMIN_SECTIONS.map(section=>({to:section.to,label:section.label,icon:section.value==="usuarios"?UserRound:section.value==="organograma"?Network:section.value==="historico"?History:section.value==="fila"?ListChecks:LayoutDashboard}))}];
    if ((session.role === "master_admin" || session.role === "master_ops") && item.to === "/master") {
      return [{ ...item, label: "Cadastro e Gestão" }];
    }
    if ((session.role === "master_admin" || session.role === "master_ops") && item.to === "/configuracoes") {
      return [];
    }

    if (isExternalProfessionalRole(session.role)) {
      // Dashboard do profissional é /dashboard. O portal /externo continua
      // existindo como área operacional, mas nunca substitui a home executiva.
      if (item.to === "/externo/controle") {
        return [{
          ...item,
          children: (item.children ?? []).filter((child) => child.to !== "/externo"),
        }];
      }
    }

    return [item];
  });

  const isAdministrativeSidebar =
    session.role === "master_admin" || session.role === "master_ops" || session.role === "prefeitura_admin" || tiSharedAdmin;

  const visibleManagementItems = visibleNavItemsResolved.filter((item) => sidebarBelongsTo(item.to,managementNavItems));
  const tiTechnicalItems:AppSidebarItem[]=activeTiDepartment?visibleManagementItems.filter(item=>sidebarBasePath(item.to)==="/configuracoes").flatMap(item=>(item.children??[]).map(child=>({to:child.to,label:child.label,icon:child.icon??item.icon}))):[];
  const tiTechnicalTitle=itPermission.sectorCode==="TI-INF"?"Infraestrutura e Redes":itPermission.sectorCode==="TI-SIS"?"Sistemas e Suporte":"Configurações técnicas";
  const visibleOperationalItems = visibleNavItemsResolved.filter((item) =>
    isAdministrativeSidebar ? sidebarBelongsTo(item.to,operationalNavItems) : !sidebarBelongsTo(item.to,managementNavItems),
  );
  const visibleFinanceItems = visibleOperationalItems.filter((item) => financeNavItems.includes(item.to));
  const visibleSupportItems = visibleOperationalItems.filter((item) => supportNavItems.includes(item.to));
  const visiblePrimaryItems = visibleOperationalItems.filter((item) => !financeNavItems.includes(item.to) && !supportNavItems.includes(item.to));
  const dashboardSidebarItem = isAdministrativeSidebar
    ? visiblePrimaryItems.find((item) => item.to === "/dashboard") ?? null
    : null;
  const feeFolder:AppSidebarItem = {
    to:"/prefeitura/taxas",label:"Financeiro",icon:Landmark,
    children:[
      {to:"/prefeitura/taxas",label:"Taxas e valores",icon:FileBarChart2},
      ...(session.role==="prefeitura_admin" && visibleManagementItems.some(item=>item.to==="/prefeitura/arrecadacao")
        ? [{to:"/prefeitura/arrecadacao",label:"Guias e Arrecadação",icon:Landmark}] : []),
    ],
  };
  const administrativeItems = isAdministrativeSidebar || feeAdmin
    ? [
        ...(dashboardSidebarItem ? [dashboardSidebarItem] : []),
        ...visibleManagementItems.filter(item=>(!activeTiDepartment||sidebarBasePath(item.to)!=="/configuracoes")&&(!feeAdmin||item.to!=="/prefeitura/arrecadacao")),
        ...(feeAdmin && !(planEntitlements.isDenialConfirmed&&!planEntitlements.canUseModule("Configurações"))?[feeFolder]:[]),
      ]
    : [];
  const operationalItems = isAdministrativeSidebar
    ? visiblePrimaryItems.filter((item) => item.to !== "/dashboard")
    : visiblePrimaryItems;
  const sidebarGroups = [
    ...(tiTechnicalItems.length&&["TI-INF","TI-SIS"].includes(itPermission.sectorCode??"")?[{title:tiTechnicalTitle,items:tiTechnicalItems}]:[]),
    ...(isAdministrativeSidebar || feeAdmin ? [{ title: "Administração", items: administrativeItems }] : []),
    ...(tiTechnicalItems.length&&!["TI-INF","TI-SIS"].includes(itPermission.sectorCode??"")?[{title:tiTechnicalTitle,items:tiTechnicalItems}]:[]),
    { title: "Operação", items: operationalItems },
    { title: "Financeiro", items: visibleFinanceItems },
    { title: "Apoio", items: visibleSupportItems },
  ];

  const visibleTenantProcesses = getVisibleProcessesByScope(session, activeInstitutionId, processes);
  const currentProcessRouteMatch = location.pathname.match(/^\/processos\/([^/?#]+)/);
  const currentProcessId = currentProcessRouteMatch?.[1] ? decodeURIComponent(currentProcessRouteMatch[1]) : "";
  const markerIdentityReady = storeIdentityConfirmed && !!signedInProfileId && signedInProfileId === session.id;
  const currentProcess = markerIdentityReady && currentProcessId
    ? visibleTenantProcesses.find((process) => process.id === currentProcessId) ?? null
    : null;
  const currentProcessMarkers = (currentProcess?.tags ?? []).map(tag=>({...parseMarker(tag),tag}));
  const bookmarkedProcesses = (markerIdentityReady ? visibleTenantProcesses : []).filter((process) => (process.tags ?? []).length > 0);
  const bookmarkedMarkers = useMemo(
    () =>
      bookmarkedProcesses.map((process) => {
        const firstTag = (process.tags ?? [])[0] ?? "";
        const parsed = parseMarker(firstTag);
        return {
          process,
          marker: parsed,
        };
      }),
    [bookmarkedProcesses],
  );
  const systemMarkerPresets = useMemo(
    () => markerPresets.filter((preset) => preset.system || SYSTEM_MARKER_IDS.has(preset.id)),
    [markerPresets],
  );
  const customMarkerPresets = useMemo(
    () => markerPresets.filter((preset) => !(preset.system || SYSTEM_MARKER_IDS.has(preset.id))),
    [markerPresets],
  );
  const activeMarkerCount = useMemo(
    () => markerPresets.filter((preset) => preset.active).length,
    [markerPresets],
  );
  const inactiveMarkerCount = markerPresets.length - activeMarkerCount;
  const recentMarkerEntries = useMemo(() => bookmarkedMarkers.slice(0, 6), [bookmarkedMarkers]);
  const selectedMarkerColorLabel =
    MARKER_COLOR_OPTIONS.find((option) => option.value === markerColor)?.label ?? "Cor personalizada";
  const globalSearchItems = useMemo(() => {
    const items: {
      id: string;
      label: string;
      description?: string;
      group: string;
      onSelect: () => void;
    }[] = [];

    visibleNavItemsResolved.forEach((item) => {
      items.push({
        id: `page-${item.to}`,
        label: institutionalMenuLabel(item.label),
        description: "Acesso rápido",
        group: "Páginas",
        onSelect: () => navigate(item.to),
      });
      (item.children ?? []).forEach((child) => {
        items.push({
          id: `page-${child.to}`,
          label: institutionalMenuLabel(child.label),
          description: institutionalMenuLabel(item.label),
          group: "Páginas",
          onSelect: () => navigate(child.to),
        });
      });
    });

    visibleTenantProcesses.slice(0, 8).forEach((process) => {
      items.push({
        id: `process-${process.id}`,
        label: process.protocol || process.title || "Processo sem título",
        description: process.title || "Processo administrativo",
        group: "Processos",
        onSelect: () => navigate(buildProcessPath(process)),
      });
    });

    if ((session.role === "master_admin" || session.role === "master_ops") && institutions.length > 0) {
      institutions.slice(0, 6).forEach((institution) => {
        items.push({
          id: `tenant-${institution.id}`,
          label: institution.name,
          description: institution.city ? `${institution.city} • ${institution.state}` : "Prefeitura cliente",
          group: "Prefeituras",
          onSelect: () => navigate("/master"),
        });
      });
    }

    if (
      session.role === "master_admin" ||
      session.role === "master_ops" ||
      session.role === "prefeitura_admin"
    ) {
      items.push({
        id: "action-settings",
        label: "Configurações institucionais",
        description: "Branding e preferências",
        group: "Ações rápidas",
        onSelect: () => navigate("/configuracoes"),
      });
    }
    items.push({
      id: "action-profile",
      label: "Meu perfil",
      description: "Conta e identidade",
      group: "Ações rápidas",
      onSelect: () => navigate("/perfil"),
    });

    return items;
  }, [institutions, navigate, session.role, visibleNavItemsResolved, visibleTenantProcesses]);

  const filteredSearchItems = useMemo(() => {
    const query = commandQuery.trim().toLowerCase();
    if (!query) return globalSearchItems;
    return globalSearchItems.filter((item) => {
      const content = `${item.label} ${item.description || ""}`.toLowerCase();
      return content.includes(query);
    });
  }, [commandQuery, globalSearchItems]);

  const groupedSearchItems = useMemo(() => {
    const groups = new Map<string, typeof filteredSearchItems>();
    filteredSearchItems.forEach((item) => {
      const groupItems = groups.get(item.group) ?? [];
      groupItems.push(item);
      groups.set(item.group, groupItems);
    });
    return Array.from(groups.entries());
  }, [filteredSearchItems]);

  const accountIdentityConfirmed = session.id !== "unknown" && (authenticatedProfileId === session.id || (!authenticatedProfileId && authenticatedUserId === session.id));
  const accountMunicipalityId = session.municipalityId || session.tenantId || "";
  const accountGeneration = useMunicipalSessionGeneration();
  const accountContextKey = JSON.stringify([session.id, accountMunicipalityId, session.role, session.department, session.accountStatus, accountIdentityConfirmed, accountGeneration]);
  const ownLeadershipLive = useOwnMunicipalLeadership(accountMunicipalityId, session.id,
    ["prefeitura_admin","prefeitura_supervisor","analista","financeiro","fiscal","setor_intersetorial"].includes(session.role) &&
      accountIdentityConfirmed && session.accountStatus === "active", accountContextKey);
  const departmentMenuLive = useMunicipalDepartmentMenu(session, accountIdentityConfirmed);
  const accountContent = useMemo(() => ({leadership:ownLeadershipLive,departments:departmentMenuLive}), [ownLeadershipLive, departmentMenuLive]);
  const accountMenu = useAtomicAccountMenu(
    JSON.stringify([accountContextKey,location.pathname]),
    isDesktopTopbarViewport ? "desktop" : "mobile",
    Boolean(accountDock) && ownLeadershipLive.status !== "loading" && departmentMenuLive.status !== "loading",
    accountContent, JSON.stringify(accountContent),
  );
  const ownLeadership = accountMenu.content?.leadership ?? ownLeadershipLive;
  const departmentMenu = accountMenu.content?.departments ?? departmentMenuLive;
  const authorityIdentity=useMunicipalIdentityBadges(session.municipalityId||session.tenantId||"",session.id,isInternalRole(session.role)&&session.id!=="unknown"&&(authenticatedProfileId===session.id||(!authenticatedProfileId&&authenticatedUserId===session.id))?[session.id]:[],session.department||"").get(session.id);
  const fullUserName = displayProfile?.fullName?.trim() || session.name || "Usuário institucional";
  const displayUserName = formatDisplayText(fullUserName, "name", {
    fallback: "Usuário institucional",
    maxLength: 34,
  });
  // A foto cadastrada é a identidade visual da conta em toda a plataforma.
  // Cadastros antigos podem ter useAvatarInHeader=false mesmo com foto R2
  // válida; esse campo legado não deve ocultar uma imagem já salva.
  const topbarAvatarImageUrl = resolveProfileAvatarDisplayUrl(displayProfile) || null;
  // Só uma leitura REMOTA já confirmada para a conta atual pode remover a
  // imagem existente. Lacunas de hidratação/refresh não equivalem a "foto
  // excluída" e não podem fazer o cabeçalho trocar para iniciais.
  const topbarPhotoRemovalConfirmed = Boolean(
    dataReadyForCurrentUser &&
    source === "remote" &&
    userProfile &&
    !profileHasAvatar &&
    !cachedHasAvatar
  );
  const topbarAvatarCrop = useMemo(() => {
    if (!topbarAvatarImageUrl) return undefined;
    return {
      scale: Number(displayProfile?.avatarScale ?? 1),
      offsetX: Number(displayProfile?.avatarOffsetX ?? 0),
      offsetY: Number(displayProfile?.avatarOffsetY ?? 0),
      editorSize: DEFAULT_AVATAR_EDITOR_DIAMETER,
    };
  }, [topbarAvatarImageUrl, displayProfile?.avatarOffsetX, displayProfile?.avatarOffsetY, displayProfile?.avatarScale]);
  const activeLeadership=ownLeadershipLive.rows.find(row=>row.isCurrent&&row.canManage);
  const activeLeadershipTitle=activeLeadership?({diretoria:"Diretor",secretaria:"Secretário",diretoria_adjunta:"Diretor adjunto",secretaria_adjunta:"Secretário adjunto"} as const)[activeLeadership.kind]:null;
  const roleLabel = humanizeRoleLabel(session.role==="prefeitura_supervisor"?(activeLeadershipTitle||session.profileLabel||roleLabels[session.role]):userProfile?.professionalType?.trim() || roleLabels[session.role], "Usuário");
  const displaySessionEmail = formatDisplayText(session.email, "email", {
    fallback: "E-mail não informado",
    maxLength: 30,
  });
  const institutionDisplayName = municipalityName || activeInstitution?.name || "SIGAPRO";
  const showMunicipalOrganogramShortcut =
    !activeTiDepartment && (isInternalRole(session.role) || location.pathname.startsWith("/prefeitura/"));

  const departmentOwnershipKey =
    location.pathname.startsWith("/prefeitura/financeiro")
      ? "financeiro"
      : location.pathname.startsWith("/prefeitura/protocolos")
        ? "protocolo"
        : location.pathname.startsWith("/prefeitura/analise")
          ? "analise"
          : location.pathname.startsWith("/externo")
            ? "acesso_externo"
            : null;
  const defaultDepartmentOwnership =
    departmentOwnershipKey === "financeiro"
      ? { secretaria: "Secretaria de Finanças", diretoria: "Diretoria Financeira" }
      : departmentOwnershipKey === "protocolo"
        ? { secretaria: "Secretaria de Administração", diretoria: "Diretoria de Protocolo" }
        : departmentOwnershipKey === "analise"
          ? {
              secretaria: tenantSettings?.secretariaResponsavel || "Secretaria de Urbanismo",
              diretoria: tenantSettings?.diretoriaResponsavel || "Diretoria de Urbanismo",
            }
          : departmentOwnershipKey === "acesso_externo"
            ? {
                secretaria: tenantSettings?.secretariaResponsavel || "Secretaria de Urbanismo",
                diretoria: tenantSettings?.diretoriaResponsavel || "Diretoria de Atendimento e Aprovação",
              }
            : null;
  const configuredDepartmentOwnership =
    departmentOwnershipKey ? tenantSettings?.departmentOwnership?.[departmentOwnershipKey] : null;
  const activeDepartmentOwnership = defaultDepartmentOwnership
    ? {
        secretaria:
          configuredDepartmentOwnership?.secretaria?.trim() ||
          defaultDepartmentOwnership.secretaria,
        diretoria:
          configuredDepartmentOwnership?.diretoria?.trim() ||
          defaultDepartmentOwnership.diretoria,
      }
    : null;

  const rawInstitutionDisplaySubtitle =
    activeDepartmentOwnership?.secretaria ||
    officialHeaderText ||
    tenantSettings?.secretariaResponsavel ||
    "Identidade institucional ativa";
  const normalizeInstitutionText = (value: string) =>
    value.trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
  const institutionDisplaySubtitle =
    normalizeInstitutionText(rawInstitutionDisplaySubtitle) === normalizeInstitutionText(institutionDisplayName)
      ? tenantSettings?.secretariaResponsavel?.trim() || "Identidade institucional ativa"
      : rawInstitutionDisplaySubtitle;
  const institutionFooterTitle =
    tenantSettings?.secretariaResponsavel ||
    officialHeaderText ||
    "Secretaria não informada";
  const institutionFooterTitleLines = splitInstitutionTitle(institutionFooterTitle);
  const institutionFooterCity =
    ("city" in (activeInstitution ?? {}) && activeInstitution?.city
      ? activeInstitution.city
      : municipality?.name?.replace(/^Prefeitura\s+(?:de|da|do)\s+/i, "")) ||
    "Município não informado";
  const footerUsesSecretariat = tenantSettings?.footerContactSource === "secretaria";
  const institutionFooterPhone = footerUsesSecretariat
    ? tenantSettings?.secretariaTelefone || "Telefone não informado"
    : tenantSettings?.diretoriaTelefone || "Telefone não informado";
  const institutionFooterEmail = footerUsesSecretariat
    ? tenantSettings?.secretariaEmail || "E-mail não informado"
    : tenantSettings?.diretoriaEmail || "E-mail não informado";
  const institutionFooterSignature =
    officialFooterText || "SIGAPRO — Plataforma institucional para aprovação de projetos";
  const institutionFooterState =
    municipality?.state || ("state" in (activeInstitution ?? {}) ? activeInstitution?.state : undefined);
  const footerAddress = tenantSettings?.endereco?.trim() || "";
  const footerAddressLines = formatInstitutionAddress(footerAddress, institutionFooterCity, institutionFooterState);
  const footerPhoneDisplay = formatInstitutionPhone(institutionFooterPhone);
  const footerEmailDisplay = hasInstitutionEmail(institutionFooterEmail)
    ? institutionFooterEmail.trim()
    : "";
  const activeThemePreset =
    availableThemePresets.find(
      (preset) =>
        preset.primary === primaryColor &&
        preset.accent === accentColor &&
        (preset.background || "#ffffff") === pageBackground &&
        !!preset.inverseMain === !!inverseThemeHint,
    ) ??
    desktopThemePresets.find(
      (preset) =>
        preset.primary === primaryColor &&
        preset.accent === accentColor &&
        (preset.background || "#ffffff") === pageBackground &&
        !!preset.inverseMain === !!inverseThemeHint,
    ) ??
    resolvedThemePreset;
  const activeThemePresetId = activeThemePreset?.id ?? null;
  const inverseMainTheme = inverseThemeHint || !!activeThemePreset?.inverseMain;
  const darkTopbar = inverseMainTheme || isDarkSurface(primaryColor, 0.7);
  const topbarBrandTitle = "SIGAPRO";
  const topbarBrandSubtitle = SIGAPRO_INSTITUTIONAL_NAME;
  const topbarGhostButton = "sig-topbar-control sig-topbar-ghost";
  const topbarSearchButton = "sig-topbar-control sig-topbar-searchbar";
  const topbarIconButton = "sig-topbar-control sig-topbar-icon-button";
  const topbarProfileButton = "sig-topbar-control sig-topbar-profile-trigger";
  const topbarUtilityButtonClass =
    "sig-topbar-action-trigger inline-flex h-[44px] w-[44px] items-center justify-center rounded-[15px] transition duration-200 hover:-translate-y-[1px]";
  const topbarUtilityIconClass = "h-[18px] w-[18px] text-white/92";
  const accountContextLabel = isMasterUser ? "Master" : "Ambiente ativo";
  const accountContextDescription = isMasterUser
    ? "Governança central da plataforma"
    : institutionDisplayName;
  const accountStatusLabel = "Conta ativa";



  useEffect(() => {
    if (loading || session.id === "unknown") return;
    let frame = 0;
    let frame2 = 0;
    frame = window.requestAnimationFrame(() => {
      frame2 = window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event("sigapro-app-stable"));
      });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(frame2);
    };
  }, [loading, session.id, location.pathname, activeInstitutionId, inverseMainTheme]);

  const processShortcutPath = isMunicipalHousingDepartment(session.department)&&session.role!=="prefeitura_admin"&&isInternalRole(session.role)?"/prefeitura/habitacao":specialistWorkspace?(specialistWorkspace==="licencas"?"/prefeitura/alvaras":"/prefeitura/comunicacoes"):activeTiDepartment ? (tiSharedHome??"/prefeitura/ti") : serviceDepartment?(serviceDepartment==="fiscal"?"/prefeitura/fiscalizacao":"/prefeitura/cadastro-imobiliario"):resolveTopbarProcessDestination(session.role);
  const processShortcutLabel = isMunicipalHousingDepartment(session.department)&&session.role!=="prefeitura_admin"&&isInternalRole(session.role)?"Regularização Fundiária":specialistWorkspace?(specialistWorkspace==="licencas"?"Licenciamento da unidade":"Comunicações da unidade"):activeTiDepartment ? (tiSharedHome?"Administração Municipal":"Atendimento de TI") : serviceDepartment?"Serviços da unidade":"Processos";

  const resetMarkerEditor = () => {
    setEditingMarkerId(null);
    setEditingMarkerLabel("");
    setEditingMarkerColor("#2563eb");
  };

  const startMarkerEdit = (preset: MarkerPreset) => {
    setEditingMarkerId(preset.id);
    setEditingMarkerLabel(preset.label);
    setEditingMarkerColor(preset.color || "#2563eb");
    setPendingMarkerRemovalId(null);
  };

  const saveMarkerEdit = (presetId: string) => {
    const nextLabel = editingMarkerLabel.trim();
    if (!nextLabel) return;
    updatePreset(presetId, { label: nextLabel, color: editingMarkerColor });
    resetMarkerEditor();
  };

  const getMarkerDescription = (preset: MarkerPreset) => {
    const description = preset.description?.trim();
    if (description) return description;
    if (preset.system) return "Disponivel para filtros rapidos, triagens e destaques institucionais.";
    return preset.active
      ? "Marcador personalizado ativo para organizar etapas, exigencias e prioridades."
      : "Marcador personalizado pausado. Reative quando quiser voltar a usa-lo.";
  };

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(true);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    if (!commandOpen) {
      setCommandQuery("");
    }
  }, [commandOpen]);

  const handleSignOut = async (destination = "/acesso") => {

    // O signOut limpa a identidade LOCAL de forma síncrona antes do primeiro await.
    // Disparamos essa limpeza no mesmo evento da navegação para que /acesso seja
    // montada diretamente, sem passar por "Validando acesso da Prefeitura".
    const signOutTask = signOut();
    navigate(destination, { replace: true });

    try {
      await signOutTask;
    } catch (error) {
      console.warn("[SIGAPRO] Falha ao encerrar sessao remota apos a troca de rota.", error);
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (municipalityLoading) return;

    const effectiveTheme: LayoutThemeOverride = {
      primary: primaryColor,
      accent: accentColor,
      background: pageBackground,
      inverseMain: inverseMainTheme,
    };

    try {
      document.documentElement.style.setProperty("--sig-initial-bg", pageBackground);
      document.documentElement.style.setProperty("--sig-bg", pageBackground);
      window.localStorage.setItem("sigapro.last-page-background.v2", pageBackground);
      window.localStorage.setItem("sigapro.effective-theme.v2", JSON.stringify(effectiveTheme));
      setEffectiveThemeCache(effectiveTheme);
    } catch {
      // Persistencia visual e opcional; nunca bloquear a interface.
    }
  }, [accentColor, inverseMainTheme, municipalityLoading, pageBackground, primaryColor]);

  const applyLayoutTheme = (theme: LayoutThemeOverride | null) => {
    const normalizedTheme = normalizeLayoutThemeOverride(theme);
    setThemeOverride(normalizedTheme);
    if (typeof window === "undefined") return;

    try {
      const updatedBackground =
        normalizedTheme?.background || defaultSigaproThemePreset.background || "#f3faf7";
      document.documentElement.style.setProperty("--sig-initial-bg", updatedBackground);
      document.documentElement.style.setProperty("--sig-bg", updatedBackground);
      if (normalizedTheme?.primary || normalizedTheme?.accent || normalizedTheme?.background) {
        window.localStorage.setItem("sigapro-layout-theme.v2", JSON.stringify(normalizedTheme));
      } else {
        window.localStorage.removeItem("sigapro-layout-theme.v2");
      }
      window.dispatchEvent(new Event("sigapro-theme-change"));
    } catch {
      // noop
    }
  };
  const getSessionDisplayLabel = (item: typeof session) => {
    const profile = getUserProfile(item.id, item.email);
    const profileName = formatDisplayText(profile?.fullName?.trim() || item.name, "name", {
      fallback: "Usuário",
      maxLength: 24,
    });
    const profileRole = humanizeRoleLabel(profile?.professionalType?.trim() || roleLabels[item.role], "Usuário");
    return `${profileName} - ${profileRole}`;
  };
  const applyMarkerToCurrentProcess = async (preset: MarkerPreset) => {
    if (!currentProcess || !preset.active || markerActionBusy) return;

    const nextLabel = composeProfessionalMarkerLabel(preset.label, preset.emoji);
    if (!nextLabel) return;

    setMarkerActionBusy(true);
    setMarkerActionStatus("");
    try {
      await addProcessMarkerWithColor(currentProcess.id,nextLabel,preset.color || "#2563eb",session.name);

      setMarkerActionStatus(`Marcador "${nextLabel}" aplicado ao processo.`);
    } catch (error) {
      setMarkerActionStatus(
        error instanceof Error ? error.message : "Não foi possível aplicar o marcador.",
      );
    } finally {
      setMarkerActionBusy(false);
    }
  };

  const clearCurrentProcessMarker = async (tag: string) => {
    if (!currentProcess || markerActionBusy || !(currentProcess.tags ?? []).includes(tag)) return;
    setMarkerActionBusy(true);
    setMarkerActionStatus("");
    try {
      await removeProcessMarker(currentProcess.id,tag,session.name);
      setMarkerActionStatus("Marcador individual removido.");
    } catch (error) {
      setMarkerActionStatus(error instanceof Error ? error.message : "Não foi possível remover o marcador.");
    } finally {
      setMarkerActionBusy(false);
    }
  };

  const renderMarkerCard = (preset: MarkerPreset, sectionLabel: string) => {
    const isEditing = editingMarkerId === preset.id;
    const isPendingRemoval = pendingMarkerRemovalId === preset.id;
    const statusLabel = preset.active ? "Ativo" : "Inativo";
    const badgeLabel = preset.system ? "Sistema" : "Personalizado";
    const isAppliedToCurrentProcess =
      currentProcessMarkers.some(marker=>marker.label.trim().toLowerCase()===composeProfessionalMarkerLabel(preset.label,preset.emoji).toLowerCase());
    const canApplyCurrent = canApplyPersonalProcessMarker(currentProcess?.tags ?? [],composeProfessionalMarkerLabel(preset.label,preset.emoji));

    return (
      <div
        key={preset.id}
        className={cn(
          "sig-marker-item rounded-[18px] border px-3 py-3",
          !preset.active && "sig-marker-item-inactive",
        )}
        title={preset.label}
      >
        {isEditing ? (
          <div className="sig-marker-editor space-y-3">
            <div className="flex items-start gap-3">
              <span className="sig-marker-item-icon inline-flex h-10 w-10 items-center justify-center rounded-[14px] border" style={markerIconSurface(editingMarkerColor || "#2563eb")}>
                <Flag
                  className="h-4 w-4 sig-flag-glow sig-flag-filled"
                  style={{ color: editingMarkerColor || "#2563eb", fill: editingMarkerColor || "#2563eb" }}
                />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Editar marcador</p>
                <p className="mt-1 text-[12px] leading-5 text-slate-500">
                  Atualize o nome e a cor sem perder o historico de uso.
                </p>
              </div>
            </div>

            <Input
              value={editingMarkerLabel}
              onChange={(event) => setEditingMarkerLabel(event.target.value)}
              placeholder="Nome do marcador"
              className="sig-marker-input h-10 rounded-[14px] border-slate-200 bg-white/90 px-3 text-[13px]"
            />

            <div className="sig-marker-palette grid grid-cols-2 gap-2">
              {MARKER_COLOR_OPTIONS.map((option) => {
                const isActiveOption = option.value === editingMarkerColor;
                return (
                  <button
                    key={`${preset.id}-${option.value}`}
                    type="button"
                    className={cn(
                      "sig-marker-swatch rounded-[14px] border px-2.5 py-2 text-left transition",
                      isActiveOption && "sig-marker-swatch-active",
                    )}
                    onClick={() => setEditingMarkerColor(option.value)}
                    aria-label={`Selecionar ${option.label}`}
                    title={option.label}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded-[10px] border shadow-[0_0_0_2px_rgba(255,255,255,0.06)]"
                        style={markerSwatchSurface(option.value)}
                      >
                        <Flag className="h-3.5 w-3.5" style={{ color: option.value, fill: option.value }} />
                      </span>
                      <span className="min-w-0 whitespace-normal break-words text-[11px] font-medium">{option.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className="sig-marker-inline-action sig-marker-inline-action-muted"
                onClick={resetMarkerEditor}
              >
                <X className="h-3.5 w-3.5" />
                Cancelar
              </button>
              <button
                type="button"
                className="sig-marker-inline-action sig-marker-inline-action-primary"
                onClick={() => saveMarkerEdit(preset.id)}
              >
                <Check className="h-3.5 w-3.5" />
                Salvar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <span className="sig-marker-item-icon inline-flex h-10 w-10 items-center justify-center rounded-[14px] border" style={markerIconSurface(preset.color || "#2563eb")}>
              <Flag
                className="h-4 w-4 sig-flag-glow sig-flag-filled"
                style={{ color: preset.color || "#2563eb", fill: preset.color || "#2563eb" }}
              />
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 break-words text-[13px] font-semibold text-slate-900">{preset.label}</p>
                <span className={cn("sig-marker-status inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]", preset.active ? "sig-marker-status-active" : "sig-marker-status-inactive")}>
                  {statusLabel}
                </span>
                <span className="sig-marker-item-badge inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
                  {badgeLabel}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{getMarkerDescription(preset)}</p>
              <p className="mt-2 text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">
                {sectionLabel}
              </p>
            </div>

            <div className="sig-marker-actions flex shrink-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                className="sig-marker-action"
                onClick={() => startMarkerEdit(preset)}
                aria-label="Editar marcador"
                title="Editar marcador"
              >
                <PencilLine className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className={cn("sig-marker-action", !preset.active && "sig-marker-action-active")}
                onClick={() => {
                  togglePresetActive(preset.id);
                  setPendingMarkerRemovalId(null);
                }}
                aria-label={preset.active ? "Desativar marcador" : "Ativar marcador"}
                title={preset.active ? "Desativar marcador" : "Ativar marcador"}
              >
                <Power className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className={cn(
                  "sig-marker-delete inline-flex h-9 w-9 items-center justify-center rounded-[12px] transition",
                  isPendingRemoval && "sig-marker-delete-pending",
                )}
                onClick={() => {
                  if (isPendingRemoval) {
                    removePreset(preset.id);
                    if (editingMarkerId === preset.id) resetMarkerEditor();
                    setPendingMarkerRemovalId(null);
                    return;
                  }
                  setPendingMarkerRemovalId(preset.id);
                }}
                aria-label={isPendingRemoval ? "Confirmar exclusao do marcador" : "Excluir marcador"}
                title={isPendingRemoval ? "Confirmar exclusao" : "Excluir marcador"}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        {currentProcess && !isEditing ? (
          <button
            type="button"
            className={cn(
              "sig-marker-apply mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-[12px] border text-[11px] font-semibold transition",
              isAppliedToCurrentProcess
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
            )}
            onClick={() => {
              void applyMarkerToCurrentProcess(preset);
            }}
            disabled={!preset.active || markerActionBusy || isAppliedToCurrentProcess || !canApplyCurrent}
          >
            <Check className="h-3.5 w-3.5" />
            {isAppliedToCurrentProcess ? "Aplicado neste processo" : "Aplicar neste processo"}
          </button>
        ) : null}
      </div>
    );
  };
  const SectionGlyph = location.pathname.startsWith("/prefeitura/financeiro")
    ? Wallet
    : location.pathname.startsWith("/prefeitura/protocolos")
      ? ScrollText
      : location.pathname.startsWith("/prefeitura/analise")
        ? FileText
        : location.pathname.startsWith("/master")
          ? Building2
          : location.pathname.startsWith("/perfil")
            ? UserRound
            : location.pathname.startsWith("/configuracoes")
              ? Settings2
              : location.pathname.startsWith("/externo")
                ? LayoutDashboard
                : location.pathname.startsWith("/historico")
                  ? History
                  : location.pathname.startsWith("/notificacoes")
                    ? Bell
                    : location.pathname.startsWith("/legislacao")
                      ? BookOpenText
                      : MonitorCog;

  return (
    <div
      className={cn(
        "sig-app-frame min-h-screen text-foreground",
        // Tailwind dark: utilities require a .dark ancestor. The institutional
        // theme uses inverse-main; activate both on the SAME authenticated
        // frame, never on html/body (which also contain public routes).
        inverseMainTheme && "dark",
        focusMode && "sig-focus-workspace h-auto overflow-visible",
      )}
      data-focus-mode={focusMode ? "true" : "false"}
      data-communication-reading={communicationReading ? "true" : "false"}
      data-layout-mode={inverseMainTheme ? "inverse-main" : "default"}
      data-premium-design="institutional-v3"
      data-report-municipality={!isMasterUser ? institutionDisplayName : undefined}
      data-report-scope={!isMasterUser ? brandingTenantId ?? undefined : undefined}
      data-report-department={!isMasterUser ? session.department : undefined}
      data-report-logo-primary={!isMasterUser && stableHeaderBranding.tenantId === brandingTenantId ? stableHeaderBranding.logoUrl : undefined}
      data-report-logo-fallback={!isMasterUser && stableHeaderBranding.tenantId === brandingTenantId ? stableHeaderBranding.fallbackLogoUrl : undefined}
      data-theme-family={inverseMainTheme ? "dark" : "light"}
      data-viewport={isMobileViewport ? "mobile" : "desktop"}
      style={
        {
          backgroundColor: pageBackground,
          "--sig-primary": primaryColor,
          "--sig-primary-deep": darken(primaryColor, 10),
          "--sig-primary-soft": withAlpha(primaryColor, "0.12"),
          "--sig-sidebar": sidebarFill,
          "--sig-topbar": topbarFill,
          "--sig-topbar-highlight": topbarHighlight,
          "--sig-topbar-depth": topbarDepth,
          "--sig-footer": footerFill,
          "--sig-sidebar-stripe-width": effectiveSidebarExpanded ? "232px" : "76px",
          "--sig-topbar-height": "60px",
          "--sig-topbar-height-mobile": "60px",
          "--sig-sidebar-fill": sidebarFill,
          "--sig-inverse-accent-soft": withAlpha(accentColor, "0.08"),
          "--sig-inverse-accent-medium": withAlpha(accentColor, "0.16"),
          "--sig-inverse-accent-strong": withAlpha(accentColor, "0.28"),
          "--sig-inverse-border": withAlpha(accentColor, "0.18"),
          "--sig-inverse-icon": "#7dd3fc",
          "--sig-inverse-icon-strong": "#38bdf8",
          "--sig-inverse-surface": darken(primaryColor, 1),
          "--sig-inverse-surface-soft": darken(primaryColor, -4),
          "--sig-inverse-shell-top": darken(primaryColor, 4),
          "--sig-inverse-shell-bottom": darken(primaryColor, -2),
          "--sig-page-background": pageBackground,
        } as React.CSSProperties
      }
    >
      <div
          className="sig-topbar-portal-host"
          data-layout-mode={inverseMainTheme ? "inverse-main" : "default"}
          data-theme-family={inverseMainTheme ? "dark" : "light"}
        >
      <div
        ref={setAccountDock}
        data-account-dock="true"
        className="sig-premium-topbar fixed inset-x-0 top-0 z-50 border-b"
        style={{
          borderBottomColor: withAlpha(primaryColor, "0.18"),
          background: "linear-gradient(180deg, var(--sig-topbar-highlight) 0%, var(--sig-topbar) 48%, var(--sig-topbar-depth) 100%)",
          boxShadow: `inset 0 1px 0 rgba(255,255,255,0.12), inset 0 -1px 0 ${withAlpha(primaryColor, "0.24")}, 0 8px 24px ${withAlpha(primaryColor, "0.18")}`,
        }}
      >
        <div className="sig-topbar-shell flex min-h-[60px] min-w-0 items-center gap-2 px-2.5 sm:px-3 lg:min-h-[60px] lg:gap-2.5 lg:px-4 2xl:px-5">
          <div
            className="sig-topbar-brand-cluster flex min-w-0 flex-1 items-center gap-2.5 pr-1 lg:hidden lg:pr-4"
            style={{ display: isDesktopTopbarViewport ? "none" : undefined }}
            data-topbar-brand-viewport="mobile"
          >
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-[14px] border border-white/10 bg-white/[0.06] text-white transition hover:bg-white/10 lg:hidden"
              aria-label="Abrir menu"
              data-mobile-menu-trigger="true"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="sig-topbar-brand-logo flex h-[46px] w-[46px] shrink-0 items-center justify-center">
              <div className="sig-topbar-brand-badge flex items-center justify-center">
                <TopbarBrandMark />
              </div>
            </div>
            <div className="sig-topbar-brand-copy min-w-0 flex-1">
              <p className="sig-topbar-brand-title min-w-0 text-[11px] font-semibold uppercase tracking-[0.14em] leading-none lg:text-[12px]" title={topbarBrandTitle}>
                {topbarBrandTitle}
              </p>
              <p className="sig-topbar-brand-subtitle mt-1 max-w-[220px] text-[11px] font-medium leading-[1.28] lg:max-w-[320px] lg:text-[12px]" title={topbarBrandSubtitle}>
                {topbarBrandSubtitle}
              </p>
            </div>
          </div>

          <div
            className="sig-topbar-mobile-actions flex min-w-0 shrink-0 items-center gap-1.5 lg:hidden"
            style={{ display: isDesktopTopbarViewport ? "none" : undefined }}
            data-topbar-actions-viewport="mobile"
          >
              <button type="button" onClick={() => setCommandOpen(true)}
                data-mobile-topbar-search="true" aria-label="Busca global" title="Pesquisar"
                className={cn("flex min-w-0 items-center gap-2 rounded-xl px-3 text-left", topbarSearchButton)}>
                <Search className="h-[18px] w-[18px] shrink-0" />
                <span className="min-w-0 truncate text-xs font-semibold">Pesquisar</span>
              </button>
              <Link
                to={processShortcutPath}
                data-topbar-process-shortcut="mobile"
                className={cn(
                  "inline-flex h-[38px] w-[38px] items-center justify-center rounded-[14px] transition duration-200 hover:-translate-y-[1px]",
                  topbarIconButton,
                )}
                aria-label={processShortcutLabel}
                title={processShortcutLabel}
              >
                <ScrollText className="h-[18px] w-[18px] text-white/92" />
              </Link>
              {showMunicipalOrganogramShortcut ? (
                <button
                  type="button"
                  onClick={() => navigate("/prefeitura/organograma")}
                  className={cn(
                    "inline-flex h-[38px] w-[38px] items-center justify-center rounded-[14px] transition duration-200 hover:-translate-y-[1px]",
                    topbarIconButton,
                  )}
                  aria-label="Organograma"
                  data-mobile-topbar-organogram="true"
                  title="Organograma"
                >
                  <Network className="h-[18px] w-[18px] text-white/92" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => navigate("/notificacoes")}
                className={cn(
                  "relative inline-flex h-[38px] w-[38px] items-center justify-center rounded-[14px] p-0 leading-none transition duration-200 hover:-translate-y-[1px]",
                  topbarIconButton,
                )}
                aria-label={`Notificações (${notificationCount})`}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                >
                  <Bell className="block h-[18px] w-[18px] -translate-y-[0.5px] text-white/92" />
                </span>
                {notificationCount > 0 ? (
                  <span className="sig-topbar-notification-badge absolute right-[2px] top-[2px] inline-flex min-h-[16px] min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none">
                    {notificationCount > 99 ? "99+" : notificationCount}
                  </span>
                ) : null}
              </button>
          </div>
          <div data-topbar-account-viewport="mobile" className="min-w-0 shrink-0 lg:hidden"
            style={{ display: isDesktopTopbarViewport ? "none" : undefined }}>
            <DropdownMenu modal={false} open={accountMenu.open("mobile")} onOpenChange={(next) => accountMenu.change("mobile", next)}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex h-[44px] items-center gap-1.5 rounded-[14px] px-2 transition duration-200",
                    topbarGhostButton,
                  )}
                  aria-label="Abrir conta do usuário"
                    data-account-menu-trigger="mobile"
                    aria-busy={accountMenu.pending("mobile") || undefined}
                  title={accountMenu.pending("mobile") ? "Consultando departamentos autorizados…" : "Abrir conta do usuário"}
                >
                  <UserAvatar
                    key={authenticatedAvatarOwnerId || session.id}
                    authenticatedOwnerId={authenticatedAvatarOwnerId}
                    name={displayUserName}
                    imageUrl={topbarAvatarImageUrl}
                    preservePhotoDuringRefresh
                    photoRemovalConfirmed={topbarPhotoRemovalConfirmed}
                    crop={topbarAvatarCrop}
                    size="sm"
                    className="sig-topbar-user-avatar"
                    fallbackClassName="sig-topbar-user-avatar-fallback !bg-[linear-gradient(180deg,#ffffff_0%,#e7edf3_100%)] !text-black"
                  />
                  {accountMenu.pending("mobile") ? <span className="w-3 text-center text-xs text-white/80" role="status" aria-label="Consultando departamentos autorizados">…</span> : <ChevronDown className="h-3 w-3 text-white/80" />}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={0}
                portalContainer={accountDock}
                data-account-panel="mobile"
                data-account-surface="dark"
                className="sig-topbar-account-dropdown border border-white/12 bg-[var(--sig-primary-deep)] p-2 text-white"
                style={{ "--sig-primary-deep": darken(primaryColor, 10) } as React.CSSProperties}
              >
                <DropdownMenuLabel data-personal-identity="mobile" className="min-w-0 rounded-xl border border-white/10 bg-white/5 px-3 py-3">
                  <div className="flex min-w-0 items-center gap-1.5"><MunicipalIdentityPrefix badge={authorityIdentity} dark/><p data-personal-name="true" className="min-w-0 flex-1 break-words text-sm font-semibold [overflow-wrap:anywhere]" title={fullUserName}>{fullUserName.toLocaleUpperCase("pt-BR")}</p></div>
                  <p data-personal-meta="true" className="mt-1 break-words text-xs text-white/85">{roleLabel}</p>
                  {session.department ? <p data-personal-meta="true" className="mt-1 break-words text-xs text-white/75">{session.department}</p> : null}
                  {session.email ? <p data-personal-meta="true" className="mt-1 break-words text-xs text-white/75 [overflow-wrap:anywhere]" title={session.email}>{displaySessionEmail}</p> : null}
                </DropdownMenuLabel>
                {showMunicipalOrganogramShortcut ? (
                  <DropdownMenuItem data-mobile-overflow-action="true" data-profile-organogram="true" className="rounded-xl px-3 py-2.5 focus:bg-white/10" onSelect={() => navigate("/prefeitura/organograma")}>
                    <Network className="mr-2 h-4 w-4" />Organograma
                  </DropdownMenuItem>
                ) : null}
                <MunicipalLeadershipSummary result={ownLeadership} dark={true}/>
                <MunicipalDepartmentSwitcher dark={true} result={departmentMenu} />
                <DropdownMenuSeparator className="bg-white/10" />
                <DropdownMenuItem data-mobile-overflow-action="true" className="rounded-xl px-3 py-2.5 focus:bg-white/10" onSelect={() => setCommandOpen(true)}>
                  <Search className="mr-2 h-4 w-4" />Pesquisar
                </DropdownMenuItem>
                <DropdownMenuItem className="rounded-xl px-3 py-2.5 focus:bg-white/10" onClick={() => navigate("/perfil")}>
                  <UserRound className="mr-2 h-4 w-4" />Meu perfil
                </DropdownMenuItem>
                {can(session, "manage_tenant_branding") ? (
                  <DropdownMenuItem className="rounded-xl px-3 py-2.5 focus:bg-white/10" onClick={() => navigate("/configuracoes")}>
                    <Settings2 className="mr-2 h-4 w-4" />Configurações
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem className="rounded-xl px-3 py-2.5 focus:bg-white/10" onClick={async () => { await handleSignOut("/acesso"); }}>
                  <LayoutDashboard className="mr-2 h-4 w-4" />Trocar conta
                </DropdownMenuItem>
                <DropdownMenuItem className="rounded-xl px-3 py-2.5 text-rose-100 focus:bg-rose-400/10 focus:text-white" onClick={async () => { await handleSignOut("/acesso"); }}>
                  <LogOut className="mr-2 h-4 w-4" />Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div
            className="hidden min-w-0 flex-1 items-center justify-between gap-5 lg:flex"
            style={{ display: isDesktopTopbarViewport ? undefined : "none" }}
            data-topbar-viewport="desktop"
          >
            <div className="sig-topbar-primary-group flex min-w-0 flex-1 items-center gap-4">
              <div className="sig-topbar-brand-cluster flex min-w-0 items-center gap-3.5 pr-1">
                <div className="sig-topbar-brand-logo flex h-[46px] w-[46px] items-center justify-center">
                  <div className="sig-topbar-brand-badge flex items-center justify-center">
                    <TopbarBrandMark />
                  </div>
                </div>
                <div className="sig-topbar-brand-copy min-w-0">
                  <p className="sig-topbar-brand-title text-[13px] font-semibold uppercase tracking-[0.16em] leading-none">
                    {topbarBrandTitle}
                  </p>
                  <p
                    className="sig-topbar-brand-subtitle mt-1 max-w-[330px] overflow-hidden text-[12px] font-medium leading-[1.28] text-ellipsis whitespace-nowrap xl:max-w-[420px]"
                    title={topbarBrandSubtitle}
                  >
                    {topbarBrandSubtitle}
                  </p>
                </div>
              </div>
            </div>

            <div className="sig-topbar-actions-wrap flex shrink-0 items-center gap-2 pr-0.5 2xl:pr-1">
              <button
                type="button"
                className={cn(
                  "sig-topbar-menu-trigger inline-flex h-[38px] items-center gap-2 rounded-[13px] px-2.5 text-[12.5px] font-medium transition duration-200 hover:-translate-y-[1px]",
                  topbarGhostButton,
                )}
                onClick={() => {
                  if (focusMode) {
                    setFocusSidebarOpen((current) => !current);
                    return;
                  }
                  if (communicationReading) {
                    setReadingSidebarExpanded((current) => !current);
                    return;
                  }
                  setSidebarExpanded((current) => {
                    const next = !current;
                    window.localStorage.setItem("sigapro.sidebar.expanded", next ? "1" : "0");
                    return next;
                  });
                }}
                aria-label="Alternar menu lateral"
                aria-expanded={focusMode ? focusSidebarOpen : effectiveSidebarExpanded}
                title={effectiveSidebarExpanded ? "Recolher menu lateral" : "Expandir menu lateral"}
              >
                <span className="sig-topbar-menu-icon inline-flex h-[30px] w-[30px] items-center justify-center rounded-[10px]">
                  <Menu className="h-[18px] w-[18px]" />
                </span>
                <span className="hidden font-semibold tracking-[0.01em] xl:inline">Menu</span>
              </button>

              <div className="sig-topbar-search-wrap relative w-[190px] xl:w-[240px] 2xl:w-[270px]">
                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  className={cn(
                    "sig-topbar-search sig-topbar-search-trigger group flex h-[38px] w-full items-center gap-2 rounded-[13px] px-2.5 transition duration-200 hover:-translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40",
                    topbarSearchButton,
                  )}
                  aria-label="Busca global"
                  title="Pesquisar"
                  data-search-surface={inverseMainTheme ? "light" : "dark"}
                >
                  <span className="sig-topbar-search-icon inline-flex h-[30px] w-[30px] items-center justify-center rounded-[10px] transition">
                    <Search className="h-[18px] w-[18px]" />
                  </span>
                  <span className="sig-topbar-search-label min-w-0 flex-1 truncate text-left text-[14px] font-semibold tracking-[0.01em]">
                    Pesquisar
                  </span>
                </button>
              </div>

            <div className="sig-topbar-group sig-topbar-utility-group flex items-center gap-1.5 rounded-[18px] px-1.5 py-1.5">
                <Link
                  to={processShortcutPath}
                  data-topbar-process-shortcut="desktop"
                  className={cn(
                    "sig-topbar-process-button relative",
                    topbarUtilityButtonClass,
                    topbarIconButton,
                  )}
                  aria-label={processShortcutLabel}
                  title={processShortcutLabel}
                >
                  <ScrollText className={topbarUtilityIconClass} aria-hidden="true" />
                </Link>
                {showMunicipalOrganogramShortcut ? (
                  <button
                    type="button"
                    onClick={() => navigate("/prefeitura/organograma")}
                    className={cn(
                      "sig-topbar-organogram-button relative",
                      topbarUtilityButtonClass,
                      topbarIconButton,
                    )}
                    aria-label="Organograma municipal"
                    title="Organograma municipal"
                  >
                    <Network className={topbarUtilityIconClass} aria-hidden="true" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => navigate("/notificacoes")}
                  className={cn(
                    "sig-topbar-notification-button relative p-0 leading-none",
                    topbarUtilityButtonClass,
                    topbarIconButton,
                  )}
                  aria-label={`Notificações (${notificationCount})`}
                  title="Notificações"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  >
                    <Bell className="block h-[18px] w-[18px] -translate-y-[0.5px] text-white/92" />
                  </span>
                  {notificationCount > 0 ? (
                    <span className="sig-topbar-notification-badge absolute right-[3px] top-[3px] inline-flex min-h-[16px] min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none">
                      {notificationCount > 99 ? "99+" : notificationCount}
                    </span>
                  ) : null}
                </button>

              <div className="sig-topbar-local-popper sig-marker-anchor relative flex shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      topbarUtilityButtonClass,
                      topbarIconButton,
                    )}
                    aria-label="Marcadores"
                    title="Marcadores"
                  >
                    <Flag className={topbarUtilityIconClass} />
                  </button>
                </DropdownMenuTrigger>
              <DropdownMenuContent
                portalContainer={accountDock}
                data-topbar-menu="markers"
                data-topbar-menu-surface={inverseMainTheme ? "dark" : "light"}
                side="bottom"
                align="end"
                sideOffset={0}
                collisionPadding={0}
                className="sig-marker-panel overflow-y-auto border p-3"
              >
                <DropdownMenuLabel className="px-0 py-0">
                  <div className="sig-marker-header rounded-xl border px-3 py-3">
                    <div className="flex items-start gap-3.5">
                      <div className="sig-marker-header-icon flex h-11 w-11 items-center justify-center rounded-[16px] border">
                        <Flag className="h-5 w-5 sig-flag-glow-strong sig-flag-filled text-sky-300" style={{ fill: "#7dd3fc" }} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-slate-500">Marcadores</p>
                            <p className="mt-1 text-[13px] leading-5 text-slate-500">
                              Seus marcadores ficam vinculados ao seu usuário. Crie, nomeie, edite e aplique no processo atual.
                            </p>
                          </div>
                          <div className="sig-marker-header-badge shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
                            {activeMarkerCount} ativos
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {systemMarkerPresets.length > 0 ? (
                            <span className="sig-marker-meta-chip inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
                              <Layers className="h-3.5 w-3.5" />
                              {systemMarkerPresets.length} do sistema
                            </span>
                          ) : null}
                          {customMarkerPresets.length > 0 ? (
                            <span className="sig-marker-meta-chip inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
                              <PlusCircle className="h-3.5 w-3.5" />
                              {customMarkerPresets.length} personalizados
                            </span>
                          ) : null}
                          {inactiveMarkerCount > 0 ? (
                            <span className="sig-marker-meta-chip inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
                              <Power className="h-3.5 w-3.5" />
                              {inactiveMarkerCount} inativos
                            </span>
                          ) : null}
                          {recentMarkerEntries.length > 0 ? (
                            <span className="sig-marker-meta-chip inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
                              <History className="h-3.5 w-3.5" />
                              {recentMarkerEntries.length} em uso
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                </DropdownMenuLabel>

                <div className="mt-3 space-y-3">
                  {currentProcess ? (
                    <section className="sig-marker-current rounded-[22px] border border-slate-200 bg-slate-50/80 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                            Meus marcadores
                          </p>
                          <p className="mt-1 truncate text-[12px] text-slate-500">
                            {currentProcess.protocol || currentProcess.title || "Processo administrativo"}
                          </p>
                        </div>
                        <span className="text-xs text-muted-foreground">{currentProcessMarkers.length}/{MAX_PERSONAL_PROCESS_MARKERS}</span>
                      </div>
                      <div className="mt-3 grid gap-2">
                        {currentProcessMarkers.length===0 && <p className="text-xs text-muted-foreground">Nenhum marcador aplicado.</p>}
                        {currentProcessMarkers.map(marker=>{
                          const {label,emoji}=parseProfessionalMarkerSymbol(marker.label);
                          return <div key={marker.tag} className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-card p-2">
                            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={markerIconSurface(marker.color)}>
                              {emoji||<Flag className="h-4 w-4 sig-flag-filled" style={{color:marker.color,fill:marker.color}}/>}
                            </span>
                            <span className="min-w-0 flex-1 text-xs font-medium text-foreground [overflow-wrap:anywhere]">{label}</span>
                            <Button type="button" size="icon" variant="ghost" disabled={markerActionBusy} aria-label={"Remover marcador "+label} onClick={()=>void clearCurrentProcessMarker(marker.tag)}><X className="h-4 w-4"/></Button>
                          </div>;
                        })}
                        <p className="text-xs text-muted-foreground">Aplique até três marcadores pessoais.</p>
                      </div>
                      {markerActionStatus ? (
                        <p className="mt-3 text-[11px] leading-5 text-slate-500">{markerActionStatus}</p>
                      ) : null}
                    </section>
                  ) : null}

                  <section className="sig-marker-composer rounded-xl border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Novo marcador</p>
                        <p className="mt-1 text-[12px] leading-5 text-slate-500">
                          Crie um marcador pessoal com o nome e a cor que preferir para organizar sua rotina.
                        </p>
                      </div>
                      {markerSavePulse ? (
                        <span className="sig-marker-success inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]">
                          Salvo
                        </span>
                      ) : null}
                    </div>

                    <div className="sig-marker-preview mt-4 flex items-center gap-3 rounded-[18px] border px-3 py-3">
                      <span className="sig-marker-preview-icon inline-flex h-10 w-10 items-center justify-center rounded-[14px] border" style={markerIconSurface(markerColor)}>
                        <Flag
                          className={cn("h-4.5 w-4.5 sig-flag-glow-strong sig-flag-filled", markerSavePulse && "sig-flag-pulse")}
                          style={{ color: markerColor, fill: markerColor }}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-semibold text-slate-900">{markerLabel.trim() || "Novo marcador institucional"}</p>
                        <p className="mt-1 text-[11px] text-slate-500">{selectedMarkerColorLabel}</p>
                      </div>
                    </div>

                    <Input
                      value={markerLabel}
                      onChange={(event) => setMarkerLabel(event.target.value)}
                      placeholder="Ex.: Prioridade de despacho"
                      className="sig-marker-input mt-3 h-11 rounded-[16px] border-slate-200 bg-white/90 px-3 text-[13px]"
                    />

                    <div className="mt-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Paleta institucional</p>
                      <div className="sig-marker-palette mt-2 grid grid-cols-2 gap-2">
                        {MARKER_COLOR_OPTIONS.map((option) => {
                          const isActive = option.value === markerColor;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              className={cn(
                                "sig-marker-swatch group rounded-[16px] border px-2.5 py-2 text-left transition",
                                isActive && "sig-marker-swatch-active",
                              )}
                              onClick={() => setMarkerColor(option.value)}
                              aria-label={`Selecionar ${option.label}`}
                              title={option.label}
                            >
                              <span className="flex items-center gap-2">
                                <span className="inline-flex h-5 w-5 items-center justify-center rounded-[10px] border shadow-[0_0_0_2px_rgba(255,255,255,0.06)]" style={markerSwatchSurface(option.value)}>
                                  <Flag className="h-3.5 w-3.5" style={{ color: option.value, fill: option.value }} />
                                </span>
                                <span className="min-w-0 whitespace-normal break-words text-[11px] font-medium">{option.label}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <Button
                      type="button"
                      className={cn(
                        "sig-marker-save-btn mt-4 h-10 w-full rounded-[16px] text-[12px] font-semibold",
                        markerSavePulse && "sig-flag-pulse",
                      )}
                      onClick={() => {
                        const nextLabel = markerLabel.trim();
                        if (!nextLabel) return;
                        addPreset({
                          label: nextLabel,
                          emoji: "",
                          color: markerColor,
                          description: "Marcador personalizado deste usuário.",
                        });
                        setMarkerLabel("");
                        setPendingMarkerRemovalId(null);
                        resetMarkerEditor();
                        setMarkerSavePulse(true);
                        window.setTimeout(() => setMarkerSavePulse(false), 640);
                      }}
                    >
                      <PlusCircle className="mr-2 h-4 w-4" />
                      Salvar marcador
                    </Button>
                  </section>

                  {systemMarkerPresets.length > 0 ? (
                    <section className="space-y-2">
                      <div className="flex items-center gap-2 px-1">
                        <Layers className="h-4 w-4 text-sky-300" />
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Marcadores do sistema</p>
                      </div>
                      <div className="space-y-2">
                        {systemMarkerPresets.map((preset) => renderMarkerCard(preset, "Base institucional"))}
                      </div>
                    </section>
                  ) : null}

                  <section className="space-y-2">
                    <div className="flex items-center gap-2 px-1">
                      <ListChecks className="h-4 w-4 text-sky-300" />
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Marcadores personalizados</p>
                    </div>
                    {customMarkerPresets.length === 0 ? (
                      <div className="sig-marker-empty rounded-[18px] border border-dashed px-3 py-4 text-[12px] text-slate-500">
                        Nenhum marcador personalizado cadastrado neste usuario.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {customMarkerPresets.map((preset) => renderMarkerCard(preset, "Gestao personalizada"))}
                      </div>
                    )}
                  </section>

                  <section className="space-y-2">
                    <div className="flex items-center gap-2 px-1">
                      <History className="h-4 w-4 text-sky-300" />
                      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Marcadores em uso</p>
                    </div>
                    {recentMarkerEntries.length === 0 ? (
                      <div className="sig-marker-empty rounded-[18px] border border-dashed px-3 py-4 text-[12px] text-slate-500">
                        Nenhum processo marcado recentemente neste contexto.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {recentMarkerEntries.map(({ process, marker }) => (
                          <DropdownMenuItem
                            key={process.id}
                            className="sig-marker-recent group rounded-[18px] border px-3 py-3 text-[13px] text-slate-700"
                            onClick={() => navigate(buildProcessPath(process))}
                            title={marker.label || process.title}
                          >
                            <span className="sig-marker-item-icon mr-3 inline-flex h-10 w-10 items-center justify-center rounded-[14px] border" style={markerIconSurface(marker.color ?? "#2563eb")}>
                              <Flag className="h-4 w-4 sig-flag-glow sig-flag-filled" style={{ color: marker.color ?? "#2563eb", fill: marker.color ?? "#2563eb" }} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold text-slate-900">{process.protocol}</span>
                              <span className="mt-1 block text-xs text-slate-500">{marker.label || process.title}</span>
                            </span>
                            <span className="ml-auto flex flex-col items-end gap-1">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: marker.color }} />
                              <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400">Abrir</span>
                            </span>
                          </DropdownMenuItem>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </DropdownMenuContent>
              </DropdownMenu>
              </div>

              <div className="sig-topbar-local-popper sig-theme-anchor relative flex shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      topbarUtilityButtonClass,
                      topbarIconButton,
                    )}
                    aria-label="Selecionar tema"
                    title={activeThemePreset?.label || "Tema"}
                  >
                    <Palette className={topbarUtilityIconClass} aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
              <DropdownMenuContent
                portalContainer={accountDock}
                data-topbar-menu="themes"
                data-topbar-menu-surface={inverseMainTheme ? "dark" : "light"}
                side="bottom"
                align="end"
                sideOffset={0}
                collisionPadding={0}
                data-theme-panel-mode={inverseMainTheme ? "dark" : "light"}
                className={cn(
                  "sig-theme-panel max-h-[calc(100vh-70px)] w-[min(100vw-24px,272px)] overflow-y-auto rounded-[18px] border p-1.5 shadow-[0_22px_52px_rgba(2,18,35,0.28)] sm:max-h-[calc(100vh-88px)] sm:w-[304px]",
                  inverseMainTheme
                    ? "border-slate-600/70 bg-[#081b2d] text-slate-100"
                    : "border-slate-200 bg-white text-slate-950",
                )}
              >
                <DropdownMenuLabel className="px-3 py-2">
                  <p
                    className={cn(
                      "text-xs font-bold uppercase tracking-[0.08em]",
                      inverseMainTheme ? "!text-sky-100" : "!text-slate-700",
                    )}
                  >
                    Tema do layout
                  </p>
                  <p
                    className={cn(
                      "mt-1 text-[13px] font-normal leading-5",
                      inverseMainTheme ? "!text-slate-300" : "!text-slate-500",
                    )}
                  >
                    {isMobileViewport ? "Escolha entre 4 temas premium do sistema." : "Escolha um tema premium do sistema."}
                  </p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator className={inverseMainTheme ? "bg-white/10" : "bg-slate-200"} />
                {availableThemePresets.map((preset) => {
                  const activeThemeOption = activeThemePresetId === preset.id;
                  return (
                    <DropdownMenuItem
                      key={preset.id}
                      data-theme-option="true"
                      data-theme-option-active={activeThemeOption ? "true" : "false"}
                      className={cn(
                        "my-1 rounded-[14px] border px-3 py-2.5 text-[13px] outline-none transition-colors",
                        inverseMainTheme
                          ? activeThemeOption
                            ? "border-sky-400/40 bg-[linear-gradient(135deg,#123b5b_0%,#0b304c_100%)] !text-white"
                            : "border-transparent bg-transparent !text-slate-100 hover:border-white/10 hover:bg-white/[0.07] focus:bg-white/[0.07]"
                          : activeThemeOption
                            ? "border-sky-200 bg-sky-50 !text-slate-950"
                            : "border-transparent bg-transparent !text-slate-700 hover:border-slate-200 hover:bg-slate-50 focus:bg-slate-50",
                      )}
                      onClick={() =>
                        applyLayoutTheme({
                          primary: preset.primary,
                          accent: preset.accent,
                          background: preset.background,
                          inverseMain: preset.inverseMain,
                        })
                      }
                    >
                      <span
                        className={cn(
                          "mr-3 flex h-9 w-11 shrink-0 overflow-hidden rounded-[11px] border shadow-sm",
                          inverseMainTheme ? "border-white/20" : "border-slate-200",
                        )}
                      >
                        <span className="h-full w-[34%]" style={{ backgroundColor: darken(preset.primary, 10) }} />
                        <span className="h-full w-[38%]" style={{ backgroundColor: preset.primary }} />
                        <span className="h-full w-[28%]" style={{ backgroundColor: preset.background || "#ffffff" }} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "sig-fit-title block whitespace-normal break-words text-[13px] font-semibold",
                            inverseMainTheme ? "!text-white" : "!text-slate-900",
                          )}
                        >
                          {preset.label}
                        </span>
                        <span
                          className={cn(
                            "sig-fit-copy mt-0.5 block text-[11px] leading-5",
                            inverseMainTheme ? "!text-slate-300" : "!text-slate-500",
                            "whitespace-normal break-words",
                          )}
                        >
                          {preset.description}
                        </span>
                      </span>
                      {activeThemeOption ? (
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em]",
                            inverseMainTheme
                              ? "bg-cyan-200 !text-slate-950"
                              : "bg-slate-950 !text-white",
                          )}
                        >
                          Ativo
                        </span>
                      ) : null}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
              </DropdownMenu>
              </div>
            </div>
            <div className="sig-topbar-separator h-9 w-px shrink-0" />

            <div
              className={cn(
                "sig-topbar-account-cluster relative flex h-[46px] shrink-0 items-center gap-0.5 rounded-[15px] border px-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]",
                darkTopbar
                  ? "border-white/12 bg-white/[0.07]"
                  : "border-slate-200/90 bg-white/92",
              )}
            >
              {can(session, "manage_tenant_branding") ? (
                <button
                  type="button"
                  onClick={() => navigate("/configuracoes")}
                  className={cn(
                    "inline-flex h-[38px] w-[38px] items-center justify-center rounded-[12px] transition duration-150",
                    darkTopbar
                      ? "text-slate-100 hover:bg-white/10"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-950",
                  )}
                  aria-label="Configurações"
                  title="Configurações"
                >
                  <Settings2 className="h-[18px] w-[18px]" />
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => void handleSignOut("/acesso")}
                className={cn(
                  "inline-flex h-[38px] w-[38px] items-center justify-center rounded-[12px] transition duration-150",
                  darkTopbar
                    ? "text-rose-200 hover:bg-rose-300/10 hover:text-rose-100"
                    : "text-rose-600 hover:bg-rose-50 hover:text-rose-700",
                )}
                aria-label="Sair"
                title="Sair"
              >
                <LogOut className="h-[18px] w-[18px]" />
              </button>

              <span
                className={cn(
                  "mx-0.5 h-7 w-px",
                  darkTopbar ? "bg-white/12" : "bg-slate-200",
                )}
                aria-hidden="true"
              />

              {/* Non-modal: opening the account menu does not synchronously block
                  outside pointer events / trap focus in the full 120 KB shell. */}
              <DropdownMenu modal={false} open={accountMenu.open("desktop")} onOpenChange={(next) => accountMenu.change("desktop", next)}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      "sig-topbar-profile-cluster flex h-[38px] items-center gap-1.5 rounded-[12px] px-1 pr-1.5 transition duration-150",
                      topbarProfileButton,
                    )}
                    aria-label="Abrir conta do usuário"
                    data-account-menu-trigger="desktop"
                    aria-busy={accountMenu.pending("desktop") || undefined}
                    title={accountMenu.pending("desktop") ? "Consultando departamentos autorizados…" : authorityIdentity?.code ? authorityIdentity.code+" · "+fullUserName : fullUserName}
                  >
                    <UserAvatar
                      key={authenticatedAvatarOwnerId || session.id}
                    authenticatedOwnerId={authenticatedAvatarOwnerId}
                      name={displayUserName}
                      imageUrl={topbarAvatarImageUrl}
                      preservePhotoDuringRefresh
                      photoRemovalConfirmed={topbarPhotoRemovalConfirmed}
                      crop={topbarAvatarCrop}
                      size="md"
                      className="sig-topbar-user-avatar"
                      fallbackClassName="sig-topbar-user-avatar-fallback !bg-[linear-gradient(180deg,#ffffff_0%,#e7edf3_100%)] !text-black"
                    />
                    {accountMenu.pending("desktop") ? <span className="w-3.5 text-center text-xs" role="status" aria-label="Consultando departamentos autorizados">…</span> : <ChevronDown className={cn("h-3.5 w-3.5", darkTopbar ? "text-white/75" : "text-slate-700/75")} />}
                  </button>
                </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={0}
                collisionPadding={0}
                portalContainer={accountDock}
                data-account-panel="desktop"
                data-account-surface={darkTopbar ? "dark" : "light"}
                style={{ "--sig-primary-deep": darken(primaryColor, 10) } as React.CSSProperties}
                className={cn(
                  "sig-topbar-account-dropdown overflow-y-auto border p-3",
                  darkTopbar
                    ? "border-white/12 bg-[var(--sig-primary-deep)] text-slate-100"
                    : "border-slate-200/90 bg-[linear-gradient(180deg,rgba(255,255,255,0.99)_0%,rgba(247,250,253,0.98)_100%)] text-slate-900",
                )}
              >
                <DropdownMenuLabel className="px-0 py-0">
                  <div
                    className={cn(
                      "rounded-[22px] border px-4 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]",
                      darkTopbar
                        ? "border-white/10 bg-[linear-gradient(135deg,rgba(20,88,143,0.24)_0%,rgba(10,25,42,0.74)_100%)]"
                        : "border-slate-200 bg-[linear-gradient(135deg,rgba(219,234,254,0.72)_0%,rgba(255,255,255,0.94)_58%,rgba(241,245,249,0.92)_100%)]",
                    )}
                  >
                    <div className="flex items-start gap-3.5">
                      <div className="relative shrink-0">
                        <UserAvatar
                          key={authenticatedAvatarOwnerId || session.id}
                    authenticatedOwnerId={authenticatedAvatarOwnerId}
                          name={displayUserName}
                          imageUrl={topbarAvatarImageUrl}
                          preservePhotoDuringRefresh
                          photoRemovalConfirmed={topbarPhotoRemovalConfirmed}
                          crop={topbarAvatarCrop}
                          size="lg"
                          className={cn(
                            "sig-topbar-user-avatar !text-black ring-4 shadow-[0_18px_38px_rgba(15,23,42,0.16)]",
                            darkTopbar ? "border-white/18 ring-white/8" : "border-white ring-slate-100",
                          )}
                          fallbackClassName="sig-topbar-user-avatar-fallback !bg-[linear-gradient(180deg,#ffffff_0%,#e7edf3_100%)] !text-black"
                        />
                        <span className={cn("absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full border-2", darkTopbar ? "border-[#0d2237] bg-emerald-300" : "border-white bg-emerald-500")} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <MunicipalIdentityPrefix badge={authorityIdentity} dark={darkTopbar}/>
                          <p className={cn("sig-fit-title text-[15px] font-semibold leading-tight", darkTopbar ? "text-white" : "text-slate-950")} title={fullUserName}>
                            {fullUserName.toLocaleUpperCase("pt-BR")}
                          </p>
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em]",
                              darkTopbar
                                ? "border-sky-300/18 bg-sky-300/12 text-sky-100"
                                : "border-slate-200 bg-white/90 text-slate-600",
                            )}
                          >
                            {accountContextLabel}
                          </span>
                        </div>

                        <p className={cn("mt-2 inline-flex w-fit items-center rounded-full px-2.5 py-1 text-[11px] font-medium", darkTopbar ? "bg-white/10 text-slate-100" : "bg-slate-900/[0.045] text-slate-700")}>
                          {roleLabel}
                        </p>

                        {session.email ? (
                          <p className={cn("sig-fit-copy mt-2 text-[12px] leading-5", darkTopbar ? "text-slate-300" : "text-slate-500")} title={session.email}>
                            {displaySessionEmail}
                          </p>
                        ) : null}

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em]", darkTopbar ? "bg-emerald-400/10 text-emerald-200" : "bg-emerald-50 text-emerald-700")}>
                            <span className={cn("h-1.5 w-1.5 rounded-full", darkTopbar ? "bg-emerald-300" : "bg-emerald-500")} />
                            {accountStatusLabel}
                          </span>
                          <span className={cn("inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-medium", darkTopbar ? "bg-white/8 text-slate-300" : "bg-white/80 text-slate-500")}>
                            {accountContextDescription}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </DropdownMenuLabel>

                <div className="px-1 pt-3">
                  <p className={cn("px-2 text-[10px] font-semibold uppercase tracking-[0.18em]", darkTopbar ? "text-slate-400" : "text-slate-500")}>
                    Ações principais
                  </p>
                </div>

                {showMunicipalOrganogramShortcut ? (
                  <DropdownMenuItem data-profile-organogram="true" className={cn("mt-2 cursor-pointer rounded-xl px-3 py-2.5 text-xs font-semibold", darkTopbar ? "text-slate-100 focus:bg-white/10 focus:text-white" : "text-slate-800 focus:bg-slate-100 focus:text-slate-950")} onSelect={() => navigate("/prefeitura/organograma")}>
                    <Network className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />Organograma
                  </DropdownMenuItem>
                 ) : null}
                <MunicipalLeadershipSummary result={ownLeadership} dark={darkTopbar}/>
                <MunicipalDepartmentSwitcher dark={darkTopbar} result={departmentMenu} />
                <div className="mt-2 space-y-1">
                  <DropdownMenuItem
                    className={cn(
                      "group cursor-pointer rounded-[18px] border border-transparent px-3 py-3 text-left text-[13px] transition-all duration-150",
                      darkTopbar
                        ? "text-slate-100 hover:border-white/14 hover:bg-white/10 hover:shadow-[0_8px_22px_rgba(2,6,23,0.16)] focus:border-white/14 focus:bg-white/10"
                        : "text-slate-700 hover:border-slate-200 hover:bg-slate-100 hover:shadow-sm focus:border-slate-200 focus:bg-slate-100",
                    )}
                    onClick={() => navigate("/perfil")}
                  >
                    <span className={cn("mr-3 flex h-10 w-10 items-center justify-center rounded-[14px] border transition", darkTopbar ? "border-white/10 bg-white/8 text-sky-100 group-hover:border-white/14 group-hover:bg-white/12 group-hover:text-white" : "border-slate-200 bg-white text-slate-600 group-hover:border-slate-300 group-hover:bg-slate-100 group-hover:text-slate-900")}>
                      <UserRound className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("sig-fit-title block text-[13px] font-semibold", darkTopbar ? "text-white" : "text-slate-900")}>
                        Meu perfil
                      </span>
                      <span className={cn("sig-fit-copy mt-1 block text-[11px] leading-5", darkTopbar ? "text-slate-400" : "text-slate-500")}>
                        Dados pessoais, avatar e identidade da conta.
                      </span>
                    </span>
                  </DropdownMenuItem>

                  <DropdownMenuItem
                    className={cn(
                      "group cursor-pointer rounded-[18px] border border-transparent px-3 py-3 text-left text-[13px] transition-all duration-150",
                      darkTopbar
                        ? "text-slate-100 hover:border-white/14 hover:bg-white/10 hover:shadow-[0_8px_22px_rgba(2,6,23,0.16)] focus:border-white/14 focus:bg-white/10"
                        : "text-slate-700 hover:border-slate-200 hover:bg-slate-100 hover:shadow-sm focus:border-slate-200 focus:bg-slate-100",
                    )}
                    onClick={async () => {
                      await handleSignOut("/acesso");
                    }}
                  >
                    <span className={cn("mr-3 flex h-10 w-10 items-center justify-center rounded-[14px] border transition", darkTopbar ? "border-white/10 bg-white/8 text-sky-100 group-hover:border-white/14 group-hover:bg-white/12 group-hover:text-white" : "border-slate-200 bg-white text-slate-600 group-hover:border-slate-300 group-hover:bg-slate-100 group-hover:text-slate-900")}>
                      <LayoutDashboard className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("sig-fit-title block text-[13px] font-semibold", darkTopbar ? "text-white" : "text-slate-900")}>
                        Trocar conta
                      </span>
                      <span className={cn("sig-fit-copy mt-1 block text-[11px] leading-5", darkTopbar ? "text-slate-400" : "text-slate-500")}>
                        Retorna ao acesso para entrar com outra credencial.
                      </span>
                    </span>
                  </DropdownMenuItem>
                </div>

                {sessions.length > 1 ? (
                  <>
                    <DropdownMenuSeparator className={cn("mx-2 my-3", darkTopbar ? "bg-white/10" : "bg-slate-200")} />
                    <div className="px-3 pb-1">
                      <p className={cn("text-[10px] font-semibold uppercase tracking-[0.18em]", darkTopbar ? "text-slate-400" : "text-slate-500")}>
                        Contas disponíveis
                      </p>
                    </div>
                    <div className="space-y-1">
                      {sessions.map((item) => (
                        <DropdownMenuItem
                          key={item.id}
                          className={cn(
                            "group cursor-pointer rounded-[16px] border border-transparent px-3 py-2.5 text-left text-[13px] transition-all duration-150",
                            darkTopbar
                              ? item.id === session.id
                                ? "bg-white/10 text-white"
                                : "text-slate-200 hover:border-white/14 hover:bg-white/10 focus:border-white/14 focus:bg-white/10"
                              : item.id === session.id
                                ? "bg-slate-100 text-slate-950"
                                : "text-slate-700 hover:border-slate-200 hover:bg-slate-100 focus:border-slate-200 focus:bg-slate-100",
                          )}
                          onClick={() => setActiveSession(item.id)}
                        >
                          <span className={cn("mr-3 flex h-9 w-9 items-center justify-center rounded-[12px] border transition", darkTopbar ? "border-white/10 bg-white/8 text-sky-100" : "border-slate-200 bg-white text-slate-600")}>
                            <UserRound className="h-4.5 w-4.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn("sig-fit-title line-clamp-2 block text-[13px] font-semibold leading-5", darkTopbar ? "text-white" : "text-slate-900")} title={getSessionDisplayLabel(item)}>
                              {getSessionDisplayLabel(item)}
                            </span>
                            <span className={cn("mt-1 block text-[11px]", darkTopbar ? "text-slate-400" : "text-slate-500")}>
                              {item.id === session.id ? "Sessão em uso" : "Trocar para esta conta"}
                            </span>
                          </span>
                        </DropdownMenuItem>
                      ))}
                    </div>
                  </>
                ) : null}

                <DropdownMenuSeparator className={cn("mx-2 my-3", darkTopbar ? "bg-white/10" : "bg-slate-200")} />

                <DropdownMenuItem
                  className={cn(
                    "group cursor-pointer rounded-[16px] border border-transparent px-3 py-3 text-left text-[13px] transition-all duration-150",
                    darkTopbar
                      ? "text-rose-100 hover:border-rose-300/30 hover:bg-rose-300/12 focus:border-rose-300/30 focus:bg-rose-300/12"
                      : "text-rose-700 hover:border-rose-200 hover:bg-rose-50 focus:border-rose-200 focus:bg-rose-50",
                  )}
                  onClick={async () => {
                    await handleSignOut("/acesso");
                  }}
                >
                  <span className={cn(
                    "mr-3 flex h-9 w-9 items-center justify-center rounded-[12px] border transition",
                    darkTopbar
                      ? "border-rose-300/16 bg-rose-400/10 text-rose-200"
                      : "border-rose-200 bg-rose-50 text-rose-600",
                  )}>
                    <LogOut className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn(
                      "block text-[13px] font-semibold",
                      darkTopbar ? "text-rose-100" : "text-rose-700",
                    )}>
                      Sair
                    </span>
                    <span className={cn(
                      "mt-0.5 block text-[11px]",
                      darkTopbar ? "text-rose-200/70" : "text-rose-500",
                    )}>
                      Encerrar sessão
                    </span>
                  </span>
                </DropdownMenuItem>

           </DropdownMenuContent>
              </DropdownMenu>
            </div>
            </div>
          </div>
        </div>
      </div>
        </div>

      <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
        <CommandInput
          placeholder="Buscar protocolos, usuários, páginas ou ações..."
          value={commandQuery}
          onValueChange={setCommandQuery}
        />
        <CommandList>
          <CommandEmpty>Nenhum resultado encontrado.</CommandEmpty>
          {groupedSearchItems.map(([group, items], index) => (
            <div key={group}>
              <CommandGroup heading={group}>
                {items.map((item) => (
                  <CommandItem
                    key={item.id}
                    onSelect={() => {
                      item.onSelect();
                      setCommandOpen(false);
                    }}
                    className="rounded-[12px]"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-sm font-medium">{item.label}</span>
                      {item.description ? (
                        <span className="text-xs text-muted-foreground">{item.description}</span>
                      ) : null}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              {index < groupedSearchItems.length - 1 ? <CommandSeparator /> : null}
            </div>
          ))}
        </CommandList>
      </CommandDialog>

      <div
        className={cn(
          "sig-content-frame flex min-h-screen",
          focusMode && "h-auto min-h-0 overflow-visible",
        )}
        data-refresh-layout-stable={focusMode ? "false" : "true"}
      >
        {(!focusMode || focusSidebarOpen) ? (
          <AppSidebar
            pathname={location.pathname}
            search={location.search}
            groups={sidebarGroups}
            expanded={focusMode ? true : effectiveSidebarExpanded}
            mobileOpen={mobileSidebarOpen}
            onMobileClose={() => {
              setMobileSidebarOpen(false);
              if (focusMode) setFocusSidebarOpen(false);
            }}
            inverseMain={inverseMainTheme}
            darkSurface={darkSidebar}
            activeDepartment={isInternalRole(session.role) && storeIdentityConfirmed && signedInProfileId === session.id ? session.department : undefined}
          />
        ) : null}

        <main
          className={cn(
            "min-w-0 flex-1",
            focusMode ? "h-auto max-h-none overflow-visible px-0 py-0" : "px-2 py-2.5 sm:px-3 sm:py-3 lg:px-4.5 lg:py-4 2xl:px-6",
          )}
        >
          <div
            className={cn(
              "sig-main-shell",
              focusMode
                ? "h-auto min-h-0 max-h-none w-full overflow-visible rounded-none border-0 bg-white p-0 shadow-none"
                : "rounded-[20px] border p-2.5 shadow-sm sm:rounded-[22px] sm:p-3.5 md:p-4 lg:p-5",
              !focusMode && (
                inverseMainTheme
                  ? "border-white/10 bg-transparent shadow-[0_18px_36px_rgba(2,6,23,0.32)]"
                  : "border-slate-200/90 bg-[linear-gradient(180deg,#ffffff_0%,#fbfdff_100%)]"
              ),
            )}
          >
            {!focusMode && !hideSectionHeader ? <div className="mb-4 sig-strong-card rounded-[20px] p-3 shadow-sm lg:hidden">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="sig-label sig-fit-title">{eyebrow}</p>
                  <p className={cn("sig-fit-title text-xl font-medium leading-tight text-slate-900", inverseMainTheme && "text-white")}>{title}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="sig-dark-action-btn rounded-full border-[#E5E7EB] text-slate-50"
                  onClick={() => setMobileSidebarOpen(true)}
                >
                  <Menu className="mr-2 h-4 w-4 text-sky-200" />
                  Menu
                </Button>
              </div>
            </div> : null}

            {!focusMode && !hideSectionHeader ? <header data-sigapro-compact-header={compactHeader ? "true" : "false"} className={cn("mb-6 border-b border-slate-200 pb-5", compactHeader && "mb-3 pb-3")}>
              <div
                className="overflow-hidden rounded-[24px] border shadow-[0_14px_32px_rgba(15,42,68,0.10)]"
                style={{
                  borderColor: withAlpha(primaryColor, "0.26"),
                  background: `linear-gradient(135deg, ${darken(primaryColor, 2)} 0%, ${primaryColor} 44%, ${bannerMid} 100%)`,
                }}
              >
                <div className={cn("border-b border-white/10 bg-[linear-gradient(90deg,rgba(255,255,255,0.10)_0%,rgba(255,255,255,0.04)_42%,rgba(255,255,255,0.02)_100%)] px-5 py-3.5 md:px-7 lg:px-8", compactHeader && "px-4 py-2.5 md:px-5 lg:px-6")}>
                  <div className="flex flex-wrap items-center gap-3">
                    <div
                      className={cn("flex h-11 w-11 items-center justify-center rounded-full border border-white/18 shadow-[0_12px_28px_rgba(2,6,23,0.18)]", compactHeader && "h-9 w-9")}
                      style={{ background: `linear-gradient(180deg, ${withAlpha(accentColor, "0.24")} 0%, rgba(255,255,255,0.10) 100%)` }}
                    >
                      <SectionGlyph className="h-5 w-5 text-white" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                    <p className="text-[11px] font-normal uppercase tracking-[0.1em] text-[#D8E9F5]">{eyebrow}</p>
                    <h1 className="mt-1 sig-fit-title max-w-[56ch] text-lg font-medium leading-tight text-[#FFFFFF] md:text-[1.0625rem] lg:text-[1.125rem]">{title}</h1>
                  </div>
                </div>
                </div>

                <div className={cn("px-5 pb-6 pt-5 md:px-7 lg:px-8", compactHeader && "px-4 pb-3 pt-3 md:px-5 lg:px-6")}>
                  <div className={cn("flex flex-col gap-5 md:flex-row md:items-center md:gap-6 lg:gap-7", compactHeader && "flex-row items-center gap-3 md:gap-4")}>
                    <div className="shrink-0">
                      {isMasterUser ? (
                        <MasterPortalBrandMark />
                      ) : (
                        <InstitutionalLogo
                          branding={stableHeaderBranding}
                          fallbackLabel={institutionDisplayName}
                          variant="header"
                          contextScope="municipality"
                          className={cn(
                            "mx-auto md:mx-0",
                            compactHeader && "!h-[66px] !w-[110px] lg:!h-[66px] lg:!w-[110px]",
                          )}
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="sig-fit-title max-w-[64ch] text-[15px] font-semibold leading-[1.3] tracking-[-0.01em] text-white drop-shadow-[0_2px_10px_rgba(2,6,23,0.18)] md:text-base">
                        {institutionDisplayName}
                      </p>
                      <p className={cn("mt-2 max-w-[60ch] text-sm font-normal leading-5 text-[#DCEAF7] lg:text-sm", compactHeader && "mt-1 text-xs leading-4")}>
                        {institutionDisplaySubtitle}
                      </p>

                      {/* chip do usuario removido conforme solicitado */}
                    </div>
                  </div>
                </div>
              </div>

            </header> : null}

            {showBlockingOfficialDataError ? (
              <div role="alert" className="mx-4 mb-3 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2.5 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100 sm:mx-6 lg:mx-8">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold">Dados oficiais temporariamente indisponíveis</p>
                    <p className="mt-1 text-xs leading-5 text-amber-800 dark:text-amber-200">
                      Não foi possível carregar os dados oficiais. Tente reconectar antes de realizar operações.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 rounded-lg border-amber-400 bg-background text-foreground hover:bg-muted"
                    onClick={() => void refreshRemoteStore().catch(() => undefined)}
                  >
                    Tentar novamente
                  </Button>
                </div>
              </div>
            ) : null}

            {children}
          </div>
        </main>
      </div>

      <footer className="mt-0 pt-0" aria-label="Rodapé institucional">
        <div data-sig-footer-design="premium-v3"
          className="sig-page-footer overflow-hidden border-t shadow-[0_-8px_24px_rgba(15,42,68,0.08)]"
          style={{
            borderColor: withAlpha(primaryColor, "0.2"),
            backgroundColor: "var(--sig-footer)",
          }}
        >
          <div data-sig-footer-content="true" className="mx-auto w-full max-w-[1520px] px-5 py-6 lg:px-7 lg:py-6">
            <div data-sig-footer-grid="true" className="grid min-w-0 items-start gap-x-5 gap-y-5 whitespace-normal break-words">
              <div data-sig-footer-logo-cell="true" className="flex min-w-0 items-center justify-start">
                <InstitutionalLogo
                  branding={stableFooterBranding}
                  fallbackLabel={institutionDisplayName}
                  variant="footer"
                  contextScope={isMasterUser ? "master" : "municipality"}
                  className="!m-0 !h-[116px] !w-[116px] !min-h-[116px] !min-w-[116px] !max-h-[116px] !max-w-[116px] !shrink-0"
                />
              </div>

              <section data-sig-footer-column="secretaria" aria-label="Secretaria responsável"
                className="flex min-w-0 items-start gap-3">
                <span data-sig-footer-icon="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border border-white/20 bg-white/10">
                  <Building2 className="h-[17px] w-[17px] text-[#e4f5ff]" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p data-sig-footer-label="true">Secretaria</p>
                  <p data-sig-footer-primary="true" data-sig-footer-secretariat-title="true" title={institutionFooterTitle}>
                    {institutionFooterTitleLines.map((line, index) => <span key={index} data-sig-footer-title-line="true">{index > 0 ? " " : ""}{line}</span>)}
                  </p>
                  {tenantSettings?.diretoriaResponsavel?.trim() ? (
                    <p data-sig-footer-secondary="true">{tenantSettings.diretoriaResponsavel}</p>
                  ) : null}
                </div>
              </section>

              <section data-sig-footer-column="endereco" aria-label="Endereço institucional"
                className="flex min-w-0 items-start gap-3">
                <span data-sig-footer-icon="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border border-white/20 bg-white/10">
                  <MapPin className="h-[17px] w-[17px] text-[#e4f5ff]" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p data-sig-footer-label="true">Endereço</p>
                  <p data-sig-footer-primary="true" title={footerAddress || "Endereço não informado"}>
                    {footerAddressLines.street || "Endereço não informado"}
                  </p>
                  {footerAddressLines.locality ? (
                    <p data-sig-footer-secondary="true" className="min-w-0 break-words">
                      {footerAddressLines.locality}
                    </p>
                  ) : null}
                </div>
              </section>

              <section data-sig-footer-column="contato" aria-label="Contato institucional"
                className="flex min-w-0 items-start gap-3">
                <span data-sig-footer-icon="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] border border-white/20 bg-white/10">
                  <Phone className="h-[17px] w-[17px] text-[#e4f5ff]" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p data-sig-footer-label="true">Contato</p>
                  <p data-sig-footer-primary="true" className="tabular-nums">{footerPhoneDisplay}</p>
                  {footerEmailDisplay ? (
                    <div data-sig-footer-secondary="true" className="flex min-w-0 items-start gap-2">
                      <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#a7cadf]" aria-hidden="true" />
                      <a href={`mailto:${footerEmailDisplay}`} className="min-w-0 break-all hover:underline" title={footerEmailDisplay}>
                        {footerEmailDisplay}
                      </a>
                    </div>
                  ) : null}
                </div>
              </section>
            </div>
          </div>

          <div data-sig-footer-bottom="true" className="border-t border-white/10 px-5 py-3">
            <p className="mx-auto max-w-[1520px] text-center text-[11px] leading-5 text-[#bed7e8]">
              {institutionFooterSignature}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
