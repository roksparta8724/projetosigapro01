import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const css=readFileSync("src/styles/municipal-premium-accessibility.css","utf8");
function luminance(hex:string){const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;}
function ratio(a:string,b:string){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
describe("Contraste e acessibilidade dos módulos municipais",()=>{
 it.each([["#145477","#ffffff"],["#f4f8fb","#12334c"],["#d9edf8","#12334c"],["#fff1dc","#694400"],["#553b10","#ffecb2"],["#10364e","#e1f3fb"],["#185c79","#e1f3fb"],["#172a3b","#e8eff8"],["#172a3b","#b8c9d9"],["#ffffff","#506176"]])("atinge 4,5:1 em %s sobre %s",(a,b)=>{expect(ratio(a,b)).toBeGreaterThanOrEqual(4.5);});
 it("carrega o contrato nos três módulos e mantém foco, ícones, estados e controles móveis",()=>{for(const name of ["municipal-services","municipal-communications-premium","municipal-ti"])expect(readFileSync("src/pages/saas/"+name+".css","utf8")).toContain("municipal-premium-accessibility.css");expect(css).toContain("stroke:currentColor!important");expect(css).toContain(":focus-visible");expect(css).toContain("min-height:44px");expect(css).toContain("forced-colors:active");});
 it("preserva anexos locais ao bloquear a troca de registro durante o cadastro",()=>{const ui=readFileSync("src/pages/saas/MunicipalServicesPage.tsx","utf8");expect(ui).toContain('disabled={busy||create} aria-pressed={tab==="registro"}');expect(ui).toContain("detail.policySource");});
});

describe("Paleta escura institucional e cards municipais",()=>{
 it.each([["#1a2c40","#edf4fb"],["#1a2c40","#bfcfe0"],["#23394e","#edf4fb"],["#23394e","#bfcfe0"],["#304b63","#edf4fb"],["#102235","#edf4fb"],["#23394e","#a1ddf5"],["#40305c","#eee1ff"],["#17452e","#c5fce0"],["#193f60","#dcf0ff"],["#553b10","#ffecb2"],["#5b2529","#ffd6d6"],["#f2c86c","#142a3d"],["#ffe2a0","#142a3d"],["#183c32","#d5f5e7"]])("contraste de texto %s / %s",(a,b)=>expect(ratio(a,b)).toBeGreaterThanOrEqual(4.5));
 it.each([["#1a2c40","#879eb3"],["#23394e","#879eb3"],["#145477","#8cc7e3"],["#102235","#93d9ff"]])("contraste de controles %s / %s",(a,b)=>expect(ratio(a,b)).toBeGreaterThanOrEqual(3));
 it("aplica paleta local inclusive quando o portal usa inverse-main e preserva impressão",()=>{expect(css).toContain('[data-layout-mode="inverse-main"]');expect(css).toContain("--card:211 39% 17%");expect(css).toContain("--municipal-surface:#1a2c40");expect(css).toContain("body:has([data-layout-mode");expect(css).toContain("ti-hero-action[data-ui=button]");expect(css).toContain("@media print");});
 it("abrange cards de servidores e guias de serviço",()=>{const a=readFileSync("src/styles/municipal-admin-dark-cards.css","utf8");const n=readFileSync("src/styles/sigapro-service-navigation.css","utf8");expect(a).toContain("data-municipal-user-lotation");expect(a).toContain("data-municipal-user-editor");expect(n).toContain("data-nav-active=false");expect(n).toContain("sig-predial-service-card");});
});
