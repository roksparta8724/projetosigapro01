import { getPublicAssetUrl } from "@/lib/assetUrl";

// The official asset is already preloaded by index.html. Its 1280×720
// canvas includes lateral black margins; the visible mark occupies a nearly
// square 640×640 window. Crop that existing artwork consistently, without
// using a remote logo, stored crop, fallback icon or image-loading state.
const MASTER_PORTAL_MARK_URL = getPublicAssetUrl("sigapro-logo.png");

/** Fixed platform identity used only in the Master institutional header. */
export function MasterPortalBrandMark() {
  return (
    <span
      data-master-portal-logo="true"
      className="relative block shrink-0 overflow-hidden"
      style={{ width: 56, height: 56, minWidth: 56, minHeight: 56 }}
    >
      <img
        src={MASTER_PORTAL_MARK_URL}
        alt="Logo institucional do SIGAPRO"
        width={1280}
        height={720}
        loading="eager"
        decoding="sync"
        draggable={false}
        className="pointer-events-none absolute block select-none"
        style={{
          // Window x=311, y=20, size=640px; the actual symbol stays
          // centered and completely visible, including its orange detail.
          width: "200%",
          height: "112.5%",
          maxWidth: "none",
          left: "-48.59375%",
          top: "-3.125%",
          objectFit: "fill",
          mixBlendMode: "screen",
          animation: "none",
          transition: "none",
        }}
      />
    </span>
  );
}
