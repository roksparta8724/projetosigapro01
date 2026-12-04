import {readFileSync,readdirSync} from "node:fs";
import {describe,it,expect} from "vitest";
import postcss from "postcss";
import {desktopThemePresets} from "@/lib/platform";
const read=(p:string)=>readFileSync(p,"utf8");
const css=read("src/styles/sigapro-semantic-contrast-v95.css");
const lum=(hex:string)=>{const v=hex.slice(1).match(/../g)!.map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2];};
const ratio=(a:string,b:string)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
describe("V95 — contraste semântico em toda área autenticada",()=>{
 it("carrega o contrato por último, exclusivamente no frame autenticado",()=>{
  expect(()=>postcss.parse(css)).not.toThrow();
  const main=read("src/main.tsx");
  expect(main.indexOf("sigapro-semantic-contrast-v95.css")).toBeGreaterThan(main.indexOf("sigapro-operational-polish-v66.css"));
  const root=postcss.parse(css);
  root.walkRules(rule=>expect(rule.selector).toContain(".sig-app-frame"));
  expect(css).toContain('--foreground: 210 45% 97%');
  expect(css).toContain('--muted-foreground: 210 30% 84%');
 });
 it("aplica o mesmo contrato aos painéis das páginas relatadas e às demais consumidoras",()=>{
  const panel=read("src/components/platform/SectionPanel.tsx");
  for(const token of ["data-section-panel","data-section-panel-header","data-section-panel-title","data-section-panel-description","data-section-panel-actions"])expect(panel).toContain(token);
  const pages=readdirSync("src/pages/saas").filter(p=>p.endsWith(".tsx")&&!p.includes(".test."));
  const consumers=pages.filter(p=>read("src/pages/saas/"+p).includes("<SectionPanel"));
  expect(consumers).toContain("ExternalPaymentsPage.tsx");
  expect(consumers).toContain("ExternalProcessControlPage.tsx");
  expect(consumers.length).toBeGreaterThan(2);
  expect(css).toContain("-webkit-text-fill-color:var(--panel-v95-ink)!important");
 });
 it("todos os presets escuros têm pares de texto com pelo menos 4.5:1",()=>{
  for(const [ink,bg] of [["#173650","#f7fafc"],["#496379","#f7fafc"],["#f4f9ff","#17344b"],["#c7dceb","#17344b"],["#f4f8fb","#1d3044"],["#cad6e2","#263b4e"]])expect(ratio(ink,bg),ink+" / "+bg).toBeGreaterThanOrEqual(4.5);
  for(const preset of desktopThemePresets.filter(p=>p.inverseMain)){
   expect(ratio("#f4f8fb",preset.background),preset.id).toBeGreaterThanOrEqual(4.5);
   expect(ratio("#cad6e2",preset.primary),preset.id).toBeGreaterThanOrEqual(4.5);
  }
 });
 it("mantém polaridade clara do documento e não repinta botões ou badges",()=>{
  for(const token of ['[data-document-paper]','[data-print-document]','[data-pdf-page]','.sig-finance-pix-surface','.sig-institution-logo-surface','[data-contrast-surface="light"]'])expect(css).toContain(token);
  expect(css).toContain('--foreground: 0 0% 10%');
  expect(css).toContain('button,button *');
  expect(css).toContain('[data-ui="badge"]');
 });
});
