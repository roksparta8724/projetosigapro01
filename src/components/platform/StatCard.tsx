import { type ComponentType } from "react";
import { AppIcon } from "@/components/platform/AppIcon";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  description,
  icon: Icon,
  tone = "default",
  valueClassName,
  valueTitle,
}: {
  label: string;
  value: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  tone?: "default" | "emerald" | "blue" | "amber" | "rose";
  valueClassName?: string;
  valueTitle?: string;
}) {
  return (
    <section
      data-ui="card"
      data-surface="adaptive-card"
      data-premium-surface="metric"
      data-premium-role-blue="metric"
      data-mobile-premium-card="stat"
      data-tone={tone}
      className={cn(
        "sig-stat-card group flex h-full min-h-[108px] min-w-0 flex-col overflow-hidden rounded-[16px] border border-slate-200/80 bg-white p-4 shadow-sm transition-colors duration-150 sm:min-h-[120px] sm:rounded-[18px] sm:p-4",
      )}
    >
      <div className="flex h-full min-w-0 max-w-full items-start justify-between gap-2.5 sm:gap-4">
        <div className="flex min-w-0 flex-1 flex-col sig-text-wrap">
          <p className="sig-fit-title max-w-full break-words [overflow-wrap:anywhere] text-pretty text-xs leading-snug text-slate-500" title={label}>{label}</p>
          <p
            className={cn(
              "sig-stat-value mt-2 min-w-0 max-w-full break-words sig-fit-title text-[1.18rem] font-semibold leading-[1.18] tracking-[-0.015em] text-slate-950 sm:text-[1.28rem]",
              valueClassName,
            )}
            title={valueTitle ?? value}
          >
            {value}
          </p>
          <p className="sig-fit-copy mt-auto max-w-full break-words [overflow-wrap:anywhere] text-pretty pt-1.5 text-xs font-normal leading-relaxed text-slate-500" title={description}>{description}</p>
        </div>
        <div
          className={cn(
            "sig-stat-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
            tone === "emerald" && "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-200",
            tone === "blue" && "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-200",
            tone === "amber" && "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200",
            tone === "rose" && "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-400/20 dark:bg-rose-400/10 dark:text-rose-200",
            tone === "default" && "border-slate-200 bg-slate-100 text-slate-700 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-100",
          )}
        >
          <AppIcon icon={Icon} className="h-4.5 w-4.5" />
        </div>
      </div>
    </section>
  );
}
