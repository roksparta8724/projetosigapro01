import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
const read=(path:string)=>readFileSync(path,"utf8");
describe("V143 — comunicação oficial com nomenclatura clara",()=>{
 it("mantém o número oficial e apresenta documentos do expediente sem contagem fictícia",()=>{
  const page=read("src/pages/saas/MunicipalTiAdministration.tsx");
  expect(page).toContain("count=d.expedient_piece_count??pieces.length");
  expect(page).toContain('const reference=officialCommunicationNumber(primary.number,primary.created_at)');
  expect(page).toContain('count>1&&<div className="sig-registry-number-meta">');
  expect(page).toContain('<span>{count} documentos</span>');
  expect(page).toContain('className="sig-communication-document-count"');
  expect(page).not.toContain('{count} peças');
  expect(page).toContain('Ver documentos vinculados');
  expect(page).toContain('readDoc(piece.id)');
 });
 it("mantém singular e plural no índice do expediente",()=>{
  const thread=read("src/pages/saas/MunicipalCommunicationThread.tsx");
  expect(thread).toContain('indexEntries.length===1?"documento":"documentos"');
  expect(thread).toContain('Documento vinculado');
 });
 it("usa metadado discreto e contraste do tema, sem cápsula",()=>{
  const css=read("src/components/platform/municipal-record-registry.css");
  const rule=css.match(/\.sig-municipal-registry \.sig-communication-document-count\{[^}]+\}/)?.[0];
  expect(rule).toContain("background:transparent");
  expect(rule).toContain("color:hsl(var(--muted-foreground))");
  expect(rule).toContain("border:0");
 });
});
