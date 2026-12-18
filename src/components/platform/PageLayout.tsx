import {institutionalMenuLabel} from "@/lib/institutionalTypography";
import { type ComponentType } from "react";
import { AppIcon } from "@/components/platform/AppIcon";
import { cn } from "@/lib/utils";

export function PageContainer({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-content-flow="page"
      className={cn(
        "sig-page-shell mx-auto grid min-w-0 w-full max-w-full grid-cols-1 items-start gap-4 px-0.5 pb-6 sm:gap-5 sm:px-1.5 md:gap-6 md:px-2 lg:px-2.5 xl:px-3 2xl:px-4",
      className,
    )}
  >
      {children}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  icon: Icon,
  actions,
  breadcrumb,
  className,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  icon?: ComponentType<{ className?: string }>;
  actions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      data-ui="card"
      data-surface="adaptive-card"
      data-premium-surface="header"
      data-premium-role-blue="header"
      data-sigapro-operational-header="premium-v3"
      className={cn(
        "sig-page-header relative overflow-hidden rounded-[24px] border border-slate-200/80 bg-white p-4 shadow-[0_12px_24px_rgba(15,23,42,0.06)] md:p-5",
        className,
      )}
    >
      <div data-sigapro-header-layout="true" className="relative flex min-w-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div data-sigapro-header-copy="true" className="min-w-0 flex-1">
          {breadcrumb ? <div className="mb-2.5">{breadcrumb}</div> : null}
          <div className="flex items-start gap-3">
            {Icon ? (
              <div className="sig-header-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] border border-slate-200 bg-slate-50 text-[#2563eb] shadow-[0_8px_18px_rgba(15,23,42,0.05)] backdrop-blur-sm dark:border-white/12 dark:bg-white/[0.06] dark:text-sky-200">
                <AppIcon icon={Icon} className="h-5 w-5" />
              </div>
            ) : null}
            <div data-sigapro-header-text="true" className="min-w-0 flex-1 sig-text-wrap">
              {eyebrow ? <p className="sig-section-label">{eyebrow}</p> : null}
              <h1 className="sig-page-title mt-1 max-w-full text-balance" title={title}>
                {title}
              </h1>
              {description ? (
                <p className="sig-subtitle mt-1.5 line-clamp-3 max-w-[82ch]" title={description}>
                  {description}
                </p>
              ) : null}
            </div>
          </div>
        </div>
        {actions ? (
          <div data-sigapro-header-actions="true" className="sig-header-actions flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto lg:max-w-[55%] lg:justify-end">
            {actions}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function StatsCards({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "sig-stats-row grid min-w-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,228px),1fr))] items-stretch gap-3.5 md:gap-4 auto-rows-fr [&>*]:h-full",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  icon: Icon,
  actions,
  children,
  className,
  contentClassName,
  headerClassName,
}: {
  title: string;
  description?: string;
  icon?: ComponentType<{ className?: string }>;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  headerClassName?: string;
}) {
  return (
    <section
      data-ui="card"
      data-surface="adaptive-card"
      data-premium-surface="section"
      data-content-flow="card"
      className={cn(
        "sig-section-card flex min-w-0 flex-col overflow-hidden [overflow-wrap:anywhere] rounded-[22px] border border-slate-200/80 bg-white p-4 shadow-[0_10px_22px_rgba(15,23,42,0.055)] transition-colors duration-150 md:p-5",
        className,
      )}
    >
      <div className={cn("flex flex-col gap-3 border-b border-slate-200/90 pb-3.5 lg:flex-row lg:items-start lg:justify-between", headerClassName)}>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-3">
            {Icon ? (
              <div className="sig-section-icon mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] border border-slate-200 bg-slate-50 text-[#2563eb] shadow-[0_8px_18px_rgba(15,23,42,0.05)] dark:border-white/12 dark:bg-white/[0.06] dark:text-sky-200">
                <AppIcon icon={Icon} className="h-4.5 w-4.5" />
              </div>
            ) : null}
            <div className="min-w-0 max-w-full flex-1 sig-text-wrap [overflow-wrap:anywhere]">
              <h2 className="sig-section-title max-w-full break-words [overflow-wrap:anywhere]" title={title}>{title}</h2>
              {description ? <p className="sig-subtitle mt-1 max-w-full break-words [overflow-wrap:anywhere]" title={description}>{description}</p> : null}
            </div>
          </div>
        </div>
        {actions ? (
          <div className="sig-section-actions flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto lg:max-w-[55%] lg:justify-end [&>*]:min-w-0 [&>*]:w-full sm:[&>*]:w-auto">
            {actions}
          </div>
        ) : null}
      </div>
      <div className={cn("min-w-0 max-w-full pt-3 [overflow-wrap:anywhere]", contentClassName)}>{children}</div>
    </section>
  );
}

export function MainGrid({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-content-flow="grid"
      className={cn(
        "sig-main-grid grid min-w-0 max-w-full grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2.45fr)_minmax(280px,0.84fr)] xl:items-start min-[1680px]:grid-cols-[minmax(0,2.7fr)_minmax(340px,0.88fr)] [&>*:only-child]:col-span-full [&>*:only-child]:min-w-0 [&>*:only-child]:w-full",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function MainContent({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("sig-main-content min-w-0 flex flex-col gap-4.5", className)}>{children}</div>;
}

export function SideContent({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <aside className={cn("sig-side-content min-w-0 flex flex-col gap-4.5 lg:self-start", className)}>{children}</aside>;
}

export function InternalSectionNav({
  items,
  value,
  onChange,
  className,
  summaryFirst = false,
  staticSelection = false,
  disabled = false,
  reselectValue,
}: {
  items: Array<{ value: string; label: string; helper?: string }>;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  summaryFirst?: boolean;
  staticSelection?: boolean;
  disabled?: boolean;
  reselectValue?: string;
}) {
  const summary = (item: { label: string }) => /^(resumo|vis[aã]o geral)$/i.test(item.label.trim());
  const summaryItems = items.filter(summary);
  const operationalItems = items.filter((item) => !summary(item));
  // Only the Dashboard opts in to summary-first. Everywhere else the
  // operational pages are the primary workflow and summary sits at the end.
  const orderedItems = summaryFirst
    ? [...summaryItems, ...operationalItems]
    : [...operationalItems, ...summaryItems];

  return (
    <section
      data-premium-surface="navigation"
      data-shared-nav-contract="v1"
      data-compact-navigation={orderedItems.length > 5 ? "select" : "tabs"}
      data-summary-first={summaryFirst ? "true" : "false"}
      data-summary-position={summaryFirst ? "first" : "last"}
      className={cn(
        "sig-section-nav rounded-[18px] border border-slate-300/90 bg-[linear-gradient(180deg,#ffffff_0%,#fbfcfe_100%)] p-1.5 shadow-[0_8px_20px_rgba(15,23,42,0.05)] sm:p-2",
        className,
      )}
  >
      {orderedItems.length > 5 && (
        <label className="sig-v129-mobile-navigation hidden">
          <span>Seção atual</span>
          <select aria-label="Selecionar seção" value={orderedItems.some(item => item.value === value) ? value : ""} disabled={disabled} onChange={event => { if (orderedItems.some(item => item.value === event.target.value)) onChange(event.target.value); }}>
            {!orderedItems.some(item => item.value === value) && <option value="" disabled>Selecione uma seção</option>}
            {orderedItems.map(item => <option key={item.value} value={item.value}>{institutionalMenuLabel(item.label)}</option>)}
          </select>
          {orderedItems.find(item => item.value === value)?.helper && <small>{orderedItems.find(item => item.value === value)?.helper}</small>}
        </label>
      )}
      <div className="sig-v129-navigation-track flex min-w-0 snap-x snap-mandatory flex-nowrap gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
        {orderedItems.map((item) => {
          const active = item.value === value;
          return (
            <button
              key={item.value}
              type="button"
              disabled={disabled}
              onClick={() => { if (!active || item.value === reselectValue) onChange(item.value); }}
              data-nav-active={active ? "true" : "false"}
              data-premium-nav-active={active ? "true" : "false"}
              aria-current={active ? "page" : undefined}
              className={cn(
                "sig-nav-item flex min-h-[52px] min-w-[145px] flex-1 snap-start flex-col items-start justify-center rounded-[12px] border px-3 py-2.5 text-left sm:min-w-[154px] xl:min-w-[160px]",
                staticSelection ? "transition-none" : "transition-colors duration-150",
                "disabled:cursor-not-allowed disabled:opacity-60",
                active
                  ? "sig-nav-item-active !border-sky-300/30 !bg-[linear-gradient(135deg,#0f4a7a_0%,#2f6ea8_100%)] !text-white shadow-[0_12px_24px_rgba(15,23,42,0.24)]"
                  : "border-slate-200/80 bg-slate-50/92 text-slate-700 hover:border-slate-300 hover:bg-white",
              )}
            >
              <span
                className={cn(
                  "sig-nav-item-label sig-fit-title text-sm font-medium",
                  active ? "!text-white" : "text-slate-900",
                )}
                title={institutionalMenuLabel(item.label)}
              >
                {institutionalMenuLabel(item.label)}
              </span>
              {item.helper ? (
                <span
                  className={cn(
                    "sig-nav-item-helper mt-1 sig-fit-copy text-[11px]",
                    active ? "!text-sky-100" : "text-slate-500",
                  )}
                  title={item.helper}
                >
                  {item.helper}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
