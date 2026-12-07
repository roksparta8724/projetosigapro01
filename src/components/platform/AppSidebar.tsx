import {institutionalMenuLabel} from "@/lib/institutionalTypography";
import {compactSidebarLabel,normalizeSidebarGroups} from "@/lib/sidebarNavigation";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDownIcon, ChevronRightIcon, CloseIcon } from "@/components/platform/PremiumIcons";
import { cn } from "@/lib/utils";
import { sidebarRouteActive, sidebarParentActive } from "@/lib/municipalAdminNavigation";
import "./sidebar-navigation-hierarchy.css";

export type AppSidebarItem = {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  children?: Array<{ to: string; label: string; icon?: React.ComponentType<{ className?: string }>; permission?: string }>;
};

export type AppSidebarGroup = {
  title: string;
  items: AppSidebarItem[];
};

type SidebarInnerProps = {
  pathname: string;
  search?: string;
  groups: AppSidebarGroup[];
  activeDepartment?: string;
  expanded?: boolean;
  darkSurface?: boolean;
  onNavigate?: () => void;
  showClose?: boolean;
  onClose?: () => void;
  expandedItems?: Record<string, boolean>;
  onToggleItem?: (itemKey: string) => void;
  scrollContainerRef?: React.RefObject<HTMLDivElement>;
  activeItemRef?: (node: HTMLAnchorElement | HTMLButtonElement | null) => void;
};

function getInitialExpandedItems(groups: AppSidebarGroup[], pathname: string, search: string) {
  const next: Record<string, boolean> = {};
  groups.forEach(group=>group.items.forEach(item=>{
    if(item.children?.length&&sidebarParentActive(pathname,search,item))next[item.to]=true;
  }));
  return next;
}

