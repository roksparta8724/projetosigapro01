import {readFileSync} from "node:fs";
import postcss from "postcss";
import {describe,expect,it} from "vitest";
const read=(p:string)=>readFileSync(p,"utf8");
const css=read("src/styles/sigapro-premium-local-polarity-v22.css");
function lum(h:string){const v=h.slice(1).match(/../g)!.map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2];}
function ratio(a:string,b:string){return (Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);}
describe("V22 local premium polarity",()=>{
 it("loads a scoped valid stylesheet after previous shared contracts",()=>{expect(()=>postcss.parse(css)).not.toThrow();expect(read("src/main.tsx").indexOf("sigapro-premium-local-polarity-v22.css")).toBeGreaterThan(read("src/main.tsx").indexOf("sigapro-navigation-continuity-20261127.css"));});
 it("uses both actual theme signals and explicit local action identifiers",()=>{expect(css).toContain('[data-layout-mode="inverse-main"]');expect(css).toContain('html.dark body');expect(read("src/components/platform/ProcessDetailHero.tsx")).toContain('data-hero-contrast="v22"');expect(read("src/components/platform/MarkerSelector.tsx")).toContain('data-process-marker-trigger="true"');expect(read("src/pages/saas/ProcessDetailPage.tsx")).toContain('data-hero-command="secondary"');});
 it("pairs all new text and icon colors above 4.5:1",()=>{for(const [fg,bg] of [["#15334b","#ffffff"],["#4b6477","#ffffff"],["#155775","#edf5fa"],["#15334b","#e2f0f9"],["#f2f8fd","#142b40"],["#c4d9e8","#142b40"],["#a4ddf5","#203e55"],["#f2f8fd","#2b526c"],["#c4d9e8","#203e55"],["#744500","#fff0ce"],["#744500","#ffe2a1"],["#145777","#e5f1f8"],["#15583a","#e3f5ea"],["#952626","#ffebeb"],["#153b58","#ffffff"],["#153b58","#e2f0f9"]])expect(ratio(fg,bg),fg+" on "+bg).toBeGreaterThanOrEqual(4.5);});
 it("does not apply global icon or paper overrides",()=>{const root=postcss.parse(css);root.walkRules(r=>{expect(r.selector).toContain(".sig-main-shell");expect(r.selector).not.toContain(".mc-paper");expect(r.selector).not.toContain(".sig-premium-topbar");});expect(css).toContain(":focus-visible");expect(css).toContain('[aria-disabled="true"]');});
});
