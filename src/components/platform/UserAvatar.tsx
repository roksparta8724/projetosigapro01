import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { DEFAULT_AVATAR_EDITOR_DIAMETER, resolveCircularAvatarGeometry } from "@/lib/avatarCropGeometry";
import { useAuthorizedAvatarUrl } from "@/hooks/useAuthorizedAvatarUrl";
import { privateAvatarObjectKey } from "@/lib/privateAvatarRead";
import { clearAvatarSessionThumbnailForOwner, rememberAvatarSessionThumbnail } from "@/lib/avatarSessionThumbnail";

type UserAvatarSize = "sm" | "md" | "lg" | "xl";

interface UserAvatarProps {
  name?: string | null;
  imageUrl?: string | null;
  /** Current authenticated account for safe reuse across routed pages. */
  authenticatedOwnerId?: string | null;
  /** Keep last verified bitmap during same-account remote refresh (header only). */
  preservePhotoDuringRefresh?: boolean;
  /** Only the verified current account may explicitly confirm photo removal. */
  photoRemovalConfirmed?: boolean;
  size?: UserAvatarSize;
  className?: string;
  imageClassName?: string;
  imageStyle?: CSSProperties;
  crop?: { scale: number; offsetX: number; offsetY: number; editorSize?: number };
  fallbackClassName?: string;
  title?: string;
}

const sizeClasses: Record<UserAvatarSize, string> = {
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-14 w-14 text-base",
  xl: "h-20 w-20 text-xl",
};

// Guarda somente dimensoes da imagem, nunca dados do perfil.
function avatarDimensionsKey(url: string): string {
  let hash = 2166136261;
  for (let i = 0; i < url.length; i += 1) {
    hash = Math.imul(hash ^ url.charCodeAt(i), 16777619);
  }
  return "sigapro.avatar.dimensions.v1:" + (hash >>> 0).toString(16);
}

function readCachedAvatarDimensions(url: string | null | undefined): { width: number; height: number } {
  const fallback = { width: 0, height: 0 };
  if (!url || typeof window === "undefined") return fallback;
  try {
    const stored = window.sessionStorage.getItem(avatarDimensionsKey(url));
    if (!stored) return fallback;
    const dimensions = stored.split("x").map(Number);
    const width = dimensions[0];
    const height = dimensions[1];
    if (!Number.isInteger(width) || !Number.isInteger(height) ||
        width < 1 || height < 1 ||
        width > 20000 || height > 20000) return fallback;
    return { width, height };
  } catch { return fallback; }
}

function cacheAvatarDimensions(url: string, width: number, height: number): void {
  if (!url || typeof window === "undefined" ||
      width < 1 || height < 1) return;
  try {
    window.sessionStorage.setItem(
      avatarDimensionsKey(url),
      width + "x" + height
    );
  } catch { /* Cache visual opcional. */ }
}

function alternateLegacyAvatarUrl(value: string) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  try {
    const current = new URL(
      raw,
      typeof window !== "undefined" ? window.location.origin : "https://sigapro.local",
    );

    if (current.pathname === "/api/profile-avatar-open") {
      const source = current.searchParams.get("source") || "";
      if (/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/avatars\//i.test(source)) {
        return source;
      }
      return "";
    }

    if (
      current.protocol === "https:" &&
      /(^|\.)supabase\.co$/i.test(current.hostname) &&
      current.pathname.startsWith("/storage/v1/object/public/avatars/")
    ) {
      return `/api/profile-avatar-open?source=${encodeURIComponent(current.toString())}`;
    }
  } catch {
    return "";
  }

  return "";
}

function userInitials(name?: string | null) {
  const clean = String(name || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!clean) return "?";

  const parts = clean.split(" ").filter(Boolean);
  if (parts.length === 1) {
    const compact = parts[0].replace(/[^\p{L}\p{N}]/gu, "");
    return compact.slice(0, 2).toLocaleUpperCase("pt-BR") || "?";
  }

  const first = parts[0].replace(/[^\p{L}\p{N}]/gu, "").charAt(0);
  const last = parts[parts.length - 1].replace(/[^\p{L}\p{N}]/gu, "").charAt(0);
  return `${first}${last}`.toLocaleUpperCase("pt-BR") || "?";
}

