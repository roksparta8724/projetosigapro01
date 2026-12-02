import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const css=readFileSync("src/styles/sigapro-municipal-surface-audit-20261202.css","utf8");
const shared=readFileSync("src/styles/sigapro-shared-surface-contrast-20261124.css","utf8");
const executive=readFileSync("src/styles/municipal-executive-v4.css","utf8");
function lum(hex:string){const rgb=hex.replace("#","").match(/.{2}/g)!.map(x=>parseInt(x,16)/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4);return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;}
function ratio(a:string,b:string){const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
describe("Contraste municipal claro e escuro",()=>{
 it("remove superfícies fixas que causavam as máscaras do painel",()=>{expect(executive).toContain("var(--sig-shared-nav, #dceaf4)");expect(executive).toContain("var(--sig-shared-panel, #f5fafe)");expect(css).toContain('[data-sigapro-overview-tab="inactive"]');expect(css).toContain('button[aria-pressed="false"]');expect(css).toContain('button[aria-pressed="true"]');expect(css).toContain("input::placeholder");});
 it("abrange as novas configurações e componentes compartilhados",()=>{for(const key of ["data-municipal-storage-settings","data-municipal-certificate-readiness","data-municipal-collection","data-collection-payment-settings",".sig-ti-config",".sig-infra",".registry-sources",".sig-exit-panel",".mic-detail"])expect(css).toContain(key);});
 it("protege documentos e superfícies intencionalmente claras",()=>{for(const key of ["data-print-document","data-pdf-page","data-document-paper",'data-surface="paper"',"sig-finance-pix-surface","sig-institution-logo-surface","react-pdf__Page"])expect(css).toContain(key);});
 it("carrega após as regras legadas e contempla os dois modos escuros",()=>{const entry=readFileSync("src/main.tsx","utf8");expect(entry.indexOf("sigapro-municipal-surface-audit-20261202.css")).toBeGreaterThan(entry.indexOf("sigapro-premium-local-polarity-v22.css"));expect(shared).toContain('data-layout-mode="inverse-main"');expect(shared).toContain("html.dark");});
 it("mantém contraste de texto normal acima de 4,5:1 nas combinações selecionadas",()=>{for(const [bg,fg] of [["#f7fafc","#173650"],["#ffffff","#496379"],["#edf4fa","#496379"],["#17344b","#f4f9ff"],["#1e405a","#c7dceb"],["#2b526c","#f4f9ff"],["#145477","#ffffff"],["#2b6681","#ffffff"],["#a5dcf4","#14283b"]])expect(ratio(bg,fg)).toBeGreaterThanOrEqual(4.5);});
});
