import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const read=(path:string)=>readFileSync(path,"utf8");
function luminance(hex:string){const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;}
describe("Contraste dos avatares V58",()=>{
 it("mantém contraste superior a 7:1 nas iniciais",()=>{
  const css=read("src/styles/sigapro-avatar-contrast-v58.css");
  const bg=css.match(/background:(#[0-9a-f]{6})!important/)?.[1]||"";
  const fg=css.match(/color:(#[0-9a-f]{6})!important/)?.[1]||"";
  expect((luminance(bg)+.05)/(luminance(fg)+.05)).toBeGreaterThan(7);
  expect(css).toContain("-webkit-text-fill-color:"+fg+"!important");
 });
 it("aplica a superfície clara somente ao fallback, não à foto",()=>{
  const avatar=read("src/components/platform/UserAvatar.tsx");
  expect(avatar).toContain('data-avatar-fallback="true"');
  expect(avatar).toContain('data-avatar-initials="true">{initials}</strong>');
  expect(avatar).toContain('src={resolvedImageUrl || undefined}');
  expect(avatar).toContain("style={resolvedImageStyle}");
  expect(read("src/components/ui/avatar.tsx")).toContain('data-avatar-fallback="true"');
  expect(read("src/styles/sigapro-avatar-contrast-v58.css")).not.toContain(".sig-user-avatar-image");
 });
 it("supera a regra que clareava as letras do cartão de servidor e é carregado ao final dos temas",()=>{
  const css=read("src/styles/sigapro-avatar-contrast-v58.css");
  expect(css).toContain('[data-municipal-user-header="true"] [data-avatar-fallback="true"]');
  const main=read("src/main.tsx");
  expect(main.indexOf("sigapro-avatar-contrast-v58.css")).toBeGreaterThan(main.indexOf("surface-polarity.css"));
  expect(main.indexOf("sigapro-avatar-contrast-v58.css")).toBeGreaterThan(main.indexOf("sigapro-municipal-surface-audit-20261202.css"));
 });
});