export function UserAvatar(props: UserAvatarProps) {
  const privateImageUrl = useAuthorizedAvatarUrl(props.imageUrl, props.authenticatedOwnerId, "thumbnail");
  const privateSource = privateAvatarObjectKey(props.imageUrl);
  const authenticatedOwner = String(props.authenticatedOwnerId || "").trim();
  const rememberVerifiedImage = (image: HTMLImageElement) => {
    // A miniatura persistida entre recargas pertence apenas à foto da conta
    // no cabeçalho; nunca substituir a miniatura por fotos de outros servidores.
    if (!props.preservePhotoDuringRefresh || !privateSource || !authenticatedOwner || !image.currentSrc.startsWith("blob:")) return;
    rememberAvatarSessionThumbnail(authenticatedOwner, String(props.imageUrl || ""), image, props.crop, props.size || "md");
  };
  // Uma URL temporariamente ausente durante o refresh do MESMO usuário não
  // deve recriar o avatar: isso descartava a imagem visível e exibia as
  // iniciais por um frame. A troca de conta continua isolada por identidade.
  // Em listagens sem owner autenticado, manter chave por origem para não
  // reaproveitar fotos entre registros diferentes.
  const owner = String(props.authenticatedOwnerId || "").trim();
  const presentationKey = owner && owner !== "unknown" && props.preservePhotoDuringRefresh
    ? `account:${owner}`
    : `source:${owner}:${props.imageUrl || ""}`;
  return <UserAvatarPresentation
    key={presentationKey}
    {...props}
    imageUrl={privateImageUrl}
    onVerifiedImageLoad={rememberVerifiedImage}
    isPrivateAvatar={Boolean(privateSource)}
  />;
}

