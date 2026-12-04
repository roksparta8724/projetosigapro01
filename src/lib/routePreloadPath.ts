/** Normalize only the pathname used to choose a JavaScript chunk. Never change
 * the URL, tenant slug, permissions or data request. React Router matches route
 * paths case-insensitively and accepts trailing slashes. */
export function normalizeRoutePreloadPath(pathname: string): string {
  return pathname.replace(/\/+$/, "").toLowerCase() || "/";
}
