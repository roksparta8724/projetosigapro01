import { type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { SectionCard } from "@/components/platform/SectionCard";
import { Button } from "@/components/ui/button";

export type QuickActionItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  onClick?: () => void;
  href?: string;
};

export function QuickActionsCard({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions: QuickActionItem[];
}) {
  return (
    <SectionCard title={title} description={description}>
      <div className="min-w-0 space-y-2">
        {actions.map((action) => {
          const Icon = action.icon;
          return action.href ? (
            <Button key={action.id} asChild variant="outline" className="sig-dark-action-btn min-h-11 h-auto w-full min-w-0 max-w-full justify-start whitespace-normal rounded-lg px-3 py-2 text-left [overflow-wrap:anywhere] [&_svg]:text-current [&_svg]:stroke-current">
              {action.href.startsWith("/") && !action.href.startsWith("//") ? (
                <Link to={action.href}>
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{action.label}</span>
                </Link>
              ) : (
                <a href={action.href}>
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{action.label}</span>
                </a>
              )}
            </Button>
          ) : (
            <Button key={action.id} type="button" variant="outline" className="sig-dark-action-btn min-h-11 h-auto w-full min-w-0 max-w-full justify-start whitespace-normal rounded-lg px-3 py-2 text-left [overflow-wrap:anywhere] [&_svg]:text-current [&_svg]:stroke-current" onClick={action.onClick}>
              <Icon className="h-4 w-4 shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{action.label}</span>
            </Button>
          );
        })}
      </div>
    </SectionCard>
  );
}