function SidebarInner({
  pathname,
  search = "",
  groups,
  activeDepartment,
  expanded = true,
  darkSurface = true,
  onNavigate,
  showClose = false,
  onClose,
  expandedItems = {},
  onToggleItem,
  scrollContainerRef,
  activeItemRef,
}: SidebarInnerProps) {
  return (
    <div
      className="sig-sidebar-panel flex h-full min-h-0 flex-col bg-[var(--sig-sidebar)]"
      data-sidebar-expanded={expanded ? "true" : "false"}
    >
      {showClose ? (
        <div className="sig-sidebar-mobile-header flex items-center justify-between border-b border-white/10 px-4 py-3.5">
          <div>
            <p className={cn("text-[10px] font-semibold uppercase tracking-[0.2em]", darkSurface ? "!text-[#d7ebf8]" : "text-slate-600")}>
              Navegacao
            </p>
            <p className={cn("mt-1 text-sm font-semibold", darkSurface ? "text-white" : "text-slate-900")}>
              Menu institucional
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={cn(
              "inline-flex h-10 w-10 items-center justify-center rounded-full border transition",
              darkSurface
                ? "border-white/14 bg-white/[0.06] text-white hover:bg-white/[0.1]"
                : "border-slate-300 bg-white text-slate-900 hover:bg-slate-50",
            )}
            aria-label="Fechar menu"
          >
            <CloseIcon className="h-4.5 w-4.5" />
          </button>
        </div>
      ) : null}

      {activeDepartment ? <div data-sigapro-active-department="true" title={activeDepartment} className={cn("sigapro-active-department",!expanded&&"sigapro-active-department-collapsed")}><span aria-hidden="true" className="sigapro-department-dot"/>{expanded?<div className="min-w-0"><span className="sigapro-department-caption">Departamento ativo</span><strong className="sigapro-department-name">{activeDepartment}</strong></div>:<span className="sr-only">Departamento ativo: {activeDepartment}</span>}</div>:null}
      <div
        ref={scrollContainerRef}
        className={cn("sig-sidebar-scroll min-h-0 flex-1 overflow-y-auto py-4", expanded ? "px-2.5 py-3.5" : "px-2 py-3.5")}
      >
        <nav className="sig-sidebar-nav space-y-0">
          {groups.map((group) => {
            if (group.items.length === 0) return null;

            return (
              <div key={group.title} className="sig-sidebar-group space-y-1.5">
                {expanded&&<p className={cn("sig-sidebar-group-title px-2.5 pt-1 text-[10px] font-semibold uppercase",darkSurface?"!text-[#bcd7e8]":"text-slate-600")}>{group.title}</p>}
                {group.items.map((item) => {
                  const hasChildren = (item.children?.length ?? 0) > 0;
                  const isExactActive = sidebarRouteActive(pathname, search, item.to);
                  const parentActive = hasChildren ? sidebarParentActive(pathname,search,item) : isExactActive;
                  const isExpanded = hasChildren ? (expandedItems[item.to] ?? parentActive) : false;
                  const sectionOpen = hasChildren && isExpanded;
                  const Icon = item.icon;
                  const shouldBindActiveRef = parentActive || isExactActive;

                  const itemClassName = cn(
                    "sig-sidebar-item group flex items-center justify-start text-left text-sm leading-5 ",
                    expanded
                      ? "w-full min-h-[51px] gap-2.5 rounded-[14px] px-2.5 py-2"
                      : "mx-auto min-h-[56px] w-[56px] justify-center gap-0 rounded-[18px] px-0 py-0",
                    parentActive
                      ? darkSurface
                        ? "border border-white/85 bg-white text-[var(--sig-primary-deep)] shadow-[0_10px_26px_rgba(2,6,23,0.22)]"
                        : "border border-slate-300 bg-white text-slate-950"
                      : darkSurface
                        ? "border border-white/[0.075] !text-[#f5fbff] hover:border-white/15 hover:bg-white/[0.055] hover:!text-white hover:shadow-[0_10px_24px_rgba(2,6,23,0.20)]"
                        : "border border-transparent text-slate-700 hover:border-slate-300 hover:bg-black/[0.04] hover:text-slate-950",
                  );

                  return (
                    <div key={item.to} className="sig-sidebar-item-shell">
                      {hasChildren && expanded ? (
                        <button
                          type="button"
                          ref={shouldBindActiveRef ? activeItemRef : undefined}
                          onClick={() => onToggleItem?.(item.to)}
                          title={institutionalMenuLabel(item.label)}
                          aria-label={institutionalMenuLabel(item.label)}
                          aria-expanded={isExpanded}
                          data-sidebar-active={parentActive ? "true" : "false"}
                          data-sigapro-nav-icon-contrast={darkSurface ? "light-ink" : "dark-ink"}
                          data-sidebar-collapsed={expanded ? "false" : "true"}
                          className={itemClassName}
                        >
                          <span
                            className={cn(
                              "sig-sidebar-icon flex shrink-0 items-center justify-center border ",
                              expanded ? "h-9 w-9 basis-9 rounded-[14px]" : "h-10 w-10 basis-10 rounded-[15px]",
                              parentActive
                                ? darkSurface
                                  ? "border-slate-200 bg-slate-100 text-[var(--sig-primary-deep)] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"
                                  : "border-slate-300 bg-slate-50 text-slate-950"
                                : darkSurface
                                  ? "border-white/[0.10] bg-white/[0.055] !text-[#eef8ff] group-hover:border-white/16 group-hover:bg-white/[0.09] group-hover:!text-white"
                                  : "border-slate-300/70 bg-white/80 text-slate-700 group-hover:border-slate-400 group-hover:bg-white group-hover:text-slate-950",
                            )}
                          >
                            <Icon className={cn("shrink-0", expanded ? "h-[17px] w-[17px]" : "h-[18px] w-[18px]")} />
                          </span>

                          <span
                            className={cn(
                              "sig-sidebar-label overflow-hidden ",
                              expanded ? "min-w-0 flex-1 basis-0 opacity-100" : "w-0 max-w-0 opacity-0 pointer-events-none",
                            )}
                            aria-hidden={!expanded}
                          >
                            <span
                              className={cn(
                                "block whitespace-normal break-words text-[13px] leading-[1.35] tracking-[0.002em]",
                                parentActive
                                  ? darkSurface
                                    ? "font-semibold text-[var(--sig-primary-deep)]"
                                    : "font-semibold text-slate-950"
                                  : darkSurface
                                    ? "font-semibold !text-[#f7fbff]"
                                    : "font-medium text-slate-800",
                              )}
                            >
                              {compactSidebarLabel(item.label)}
                            </span>
                          </span>

                          {expanded ? (
                            <ChevronDownIcon
                              className={cn(
                                "h-4 w-4 shrink-0 transition",
                                isExpanded ? "rotate-180" : "rotate-0",
                                parentActive
                                  ? darkSurface
                                    ? "text-[var(--sig-primary-deep)]"
                                    : "text-slate-600"
                                  : darkSurface
                                    ? "!text-[#d7ebf8]"
                                    : "text-slate-500",
                              )}
                            />
                          ) : null}
                        </button>
                      ) : (
                        <Link
                          ref={shouldBindActiveRef ? activeItemRef : undefined}
                          to={hasChildren ? item.children![0].to : item.to}
                          onClick={onNavigate}
                          title={institutionalMenuLabel(item.label)}
                          aria-label={institutionalMenuLabel(item.label)}
                          aria-current={parentActive ? "page" : undefined}
                          data-sidebar-active={parentActive ? "true" : "false"}
                          data-sigapro-nav-icon-contrast={darkSurface ? "light-ink" : "dark-ink"}
                          data-sidebar-collapsed={expanded ? "false" : "true"}
                          className={itemClassName}
                        >
                          <span
                            className={cn(
                              "sig-sidebar-icon flex shrink-0 items-center justify-center border ",
                              expanded ? "h-9 w-9 basis-9 rounded-[14px]" : "h-10 w-10 basis-10 rounded-[15px]",
                              parentActive
                                ? darkSurface
                                  ? "border-slate-200 bg-slate-100 text-[var(--sig-primary-deep)] shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"
                                  : "border-slate-300 bg-slate-50 text-slate-950"
                                : darkSurface
                                  ? "border-white/[0.10] bg-white/[0.055] !text-[#eef8ff] group-hover:border-white/16 group-hover:bg-white/[0.09] group-hover:!text-white"
                                  : "border-slate-300/70 bg-white/80 text-slate-700 group-hover:border-slate-400 group-hover:bg-white group-hover:text-slate-950",
                            )}
                          >
                            <Icon className={cn("shrink-0", expanded ? "h-[17px] w-[17px]" : "h-[18px] w-[18px]")} />
                          </span>

                          <span
                            className={cn(
                              "sig-sidebar-label overflow-hidden ",
                              expanded ? "min-w-0 flex-1 basis-0 opacity-100" : "w-0 max-w-0 opacity-0 pointer-events-none",
                            )}
                            aria-hidden={!expanded}
                          >
                            <span
                              className={cn(
                                "block whitespace-normal break-words text-[13px] leading-[1.35] tracking-[0.002em]",
                                parentActive
                                  ? darkSurface
                                    ? "font-semibold text-[var(--sig-primary-deep)]"
                                    : "font-semibold text-slate-950"
                                  : darkSurface
                                    ? "font-semibold !text-[#f7fbff]"
                                    : "font-medium text-slate-800",
                              )}
                            >
                              {compactSidebarLabel(item.label)}
                            </span>
                          </span>
                        </Link>
                      )}

                      {hasChildren && expanded ? (
                        <div
                          className={cn(
                            "sig-sidebar-submenu ml-3 overflow-hidden border-l pl-2 ",
                            sectionOpen ? "mt-1 opacity-100" : "hidden",
                            darkSurface ? "border-white/10" : "border-slate-200",
                          )}
                        >
                          <div className="space-y-1.5">
                            {item.children!.map((child) => {
                              const childActive = sidebarRouteActive(pathname,search,child.to);
                              const ChildIcon = child.icon;

                              return (
                                <Link
                                  key={child.to}
                                  ref={childActive ? activeItemRef : undefined}
                                  to={child.to}
                                  title={institutionalMenuLabel(child.label)}
                                  aria-label={institutionalMenuLabel(child.label)}
                                  onClick={onNavigate}
                                  aria-current={childActive ? "page" : undefined}
                                  data-sidebar-active={childActive ? "true" : "false"}
                                  data-sigapro-nav-icon-contrast={darkSurface ? "light-ink" : "dark-ink"}
                                  className={cn(
                                    "sig-sidebar-subitem group relative flex w-full min-h-[36px] items-center gap-2 rounded-[10px] px-2.5 py-2 text-[12px] font-medium transition-colors",
                                    childActive
                                      ? darkSurface
                                        ? "border border-white/85 bg-white text-[var(--sig-primary-deep)] shadow-[0_10px_24px_rgba(2,6,23,0.20)]"
                                        : "border border-slate-300 bg-white text-slate-950"
                                      : darkSurface
                                        ? "border border-transparent !text-[#e7f3fb] hover:border-white/12 hover:bg-white/[0.055] hover:!text-white"
                                        : "border border-transparent text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-full ",
                                      childActive
                                        ? darkSurface
                                          ? "bg-[var(--sig-primary-deep)]"
                                          : "bg-sky-600"
                                        : "bg-transparent",
                                    )}
                                    aria-hidden="true"
                                  />
                                  {ChildIcon ? (
                                    <ChildIcon className={cn("h-3.5 w-3.5 shrink-0", childActive ? (darkSurface ? "text-[var(--sig-primary-deep)]" : "text-slate-600") : darkSurface ? "!text-[#d7ebf8]" : "text-slate-500")} />
                                  ) : (
                                    <ChevronRightIcon className={cn("h-3.5 w-3.5 shrink-0", childActive ? (darkSurface ? "text-[var(--sig-primary-deep)]" : "text-slate-600") : darkSurface ? "!text-[#d7ebf8]" : "text-slate-500")} />
                                  )}
                                  <span className="sig-sidebar-child-label min-w-0 flex-1 leading-[1.35]">{compactSidebarLabel(child.label)}</span>
                                </Link>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </div>

    </div>
  );
}

export function AppSidebar({
  pathname,
  search = "",
  groups,
  activeDepartment,
  expanded = true,
  className,
  inverseMain = false,
  darkSurface = true,
  mobileOpen = false,
  onMobileClose,
}: {
  pathname: string;
  search?: string;
  groups: AppSidebarGroup[];
  activeDepartment?: string;
  expanded?: boolean;
  className?: string;
  inverseMain?: boolean;
  darkSurface?: boolean;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}) {
  const cleanGroups=useMemo(()=>normalizeSidebarGroups(groups),[groups]);
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>(() =>
    getInitialExpandedItems(cleanGroups, pathname,search),
  );
  const desktopScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileScrollRef = useRef<HTMLDivElement | null>(null);
  const activeItemNodeRef = useRef<HTMLAnchorElement | HTMLButtonElement | null>(null);
  const pendingScrollRestoreRef = useRef<number | null>(null);
  const pendingNearestRevealRef = useRef(false);
  const activeScrollContainerRef = mobileOpen ? mobileScrollRef : desktopScrollRef;
  const routeBranches=Object.keys(getInitialExpandedItems(cleanGroups,pathname,search)).join("|");
  useLayoutEffect(()=>{
    const keys=routeBranches.split("|").filter(Boolean);
    if(keys.length)setExpandedItems(current=>keys.every(key=>current[key]===true)?current:{...current,...Object.fromEntries(keys.map(key=>[key,true]))});
    pendingNearestRevealRef.current=true;
  },[pathname,search,routeBranches,mobileOpen,expanded]);

  const captureScroll = useCallback(() => {
    const node = activeScrollContainerRef.current;
    if (!node) return;
    pendingScrollRestoreRef.current = node.scrollTop;
  }, [activeScrollContainerRef]);

  const restoreScroll = useCallback(() => {
    const node = activeScrollContainerRef.current;
    if (!node) return;
    const nextScrollTop = pendingScrollRestoreRef.current;
    if (typeof nextScrollTop === "number") {
      node.scrollTop = nextScrollTop;
      pendingScrollRestoreRef.current = null;
    }
    if (!pendingNearestRevealRef.current) return;
    // Desktop and mobile both exist in the DOM. Resolve the selected element
    // from the visible scroll container, never from the hidden duplicate.
    const selected = node.querySelector<HTMLElement>('[aria-current="page"]') ?? node.querySelector<HTMLElement>('[data-sidebar-active="true"]');
    if (!selected) return;
    pendingNearestRevealRef.current = false;
    const activeRect = selected.getBoundingClientRect();
    const containerRect = node.getBoundingClientRect();
    if (!node.clientHeight || node.scrollHeight <= node.clientHeight) return;
    const isAbove = activeRect.top < containerRect.top;
    const isBelow = activeRect.bottom > containerRect.bottom;
    if (isAbove || isBelow) {
      // Move only the sidebar, not the main document or institutional chrome.
      node.scrollTop += isAbove ? activeRect.top-containerRect.top : activeRect.bottom-containerRect.bottom;
    }
  }, [activeScrollContainerRef]);

  const handleActiveItemRef = useCallback((node: HTMLAnchorElement | HTMLButtonElement | null) => {
    if (node) {
      activeItemNodeRef.current = node;
    }
  }, []);

  const handleNavigate = useCallback(() => {
    captureScroll();
    pendingNearestRevealRef.current = true;
    onMobileClose?.();
  }, [captureScroll, onMobileClose]);

  useLayoutEffect(() => {
    if (pendingScrollRestoreRef.current === null && !pendingNearestRevealRef.current) return;
    // Restore only the actual menu scroll before painting the new route.
    restoreScroll();
  }, [expandedItems, pathname, search, routeBranches, mobileOpen, expanded, restoreScroll]);

  return (
    <>
      <aside
        className={cn(
          "sig-sidebar-shell relative hidden min-h-full shrink-0 self-stretch overflow-visible lg:flex lg:flex-col",
          expanded
            ? "w-[232px]"
            : "w-[76px]",
          className,
        )}
        data-sidebar-mode={inverseMain ? "inverse-main" : "default"}
        data-sidebar-surface={darkSurface ? "dark" : "light"}
        style={{ background: "var(--sig-sidebar)" }}
      >
        <SidebarInner
          pathname={pathname}
            search={search}
          groups={cleanGroups}
          activeDepartment={activeDepartment}
          expanded={expanded}
          darkSurface={darkSurface}
          onNavigate={handleNavigate}
          scrollContainerRef={desktopScrollRef}
          activeItemRef={handleActiveItemRef}
          expandedItems={expandedItems}
          onToggleItem={(itemKey) => {
            captureScroll();
            setExpandedItems((current) => ({
              ...current,
              [itemKey]: !current[itemKey],
            }));
          }}
        />
      </aside>

      <div
        className={cn(
          "fixed inset-0 z-[70] lg:hidden",
          mobileOpen ? "pointer-events-auto" : "pointer-events-none",
        )}
        aria-hidden={!mobileOpen}
      >
        <div
          className={cn(
            "absolute inset-0 bg-[#020617]/55 backdrop-blur-[2px] transition-opacity",
            mobileOpen ? "opacity-100" : "opacity-0",
          )}
          onClick={onMobileClose}
        />
        <aside
          className={cn(
            "absolute left-0 top-0 flex h-full w-[min(88vw,300px)] flex-col border-r border-white/10 shadow-[0_24px_48px_rgba(2,6,23,0.45)] transition-transform duration-200 ease-out",
            mobileOpen ? "translate-x-0" : "-translate-x-full",
          )}
          data-sidebar-mode={inverseMain ? "inverse-main" : "default"}
          data-sidebar-surface={darkSurface ? "dark" : "light"}
          style={{ background: "var(--sig-sidebar)" }}
        >
          <SidebarInner
            pathname={pathname}
            search={search}
            groups={cleanGroups}
            activeDepartment={activeDepartment}
            expanded
            darkSurface={darkSurface}
            onNavigate={handleNavigate}
            showClose
            onClose={onMobileClose}
            scrollContainerRef={mobileScrollRef}
            activeItemRef={handleActiveItemRef}
            expandedItems={expandedItems}
            onToggleItem={(itemKey) => {
              captureScroll();
              setExpandedItems((current) => ({
                ...current,
                [itemKey]: !current[itemKey],
              }));
            }}
          />
        </aside>
      </div>
    </>
  );
}
