import { useLayoutEffect, useRef } from "react";
import { matchPath, useLocation, useNavigationType } from "react-router-dom";

/** The dashboard's URL-based tabs share one persistent page. All other
 * path changes retain the portal's normal new-page scroll behavior. */
function portalPageIdentity(pathname: string) {
  return matchPath("/dashboard/*", pathname) ? "/dashboard" : pathname;
}

export function usePortalPageScroll() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const page = portalPageIdentity(pathname);
  const previousPage = useRef(page);

  useLayoutEffect(() => {
    const previous = previousPage.current;
    previousPage.current = page;
    // Never reset the scroll for dashboard tabs, same-page filters, the
    // initial mount/reload, or native back/forward navigation.
    if (previous !== page && navigationType !== "POP") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [page, navigationType]);
}
