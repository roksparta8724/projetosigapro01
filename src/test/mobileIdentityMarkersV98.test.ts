import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
import postcss from "postcss";
const read=(path:string)=>readFileSync(path,"utf8");
const css=read("src/styles/sigapro-mobile-identity-v98.css");
const registry=read("src/components/platform/CompactProcessRegistry.tsx");
const profile=read("src/pages/saas/PerfilPage.tsx");
const lum=(hex:string)=>{const rgb=hex.slice(1).match(/../g)!.map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];};
const ratio=(a:string,b:string)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
describe("V98 identidade e marcadores mobile",()=>{
 it("reserva largura real e mantém até três marcadores numa linha",()=>{
  expect(()=>postcss.parse(css)).not.toThrow();
  expect(registry).toContain('data-mobile-marker-strip="v98"');
  expect(registry).toContain("markers.slice(0, MAX_PERSONAL_PROCESS_MARKERS)");
  expect(registry).not.toContain('data-marker-origin="automatic"');
  expect(css).toContain("grid-template-columns:max-content minmax(0,1fr)");
  const legacy=read("src/styles/sigapro-responsive-process-workspace-20261124.css");
  expect(legacy).toContain("grid-template-columns: max-content minmax(0,1fr) !important;");
  expect(legacy).not.toContain("grid-template-columns: 38px minmax(0,1fr) !important;");
  expect(css).toContain("flex-wrap:nowrap!important");
  expect(css).toContain('> .sig-reference-marker[data-marker-origin="saved"]');
  expect(css).toContain("display:inline-flex!important;flex:0 0 23px!important");
  expect(css).toContain(".sig-reference-extra-count-narrow");
  expect(css).toContain(".sig-reference-extra-count-wide");
  expect(css).toContain("grid-area:number;min-width:0");
 });
 it("preserva o nome completo, campos legíveis e polaridade da conta",()=>{
  const top=read("src/components/platform/PortalFrame.tsx");
  expect(top).toContain('data-personal-identity="mobile"');
  expect(top).toContain('data-personal-name="true"');
  expect(profile).toContain('className="sig-personal-profile-v98"');
  expect(profile).toContain('className="sig-personal-form-v98"');
  expect(profile).toContain('profile?.fullName || session.name || "Meu perfil"');
  expect(profile).toContain("sig-fit-title break-words");
  expect(profile).toContain('htmlFor="profile-full-name"');
  expect(css).toContain("-webkit-text-fill-color:var(--identity-v98-ink)");
  expect(css).toContain('data-layout-mode="inverse-main"');
  expect(css).toContain("font-size:16px!important;min-height:44px");
 });
 it("garante contraste nos pares explícitos sem alterar a folha dos documentos",()=>{
  for(const [fg,bg] of [["#f4f9ff","#17344b"],["#d5e6f2","#1e405a"],["#173650","#f7fafc"],["#496379","#f7fafc"],["#173650","#ffffff"],["#ffffff","#182c46"],["#ffe2ae","#30291f"]])expect(ratio(fg,bg)).toBeGreaterThanOrEqual(4.5);
  expect(css).not.toContain(".react-pdf__Page");
  expect(css).not.toContain("[data-print-document]");
  expect(read("src/main.tsx")).toContain('import "./styles/sigapro-mobile-identity-v98.css"');
 });
});
