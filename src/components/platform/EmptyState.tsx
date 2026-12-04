import { type LucideIcon, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  className,
}: {
  title: string;
  description: string;
  icon?: LucideIcon;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "sig-ui-card min-w-0 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-5 text-center [overflow-wrap:anywhere]",
        className,
      )}
    >
      <div className="sig-section-icon mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-primary">
        <Icon className="h-5 w-5" />
      </div>
      <p className="mt-2.5 text-sm font-semibold text-foreground">{title}</p>
      <p className="mx-auto mt-1 max-w-[58ch] text-sm leading-relaxed text-muted-foreground">{description}</p>
      {action ? <div className="mt-3 flex min-w-0 flex-wrap justify-center gap-2 [&>*]:max-w-full">{action}</div> : null}
    </div>
  );
}

export function EmptyStateAction(props: React.ComponentProps<typeof Button>) {
  return <Button {...props} className={cn("min-h-9 h-auto max-w-full whitespace-normal rounded-lg [overflow-wrap:anywhere]", props.className)} />;
}