function UserAvatarPresentation({
  name,
  imageUrl,
  authenticatedOwnerId,
  preservePhotoDuringRefresh = false,
  photoRemovalConfirmed = false,
  size = "md",
  className,
  imageClassName,
  imageStyle,
  crop,
  fallbackClassName,
  title,
  onVerifiedImageLoad,
  isPrivateAvatar = false,
}: UserAvatarProps & { onVerifiedImageLoad?: (image: HTMLImageElement) => void; isPrivateAvatar?: boolean }) {
  const [failedImageUrl, setFailedImageUrl] = useState("");
  const [stableImageUrl, setStableImageUrl] = useState(imageUrl ?? "");
  const [naturalSize, setNaturalSize] = useState(() => readCachedAvatarDimensions(imageUrl));
  const [recoveryImageUrl, setRecoveryImageUrl] = useState("");
  const attemptedRecoveryRef = useRef(new Set<string>());

  useEffect(() => {
    attemptedRecoveryRef.current.clear();
    setRecoveryImageUrl("");
  }, [imageUrl]);

  useEffect(() => {
    if (!imageUrl) {
      // The server can momentarily return a partial profile during background
      // refresh. 1200ms was too short: after that threshold the header changed
      // from the user's photo to initials, then back to the photo. Preserve the
      // LAST VERIFIED bitmap for the SAME authenticated owner until the store
      // confirms a genuine removal. Account changes still remount via the key.
      const stableAccount = Boolean(authenticatedOwnerId && authenticatedOwnerId !== "unknown");
      if (preservePhotoDuringRefresh && stableAccount && !photoRemovalConfirmed) {
        return;
      }

      if (photoRemovalConfirmed && authenticatedOwnerId) {
        clearAvatarSessionThumbnailForOwner(authenticatedOwnerId);
      }
      setStableImageUrl("");
      setFailedImageUrl("");
      setRecoveryImageUrl("");
      return;
    }

    // A refresh may temporarily return no profile while the remote store is
    // revalidating. Keep the last valid avatar instead of flashing the fallback.
    if (!imageUrl || imageUrl === stableImageUrl) return;

    let cancelled = false;
    const preload = new Image();
    preload.decoding = "async";

    const promoteImage = async () => {
      try {
        await preload.decode();
      } catch {
        // onload already confirms that the resource is usable; decode is only
        // used to avoid swapping before the browser has prepared the bitmap.
      }
      if (cancelled) return;
      setNaturalSize({
        width: preload.naturalWidth || 1,
        height: preload.naturalHeight || 1,
      });
      cacheAvatarDimensions(imageUrl || "", preload.naturalWidth, preload.naturalHeight);
      setStableImageUrl(imageUrl);
      setFailedImageUrl("");
    };

    preload.onload = () => {
      void promoteImage();
    };
    preload.onerror = () => {
      if (cancelled) return;
      if (!stableImageUrl) setFailedImageUrl(imageUrl);
    };
    preload.src = imageUrl;

    return () => {
      cancelled = true;
    };
  }, [imageUrl, stableImageUrl, authenticatedOwnerId, preservePhotoDuringRefresh, photoRemovalConfirmed]);

  const resolvedImageUrl = recoveryImageUrl || stableImageUrl || imageUrl || "";
  const showImage = Boolean(resolvedImageUrl) && failedImageUrl !== resolvedImageUrl;
  const initials = userInitials(name);
  const sizePixels: Record<UserAvatarSize, number> = { sm: 32, md: 40, lg: 56, xl: 80 };
  const diameter = sizePixels[size];
  // The tiny same-tab preview is already cropped into the final avatar frame.
  // Never apply the original R2 editor transform a second time: it would
  // briefly zoom the face before the protected full resolution image arrives.
  const isPreparedPrivatePreview = isPrivateAvatar &&
    /^data:image\/(?:webp|jpeg);base64,/i.test(resolvedImageUrl);
  const cropGeometry = crop && !isPreparedPrivatePreview
    ? resolveCircularAvatarGeometry({
        naturalWidth: naturalSize.width,
        naturalHeight: naturalSize.height,
        diameter,
        scale: crop.scale,
        offsetX: crop.offsetX,
        offsetY: crop.offsetY,
        editorSize: crop.editorSize ?? DEFAULT_AVATAR_EDITOR_DIAMETER,
      })
    : null;
  const resolvedImageStyle: CSSProperties | undefined = cropGeometry
    ? {
        left: "50%",
        top: "50%",
        width: `${cropGeometry.width}px`,
        height: `${cropGeometry.height}px`,
        maxWidth: "none",
        objectFit: "fill",
        transform: `translate(-50%, -50%) translate(${cropGeometry.offsetX}px, ${cropGeometry.offsetY}px)`,
        transformOrigin: "center center",
      }
    : imageStyle;

  return (
    <Avatar
      className={cn(
        sizeClasses[size],
        "sig-user-avatar-root relative aspect-square shrink-0 overflow-hidden rounded-full border border-slate-200/80 bg-[linear-gradient(180deg,#ffffff_0%,#eef4f9_100%)] shadow-[0_8px_20px_rgba(15,42,68,0.10)]",
        className,
      )}
      title={title || name || "Usuario"}
    >
      <span
        aria-hidden="true"
        data-avatar-fallback="true"
        data-contrast-surface="light"
        className={cn(
          "sig-user-avatar-fallback absolute inset-0 flex h-full w-full items-center justify-center rounded-full bg-[linear-gradient(180deg,#f8fbff_0%,#e8eef5_100%)] font-extrabold uppercase tracking-[-0.03em] text-[#17324a] select-none",
          fallbackClassName,
        )}
      >
        <strong className="sig-user-avatar-initials" data-avatar-initials="true">{initials}</strong>
      </span>
      {showImage ? (
        <span className="absolute inset-0 block overflow-hidden rounded-full" data-avatar-crop-surface={cropGeometry ? "matched" : "loading"}>
          <img
            src={resolvedImageUrl || undefined}
            alt={name || "Usuario"}
            decoding="async"
            className={cn(
              "sig-user-avatar-image absolute block max-w-none bg-white",
              cropGeometry ? "" : "inset-0 h-full w-full object-cover object-center",
              imageClassName,
            )}
            style={resolvedImageStyle}
            onLoad={(event) => {
              const nextWidth = event.currentTarget.naturalWidth || 1;
              const nextHeight = event.currentTarget.naturalHeight || 1;
              if (nextWidth !== naturalSize.width || nextHeight !== naturalSize.height) {
                setNaturalSize({ width: nextWidth, height: nextHeight });
              }
              cacheAvatarDimensions(resolvedImageUrl, nextWidth, nextHeight);
              onVerifiedImageLoad?.(event.currentTarget);
            }}
            onError={() => {
              const alternate = alternateLegacyAvatarUrl(resolvedImageUrl);
              if (
                alternate &&
                alternate !== resolvedImageUrl &&
                !attemptedRecoveryRef.current.has(alternate)
              ) {
                attemptedRecoveryRef.current.add(resolvedImageUrl);
                attemptedRecoveryRef.current.add(alternate);
                setFailedImageUrl("");
                setRecoveryImageUrl(alternate);
                return;
              }

              setFailedImageUrl(resolvedImageUrl);
            }}
          />
        </span>
      ) : null}
    </Avatar>
  );
}
