import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {licenseSuccessorChoices} from "@/lib/licenseSuccessorChoices";
describe("V208 — continuidade do expediente após desligamento da autoridade",()=>{
 const original={authority_id:"old",author_id:"author",reviewer_id:"reviewer"};
 const choices=["old","author","reviewer","successor"].map(id=>({id,name:id}));
 it("exibe apenas o sucessor elegível, mantendo o protocolo e a separação dos atos",()=>{
  expect(licenseSuccessorChoices(choices,original)).toEqual([{id:"successor",name:"successor"}]);
  expect(original).toEqual({authority_id:"old",author_id:"author",reviewer_id:"reviewer"});
 });
 it("não oferece o autor como substituto quando não existe outro titular",()=>{
  expect(licenseSuccessorChoices([choices[1]],original)).toEqual([]);
  expect(licenseSuccessorChoices(choices,{authority_id:"old"})).toEqual([]);
 });
 it("mantém a reassociação auditada e não inicia novo processo",()=>{
  const page=readFileSync("src/pages/saas/MunicipalLicensesPage.tsx","utf8");
  expect(page).toContain("successorChoices.map");
  expect(page).toContain("!successorSelected");
  expect(page).toContain("Não abra um novo protocolo.");
  expect(page).toContain('move("reassign_authority")');
  expect(page).toContain("await loadContext();await read(detail.request.id)");
 });
});
