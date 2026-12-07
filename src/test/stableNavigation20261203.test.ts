import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
describe("SIGAPRO — estabilidade da navegação global",()=>{
 const read=(path:string)=>readFileSync(path,"utf8");
 it("preserva o quadro institucional e só reinicia a rolagem de novas rotas",()=>{
  const frame=read("src/components/platform/PortalFrame.tsx");
  expect(frame).toContain('previous !== location.pathname && navigationType !== "POP"');
  expect(frame).toContain('data-sigapro-route-reserve="true"');
  expect(frame).toContain("<Outlet />");
  const css=read("src/styles/sigapro-stable-navigation-20261203.css");
  expect(css).toContain("scrollbar-gutter:stable");
  expect(css).toContain('data-focus-mode="false"');
  expect(css).toContain("animation:none!important");
  expect(read("src/main.tsx")).toContain('import "./styles/sigapro-stable-navigation-20261203.css"');
 });
 it("remove pulsação do esqueleto compartilhado e evita a restauração tardia do menu",()=>{
  expect(read("src/components/ui/skeleton.tsx")).not.toContain("animate-pulse");
  const sidebar=read("src/components/platform/AppSidebar.tsx");
  expect(sidebar).toContain("node.scrollHeight <= node.clientHeight");
  expect(sidebar).toContain("restoreScroll();");
  expect(sidebar).not.toContain("requestAnimationFrame(() => {\n      restoreScroll();");
 });
 it("reserva os indicadores fiscais sem exibir dados inexistentes",()=>{
  const page=read("src/pages/saas/CitizenFiscalChannelPage.tsx");
  expect(page).toContain('count??"—"');
  expect(page).toContain("fisc-list-body");
  expect(page).toContain("const currentList=Boolean(context)&&!contextLoading&&listConfirmed&&query.trim()===serverQuery&&confirmedScope===listScope");
  expect(page).toContain("!currentList||loading||busy");
  expect(page).toContain("notice={!currentList&&");
  expect(read("src/components/platform/MunicipalRecordRegistry.tsx")).toContain('role="status">{notice}');
  expect(page).toContain("setListConfirmed(true)");
 });
});
