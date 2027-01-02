/**
 * Fonte visual única da foto de um usuário, independente de preferências legadas
 * ou do componente onde ela é desenhada (perfil, topo, funcionários).
 *
 * O backend persiste imagens novas como `r2:objectKey`; o navegador deve abrir
 * a rota estável do SIGAPRO, não uma URL assinada temporária.
 */
type AvatarRecord = {
  avatarUrl?: string | null;
  avatarStorageRef?: string | null;
  /** Preferência histórica mantida no banco; não deve bloquear a foto salva. */
  useAvatarInHeader?: boolean | null;
};

const PROFILE_AVATAR_OBJECT_KEY =
  // Master não possui vínculo municipal. A whitelist permite apenas a pasta
  // exata de fotos da plataforma ou de uma prefeitura, nunca objetos genéricos.
  /^(?:municipalities\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|platform)\/profiles\/avatars\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/i;

function stableR2AvatarUrl(ref: string): string {
  if (!ref.startsWith("r2:")) return "";
  const objectKey = ref.slice(3).trim();
  return PROFILE_AVATAR_OBJECT_KEY.test(objectKey)
    ? `/api/profile-avatar-open?objectKey=${encodeURIComponent(objectKey)}`
    : "";
}

export function resolveProfileAvatarDisplayUrl(profile: AvatarRecord | null | undefined): string {
  if (!profile) return "";

  // Priorizar a chave do R2 evita expiração de URL assinada e recupera
  // perfis antigos que só tinham o storageRef gravado no banco.
  const storageRef = String(profile.avatarStorageRef || "").trim();
  const stableRefUrl = stableR2AvatarUrl(storageRef);
  if (stableRefUrl) return stableRefUrl;

  const savedUrl = String(profile.avatarUrl || "").trim();
  if (!savedUrl) return "";
  const fromSavedR2 = stableR2AvatarUrl(savedUrl);
  if (fromSavedR2) return fromSavedR2;

  // URLs legadas e rota interna continuam compatíveis. Referências R2
  // malformadas não devem ser apresentadas como endereço de imagem.
  if (savedUrl.startsWith("r2:")) return "";
  return /^(?:https?:\/\/|\/|blob:|data:image\/)/i.test(savedUrl) ? savedUrl : "";
}

/** Legacy public avatar storage can reject direct image loads; use the same
 * tightly allowlisted SIGAPRO proxy that the avatar display already supports.
 * Protected R2 references are still resolved through the authenticated hook. */
export function resolveProfileAvatarEditorUrl(source: string): string {
  if (!/^https:\/\//i.test(source)) return source;
  try {
    const url = new URL(source);
    if (url.protocol === "https:" && /(^|\.)supabase\.co$/i.test(url.hostname) &&
        url.pathname.startsWith("/storage/v1/object/public/avatars/")) {
      return "/api/profile-avatar-open?source=" + encodeURIComponent(url.toString());
    }
  } catch { /* Return the existing source. */ }
  return source;
}
