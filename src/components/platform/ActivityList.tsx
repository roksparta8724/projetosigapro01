import { ArrowUpRight, Clock3, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type ActivityItem = {
  id: string;
  title: string;
  description?: string;
  meta?: string;
  badge?: string;
  icon?: LucideIcon;
  action?: React.ReactNode;
};

export function ActivityList({
  items,
  className,
}: {
  items: ActivityItem[];
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-2", className)}>
      {items.map((item) => {
        const Icon = item.icon ?? Clock3;
        return (
          <div key={item.id} className="sig-ui-card min-w-0 rounded-xl border border-border bg-card p-3">
            <div className="flex min-w-0 flex-wrap items-start gap-3">
              <div className="sig-section-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-primary">
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1 basis-32 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="sig-fit-title text-sm font-semibold text-foreground" title={item.title}>
                    {item.title}
                  </p>
                  {item.badge ? (
                    <Badge variant="outline" className="max-w-full whitespace-normal rounded-md border-border text-muted-foreground [overflow-wrap:anywhere]">
                      {item.badge}
                    </Badge>
                  ) : null}
                </div>
                {item.description ? (
                  <p className="sig-fit-copy mt-1 text-sm leading-relaxed text-muted-foreground" title={item.description}>
                    {item.description}
                  </p>
                ) : null}
                {item.meta ? <p className="mt-1 text-xs leading-normal text-muted-foreground [overflow-wrap:anywhere]">{item.meta}</p> : null}
              </div>
              {item.action ? <div className="min-w-0 max-w-full basis-full sm:basis-auto sm:shrink-0 [&>*]:max-w-full">{item.action}</div> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ActivityCardLink({ children }: { children: React.ReactNode }) {
  return (
    <span className="sig-dark-ghost-btn inline-flex h-9 items-center gap-1 rounded-full border px-3 text-xs font-medium text-foreground">
      {children}
      <ArrowUpRight className="h-3.5 w-3.5" />
    </span>
  );
}
