import { useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { InternalSectionNav } from "@/components/platform/PageLayout";

export function InternalTabs({
  items,
  value,
  onChange,
  className,
  urlParam = "secao",
  persistInUrl = true,
  summaryFirst = false,
  disabled = false,
  reselectValue,
  wrap = false,
}: {
  items: Array<{ value: string; label: string; helper?: string }>;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  urlParam?: string;
  persistInUrl?: boolean;
  summaryFirst?: boolean;
  disabled?: boolean;
  reselectValue?: string;
  wrap?: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();

  useLayoutEffect(() => {
    if (!persistInUrl || disabled) return;
    const params = new URLSearchParams(location.search);
    const requested = params.get(urlParam);

    if (requested && requested !== value && items.some((item) => item.value === requested)) {
      onChange(requested);
      return;
    }

    // Never force a Summary tab to a different operational tab.
    // The user-selected route/section is authoritative; a query parameter is
    // read only when it explicitly names an available tab.
  }, [disabled, items, location.search, onChange, persistInUrl, urlParam, value]);

  const handleChange = (next: string) => {
    if (disabled) return;
    if (persistInUrl) {
      const params = new URLSearchParams(location.search);
      params.set(urlParam, next);
      navigate(
        {
          pathname: location.pathname,
          search: params.toString() ? `?${params.toString()}` : "",
          hash: location.hash,
        },
        { replace: true, preventScrollReset: true },
      );
    }
    onChange(next);
  };

  if (wrap) return <nav aria-label="Seções" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex lg:flex-wrap">
    {items.map(item => <button key={item.value} type="button" disabled={disabled} aria-current={value === item.value ? "page" : undefined}
      onClick={() => handleChange(item.value)} className={`min-w-0 rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${value === item.value ? "border-[#126287] bg-[#124b68] !text-white shadow-sm" : "border-slate-200 bg-white text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"}`}>
      {item.label}
    </button>)}
  </nav>;
  return <InternalSectionNav items={items} value={value} onChange={handleChange} className={className} summaryFirst={summaryFirst} disabled={disabled} reselectValue={reselectValue} />;
}
