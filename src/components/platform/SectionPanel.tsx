import { type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface SectionPanelProps {
  title: string;
  description?: string;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  headerClassName?: string;
}

export function SectionPanel({
  title,
  description,
  icon: Icon,
  actions,
  children,
  className,
  contentClassName,
  headerClassName,
}: SectionPanelProps) {
  return (
    <section
      className={cn(
        "min-w-0 rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-5",
        className,
      )}
    >
      <div
        className={cn(
          "flex min-w-0 flex-col gap-3",
          headerClassName,
        )}
      >
        <div className="min-w-0">
          <div className="flex items-start gap-3">
            {Icon ? (
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-primary">
                <Icon className="h-4.5 w-4.5" />
              </div>
            ) : null}

            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold leading-snug tracking-tight text-foreground [overflow-wrap:anywhere]">
                {title}
              </h2>

              {description ? (
                <p className="mt-1 max-w-[82ch] text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
                  {description}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {actions ? (
          <div className="w-full min-w-0 border-t border-border pt-3">
            {actions}
          </div>
        ) : null}
      </div>

      <div className={cn("mt-3 min-w-0 max-w-full", contentClassName)}>{children}</div>
    </section>
  );
}