import {describe,it,expect} from "vitest";import {readFileSync} from "node:fs";import {communicationRoute,readCommunicationRoute,isCommunicationReadingRoute,communicationSidebarExpanded} from "@/lib/communicationRouteContinuity";
const id="12345678-1234-1234-1234-123456789abc",m="12345678-1234-1234-1234-123456789def";
describe("Continuidade de comunicações após F5",()=>{it("reabre o mesmo expediente, caixa e página",()=>{const p=communicationRoute(new URLSearchParams("caixa=sign&pagina=4"),{documentId:id});expect(readCommunicationRoute(new URLSearchParams(p.toString()))).toMatchObject({documentId:id,box:"sign",offset:90,kind:null});expect(readCommunicationRoute(communicationRoute(p,{documentId:null}))).toMatchObject({documentId:null,box:"sign",offset:90});});it("preserva tipo da minuta, vínculo e endereço externo sem incluir conteúdo ou senha",()=>{const p=communicationRoute(new URLSearchParams("secao=historico"),{kind:"despacho",parentId:id});expect(readCommunicationRoute(p)).toMatchObject({kind:"despacho",parentId:id,documentId:null});expect(p.get("secao")).toBe("historico");const q=communicationRoute(p,{documentId:id,municipalityId:m});expect(readCommunicationRoute(q)).toMatchObject({documentId:id,municipalityId:m,kind:null,parentId:null});expect(q.has("body")).toBe(false);expect(q.has("password")).toBe(false);});it("rejeita identificadores e páginas inválidas",()=>{expect(readCommunicationRoute(new URLSearchParams("documento=invalid&novo=other&caixa=x&pagina=-1"))).toMatchObject({documentId:null,kind:null,box:"all",offset:0});});it("restaura pelo RPC e não reaplica redirecionamento de login no F5",()=>{const ui=readFileSync("src/pages/saas/MunicipalTiAdministration.tsx","utf8"),guard=readFileSync("src/components/platform/PermissionRoute.tsx","utf8"),ext=readFileSync("src/pages/saas/ExternalMunicipalCommunicationsPage.tsx","utf8");expect(ui).toContain('rpc<Detail>("doc_detail",{id:displayId');expect(ui).toContain("!creating&&!doc&&!routeDocument");expect(ui).toContain("Tentar abrir novamente");expect(guard).toContain('navigationType!=="POP"');expect(ext).toContain("view.documentId&&view.municipalityId");});});

it("V36 encaminha original em diálogo independente sem criar despacho",()=>{const ui=readFileSync("src/pages/saas/MunicipalTiAdministration.tsx","utf8");expect(ui).toContain('type="checkbox" className="mc-document-checkbox"');expect(ui).toContain('selectableDocs.find(d=>d.id===forwardId&&canForward(d))');expect(ui).toContain('setForwardOpen(true)');expect(ui).toContain('("doc_forward_batch",{id,recipientId,folder:"comunicacoes",ccIds:');expect(ui).not.toContain('startDoc("despacho",forwardDocument.id');expect(ui).toContain('[box,offset,query,displayId]');const sql=readFileSync("neon/migrations/20261202_zzz_communication_forwarding_v36.sql","utf8");expect(sql).toContain("ON CONFLICT(municipality_id,document_id,recipient_id) DO NOTHING");expect(sql).toContain("private.communication_forwarded_to_v36");const forward=sql.split("IF a='doc_forward' THEN")[1].split("IF a='doc_detail'")[0];expect(forward).not.toContain("UPDATE public.municipal_ti_documents");expect(forward).toContain("doc_forward',d.id::text");});

describe("Menu contextual de leitura do expediente",()=>{
 it("recolhe ao abrir e ao restaurar por F5, sem modificar o menu das outras áreas",()=>{
  const search="?documento="+id;
  expect(isCommunicationReadingRoute("/prefeitura/comunicacoes",search)).toBe(true);
  expect(isCommunicationReadingRoute("/prefeitura/comunicacoes/","?novo=despacho&vinculo="+id)).toBe(true);
  expect(isCommunicationReadingRoute("/prefeitura/comunicacoes","?novo=memorando")).toBe(false);
  expect(isCommunicationReadingRoute("/prefeitura/comunicacoes","?documento=invalido")).toBe(false);
  expect(isCommunicationReadingRoute("/dashboard",search)).toBe(false);
  expect(communicationSidebarExpanded(true,true,false)).toBe(false);
  expect(communicationSidebarExpanded(true,true,true)).toBe(true);
  expect(communicationSidebarExpanded(true,false,false)).toBe(true);
  expect(communicationSidebarExpanded(false,false,true)).toBe(false);
 });
 it("usa a mesma largura efetiva no shell e menu, sem persistir o recolhimento contextual",()=>{
  const frame=readFileSync("src/components/platform/PortalFrame.tsx","utf8");
  expect(frame).toContain('expanded={focusMode ? true : effectiveSidebarExpanded}');
  expect(frame).toContain('"--sig-sidebar-stripe-width": effectiveSidebarExpanded ? "232px" : "76px"');
  expect(frame).toContain('if (communicationReading) setMobileSidebarOpen(false)');
  expect(frame).toContain('else setReadingSidebarExpanded(false)');
  expect(frame).toContain('setReadingSidebarExpanded((current) => !current)');
  expect(frame).toContain('data-communication-reading={communicationReading ? "true" : "false"}');
 });
});
