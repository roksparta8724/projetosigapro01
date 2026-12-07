import {describe,it,expect,vi} from "vitest";
import {render,screen,fireEvent} from "@testing-library/react";
import {InternalSectionNav} from "@/components/platform/PageLayout";
import {MunicipalRecordRegistry,RegistryStatus} from "@/components/platform/MunicipalRecordRegistry";
const items=Array.from({length:7},(_,i)=>({value:"s"+i,label:"Seção "+i,helper:"Descrição "+i}));
describe("V129 navegação e registros",()=>{
 it("preserva as opções e envia seleção válida no controle compacto",()=>{const change=vi.fn();render(<InternalSectionNav items={items} value="s2" onChange={change}/>);const select=screen.getByLabelText("Selecionar seção");expect(select).toHaveValue("s2");expect(select.querySelectorAll("option")).toHaveLength(7);fireEvent.change(select,{target:{value:"s5"}});expect(change).toHaveBeenCalledWith("s5");});
 it("não oferece seleção móvel duplicada em uma navegação curta",()=>{render(<InternalSectionNav items={items.slice(0,3)} value="s0" onChange={()=>{}}/>);expect(screen.queryByLabelText("Selecionar seção")).toBeNull();});
 it("mantém seleção desabilitada durante operações",()=>{render(<InternalSectionNav items={items} value="s2" disabled onChange={()=>{}}/>);expect(screen.getByLabelText("Selecionar seção")).toBeDisabled();});
 it("não confunde falha de consulta com ausência de registros",()=>{render(<MunicipalRecordRegistry label="Fila" numberHeading="Número" subjectHeading="Assunto" rows={[]} notice="Consulta não confirmada." emptyMessage="Nenhum registro"/>);expect(screen.getByText("Consulta não confirmada.")).toBeVisible();expect(screen.queryByText("Nenhum registro")).toBeNull();});
 it("distingue licenças emitidas, vencidas e suspensas",()=>{render(<><RegistryStatus value="emitido" label="Emitido"/><RegistryStatus value="vencido" label="Vencido"/><RegistryStatus value="suspenso" label="Suspenso"/></>);expect(screen.getByText("Emitido").parentElement).toHaveAttribute("data-tone","success");expect(screen.getByText("Vencido").parentElement).toHaveAttribute("data-tone","danger");expect(screen.getByText("Suspenso").parentElement).toHaveAttribute("data-tone","attention");});
});
