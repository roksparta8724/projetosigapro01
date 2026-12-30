// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { MasterPortalBrandMark } from "@/components/platform/MasterPortalBrandMark";

afterEach(()=>{cleanup();window.sessionStorage.clear();window.localStorage.clear();vi.restoreAllMocks();});

describe("V283 — identidade fixa do cabeçalho Master",()=>{
  it("renderiza imediatamente somente a arte oficial, no enquadramento definitivo",()=>{
    const {container}=render(<MasterPortalBrandMark/>);
    const mark=container.querySelector("[data-master-portal-logo]");
    const image=screen.getByRole("img",{name:"Logo institucional do SIGAPRO"});
    expect(mark).toHaveStyle({width:"56px",height:"56px",minWidth:"56px",minHeight:"56px"});
    expect(image).toHaveAttribute("src","/sigapro-logo.png");
    expect(image).toHaveStyle({width:"200%",height:"112.5%",maxWidth:"none",animation:"none",transition:"none"});
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector("svg")).not.toBeInTheDocument();
  });
  it("ignora URLs/crops legados, cache e eventos de carregamento ou falha sem trocar de figura",()=>{
    window.sessionStorage.setItem("sigapro.institutional-logo.v3",JSON.stringify({"master:compact:master":"/outro-logo.png"}));
    window.localStorage.setItem("sigapro-master-branding",JSON.stringify({headerLogoUrl:"/logo-remoto.png",headerLogoScale:0.35}));
    const {container,rerender,unmount}=render(<MasterPortalBrandMark/>);
    const image=screen.getByRole("img");
    fireEvent.load(image);
    fireEvent.error(image);
    rerender(<MasterPortalBrandMark/>);
    expect(screen.getByRole("img")).toBe(image);
    expect(image).toHaveAttribute("src","/sigapro-logo.png");
    expect(container.querySelectorAll("img")).toHaveLength(1);
    unmount();
    render(<MasterPortalBrandMark/>);
    expect(screen.getByRole("img")).toHaveAttribute("src","/sigapro-logo.png");
  });
  it("usa o mesmo ativo pré-carregado e mantém a identidade configurável municipal e do rodapé",()=>{
    const index=readFileSync("index.html","utf8");
    const frame=readFileSync("src/components/platform/PortalFrame.tsx","utf8");
    const settings=readFileSync("src/pages/saas/ConfiguracoesPage.tsx","utf8");
    const png=readFileSync("public/sigapro-logo.png");
    expect(png.readUInt32BE(16)).toBe(1280);
    expect(png.readUInt32BE(20)).toBe(720);
    expect(index).toContain('href="%BASE_URL%sigapro-logo.png"');
    expect(frame).toContain('{isMasterUser ? (\n                        <MasterPortalBrandMark />');
    expect(frame).toContain('branding={stableHeaderBranding}');
    expect(frame).toContain('contextScope="municipality"');
    expect(frame).toContain('branding={stableFooterBranding}');
    expect(frame).toContain('contextScope={isMasterUser ? "master" : "municipality"}');
    expect(settings).toContain("<MasterPortalBrandMark />");
    expect(settings).not.toContain('onClick={() => handleConfirmMasterLogo("header")}');
    expect(settings).toContain('onClick={() => handleConfirmMasterLogo("footer")}');
  });
});
