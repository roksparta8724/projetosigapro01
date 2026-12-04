import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const paper=readFileSync("src/pages/saas/MunicipalCommunicationPaper.tsx","utf8");
const css=readFileSync("src/pages/saas/municipal-communications-premium.css","utf8");
describe("Assinatura institucional compacta",()=>{
 it("reduz o espaço visual no documento e na exportação A4 sem cortar conteúdo",()=>{
  expect(css).toContain("grid-template-columns:minmax(0,1fr) 100px;gap:9px;padding:6px 9px");expect(css).toContain("width:100px!important;height:100px!important");
  expect(css).not.toContain(".mc-pdf-stage .mc-signature-unified{grid-template-columns");
  expect(css).toContain("width:30mm!important;max-width:30mm!important");
  expect(css).toContain("break-inside:avoid;page-break-inside:avoid");
  expect(css).toContain("@container (max-width:410px)");
 });
 it("preserva evidência completa, identificação, autenticação e zona de silêncio do QR",()=>{
  expect(paper).toContain('data-signature-layout="compact"');
  expect(paper).toContain("size={256} level=\"M\" marginSize={4}");
  expect(paper).toContain("value={verification}");
  expect(paper).toContain("municipalCommunicationVerificationUrl(entry.hash");
  expect(paper).toContain("<code>{entry.hash}</code>");
  expect(paper).toContain("person={entry.signer}");
  expect(paper).toContain("entry.signedAt");
  expect(paper).toContain("Senha confirmada");
  expect(paper).toContain("Verificar autenticidade no SIGAPRO");
 });
});
