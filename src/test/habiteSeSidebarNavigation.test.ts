import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {sidebarRouteActive,sidebarParentActive} from "@/lib/municipalAdminNavigation";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("Habite-se sidebar navigation", () => {
  const frame = read("src/components/platform/PortalFrame.tsx");
  const sidebar = read("src/components/platform/AppSidebar.tsx");
  const css = read("src/index.css");

  it("shows Habite-se as an explicit child of Processos in the lateral menu", () => {
    expect(frame).toContain(
      '{ to: "/externo/habite-se", label: "Habite-se", icon: FileText }',
    );
  });

  it("uses the current child route to activate both the child indicator and its parent group", () => {
    expect(sidebar).toContain(
      "const isExactActive = sidebarRouteActive(pathname, search, item.to)",
    );
    expect(sidebar).toContain(
      "const parentActive = hasChildren ? sidebarParentActive(pathname,search,item) : isExactActive",
    );
    expect(sidebar).toContain("const childActive = sidebarRouteActive(pathname,search,child.to)");
    expect(sidebarRouteActive("/externo/habite-se","","/externo/habite-se")).toBe(true);
    expect(sidebarParentActive("/externo/habite-se","",{to:"/externo",children:[{to:"/externo/habite-se"}]})).toBe(true);
    expect(sidebarRouteActive("/externo/habite-se","","/externo/protocolar")).toBe(false);
    expect(sidebar).toContain("darkSurface");
  });

  it("keeps the active child on the restored white mask with dark readable text", () => {
    expect(sidebar).toContain('aria-current={childActive ? "page" : undefined}');
    expect(sidebar).toContain('data-sidebar-active={childActive ? "true" : "false"}');
    expect(css).toContain("SIDEBAR ACTIVE CHILD WHITE MASK READABILITY V4");
    expect(css).toContain('.sig-sidebar-subitem[data-sidebar-active="true"]');
    expect(css).toContain("background:#ffffff !important");
    expect(css).toContain("color:#0b3553 !important");
  });
});
