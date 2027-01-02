// @vitest-environment jsdom
import {describe,expect,it,vi} from "vitest";
import {render,screen,fireEvent} from "@testing-library/react";
import {readFileSync} from "node:fs";
import {
 MunicipalRecordRegistry,RegistryOpenButton,RegistryStatus,
} from "@/components/platform/MunicipalRecordRegistry";

describe("V231 — listas municipais compartilhadas",()=>{
 it.each([
  ["registrado","success"],["vigente","success"],["emitido","success"],
  ["crf","attention"],["aprovado","attention"],["deferido","attention"],
  ["processamento","active"],["projeto","active"],["saneamento","active"],
  ["cassado","danger"],["indeferido","danger"],["comprovante_recusado","danger"],
  ["rascunho","neutral"],
 ])("exibe situação %s com semântica %s", (value,tone)=>{
  const {container}=render(<RegistryStatus value={value} label={value}/>);
  expect(container.querySelector(".sig-registry-status")).toHaveAttribute("data-tone",tone);
  expect(screen.getByText(value)).toBeInTheDocument();
 });
 it("mantém protocolo, marcadores, dados, status e ações na mesma linha sem mudar permissão",()=>{
  const onOpen=vi.fn();
  render(<MunicipalRecordRegistry
   label="Fila municipal" numberHeading="Protocolo" subjectHeading="Requerente"
   typeHeading="Modalidade" showMarkers
   emptyMessage="Nenhum expediente encontrado"
   rows={[{
    id:"case-1",
    markers:<span title="Marcador individual">Marcador</span>,
    number:<span>PM-2026-00006</span>,
    subject:<strong>Núcleo fictício</strong>,
    documentType:"REURB-S",
    status:<RegistryStatus value="registrado" label="Registrado"/>,
    movement:"16/12/2026",
    actions:<RegistryOpenButton onClick={onOpen} recordLabel="PM-2026-00006"/>,
   }]}
  />);
  const table=screen.getByRole("table",{name:"Fila municipal"});
  expect(table).toHaveAttribute("data-markers","true");
  expect(screen.getByText("PM-2026-00006")).toBeInTheDocument();
  expect(screen.getByText("Marcador")).toBeInTheDocument();
  expect(screen.getByText("REURB-S")).toBeInTheDocument();
  expect(screen.getByText("Registrado")).toBeInTheDocument();
  const open=screen.getByRole("button",{name:"Abrir"});
  expect(open).toHaveAttribute("title","Abrir PM-2026-00006");
  expect(open).toHaveAttribute("aria-description","Protocolo PM-2026-00006");
  fireEvent.click(open);
  expect(onOpen).toHaveBeenCalledOnce();
 });
 it("evita inventar marcador na consulta sem permissão e mantém a fila vazia explícita",()=>{
  const {container}=render(<MunicipalRecordRegistry
   label="Consulta externa" numberHeading="Protocolo" subjectHeading="Serviço"
   showMarkers={false} emptyMessage="Nenhum expediente autorizado."
   rows={[]}/>);
  expect(container.querySelector(".sig-municipal-marker-col")).toBeNull();
  expect(screen.getByText("Nenhum expediente autorizado.")).toBeInTheDocument();
 });
 it("REURB usa protocolo clicável e indicador comum com guarda de consulta",()=>{
  const source=readFileSync("src/pages/saas/MunicipalReurbPage.tsx","utf8");
  expect(source).toContain('number:<button type="button" className="sig-municipal-number-link"');
  expect(source).toContain("disabled={blocked||!!list.error||list.loading}");
  expect(source).toContain("status:<RegistryStatus value={r.phase}");
  expect(source).toContain('showMarkers={!!ctx&&["habitacao","protocolo","financeiro"].includes(ctx.mode)}');
  expect(source).toContain("<CaseWorkspaceFollowMenu");
 });
 it("estende a visualização responsiva sem quebrar o limite de marcadores",()=>{
  const css=readFileSync("src/components/platform/municipal-record-registry.css","utf8");
  expect(css).toContain("@container municipal-registry (max-width:840px)");
  expect(css).toContain("flex-wrap:nowrap!important");
  const component=readFileSync("src/pages/saas/ExpedientMarkers.tsx","utf8");
  expect(component).toContain("canOfficial?[0,1,2,3]:[1,2,3]");
 });
});
