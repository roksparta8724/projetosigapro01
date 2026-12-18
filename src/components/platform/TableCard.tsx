import { type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function TableCard({
  title,
  description,
  icon: Icon,
  actions,
  children,
  className,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      data-ui="card"
      data-surface="adaptive-card"
      data-premium-surface="section"
      data-content-flow="card"
      className={cn(
        "sig-ui-card flex min-w-0 flex-col overflow-hidden [overflow-wrap:anywhere] rounded-[22px] border border-slate-200/80 bg-white p-4.5 shadow-[0_10px_22px_rgba(15,23,42,0.055)] md:p-5",
        className,
      )}
    >
      <div className="flex min-w-0 max-w-full flex-col gap-3 border-b border-slate-200/70 pb-3.5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-3">
            {Icon ? (
              <div className="sig-section-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px] border border-slate-200 bg-slate-50 text-[#2563eb] shadow-[0_8px_18px_rgba(15,23,42,0.05)] dark:border-white/12 dark:bg-white/[0.06] dark:text-sky-200">
                <Icon className="h-4 w-4" />
              </div>
            ) : null}
            <div className="min-w-0 max-w-full flex-1 sig-text-wrap [overflow-wrap:anywhere]">
              <h2 className="sig-section-title max-w-full break-words [overflow-wrap:anywhere]" title={title}>
                {title}
              </h2>
              {description ? (
                <p className="sig-subtitle mt-1 max-w-full break-words [overflow-wrap:anywhere]" title={description}>
                  {description}
                </p>
              ) : null}
            </div>
          </div>
        </div>
        {actions ? (
          <div className="sig-section-actions flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 lg:w-auto lg:max-w-[55%] lg:justify-end [&>*]:min-w-0 [&>*]:max-w-full [&>*]:w-full sm:[&>*]:w-auto">
            {actions}
          </div>
        ) : null}
      </div>
      <div className="sig-table-content min-w-0 max-w-full pt-3 [overflow-wrap:anywhere]">{children}</div>
    </section>
  );
}
