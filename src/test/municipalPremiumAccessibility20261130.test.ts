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
