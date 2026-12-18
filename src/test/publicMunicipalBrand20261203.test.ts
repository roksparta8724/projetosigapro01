import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
describe("Marca pública SIGAPRO Municipal",()=>{
 const landing=readFileSync("src/components/landing/LandingHeader.tsx","utf8");
 const home=readFileSync("src/styles/sigapro-home-premium.css","utf8");
 const institutional=readFileSync("src/styles/sigapro-institutional.css","utf8");
 const access=readFileSync("src/pages/saas/AcessoPage.tsx","utf8");
 const css=readFileSync("src/styles/sigapro-access-brand.css","utf8");
 it("mantém a denominação integral e elimina o limite que quebrava o subtítulo",()=>{
  expect(landing).toContain("Sistema Integrado de Gestão e Aprovação de Projetos");
  expect(home).toContain(".sig-home .sig-home-brand small{white-space:nowrap;max-width:none");
  expect(institutional).not.toContain(".sig-home .sig-home-brand small{max-width:140px}");
 });
 it("inclui Municipal e o subtítulo completo tanto no acesso desktop quanto no mobile",()=>{
  expect(access.match(/SIGAPRO <span className="sig-access-brand-qualifier">Municipal<\/span>/g)).toHaveLength(2);
  expect(access.match(/Sistema Integrado de Gestão e Aprovação de Projetos/g)).toHaveLength(2);
  expect(css).toContain(".sig-access-brand-subtitle{white-space:nowrap");
  expect(css).toContain(".sig-access-brand-mobile .sig-access-brand-qualifier{color:#075c8a}");
 });
});
