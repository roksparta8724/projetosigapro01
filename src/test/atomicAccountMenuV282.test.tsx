// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { readFileSync } from "node:fs";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useAtomicAccountMenu, type AccountMenuViewport } from "@/hooks/useAtomicAccountMenu";
import { boundedMunicipalMenuRead } from "@/lib/municipalMenuReadTimeout";

type Props = { scope?: string; viewport?: AccountMenuViewport; departments?: string[]; leadership?: string[] };
function Fixture({scope="account-a", viewport="desktop", departments, leadership}:Props) {
  const [dock,setDock]=useState<HTMLDivElement|null>(null);
  const content={departments,leadership};
  const menu=useAtomicAccountMenu(scope,viewport,Boolean(dock&&departments&&leadership),content,JSON.stringify(content));
  return <div ref={setDock} data-testid="dock">
    <button>Outro controle</button>
    {(["desktop","mobile"] as const).map(target=><DropdownMenu key={target} modal={false} open={menu.open(target)} onOpenChange={open=>menu.change(target,open)}>
      <DropdownMenuTrigger data-account-menu-trigger={target} aria-busy={menu.pending(target)||undefined}>Conta {target}</DropdownMenuTrigger>
      <DropdownMenuContent portalContainer={dock}>
        <DropdownMenuItem>Meu perfil</DropdownMenuItem>
        {menu.content?.leadership?.map(name=><DropdownMenuItem key={name}>{name}</DropdownMenuItem>)}
        {menu.content?.departments?.map(name=><DropdownMenuItem key={name}>{name}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>)}
  </div>;
}
const open = (viewport:AccountMenuViewport="desktop")=>fireEvent.keyDown(screen.getByRole("button",{name:"Conta "+viewport}),{key:"ArrowDown"});
afterEach(()=>{cleanup();vi.useRealTimers();});
describe("V282 — abertura integral e autorizada do seletor de lotações",()=>{
  it.each(["desktop","mobile"] as const)("abre o menu %s uma única vez, com todas as seções na primeira renderização",viewport=>{
    const {rerender}=render(<Fixture viewport={viewport}/>);
    open(viewport);
    expect(screen.getByRole("button",{name:"Conta "+viewport})).toHaveAttribute("aria-busy","true");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    rerender(<Fixture viewport={viewport} departments={["Fiscalização","Urbanismo"]}/>);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    rerender(<Fixture viewport={viewport} departments={["Fiscalização","Urbanismo"]} leadership={["Diretoria"]}/>);
    const menu=screen.getByRole("menu");
    expect(screen.getByTestId("dock")).toContainElement(menu);
    for(const name of ["Meu perfil","Diretoria","Fiscalização","Urbanismo"]) expect(within(menu).getByRole("menuitem",{name})).toBeVisible();
    expect(screen.getByRole("button",{name:"Conta "+viewport})).not.toHaveAttribute("aria-busy");
  });
  it("abre imediatamente quando as leituras já terminaram e não remonta com resultados iguais",()=>{
    const {rerender}=render(<Fixture departments={["Fiscalização"]} leadership={[]}/>);
    open();
    const menu=screen.getByRole("menu");
    rerender(<Fixture departments={["Fiscalização"]} leadership={[]}/>);
    expect(screen.getByRole("menu")).toBe(menu);
  });
  it("fecha o snapshot se houver mudança em autorizações, sem expor a versão anterior",()=>{
    const {rerender}=render(<Fixture departments={["Fiscalização","Urbanismo"]} leadership={[]}/>);
    open();
    rerender(<Fixture departments={["Urbanismo"]} leadership={[]}/>);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    open();
    expect(screen.getByRole("menuitem",{name:"Urbanismo"})).toBeVisible();
    expect(screen.queryByRole("menuitem",{name:"Fiscalização"})).not.toBeInTheDocument();
  });
  it("descarta uma abertura pendente quando muda a identidade ou o tamanho da tela",()=>{
    const {rerender}=render(<Fixture/>);
    open();
    rerender(<Fixture scope="account-b" departments={["Protocolo"]} leadership={[]}/>);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    open();
    rerender(<Fixture scope="account-b" viewport="mobile" departments={["Protocolo"]} leadership={[]}/>);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    open("mobile");
    expect(screen.getByRole("menuitem",{name:"Protocolo"})).toBeVisible();
  });
  it.each(["escape","outside"])("cancela a abertura pendente por %s",cancel=>{
    const {rerender}=render(<Fixture/>);
    open();
    if(cancel==="escape") fireEvent.keyDown(document,{key:"Escape"});
    else fireEvent.pointerDown(screen.getByRole("button",{name:"Outro controle"}));
    rerender(<Fixture departments={["Fiscalização"]} leadership={[]}/>);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
  it("não perpetua carregamento quando a consulta fica sem resposta",async()=>{
    vi.useFakeTimers();
    const slow=new Promise<string>(()=>{});
    const rejected=expect(boundedMunicipalMenuRead(slow,100)).rejects.toThrow("tempo limite");
    await act(async()=>{await vi.advanceTimersByTimeAsync(100);});
    await rejected;
    await expect(boundedMunicipalMenuRead(Promise.resolve("ok"))).resolves.toBe("ok");
  });
  it("liga os dois menus reais à leitura persistente e não inicia outra leitura dentro do seletor",()=>{
    const frame=readFileSync("src/components/platform/PortalFrame.tsx","utf8");
    const switcher=readFileSync("src/components/platform/MunicipalDepartmentSwitcher.tsx","utf8");
    const preload=readFileSync("src/hooks/useMunicipalDepartmentMenu.ts","utf8");
    expect(frame).toContain("useMunicipalDepartmentMenu(session, accountIdentityConfirmed)");
    expect(frame).toContain('accountMenu.open("mobile")');
    expect(frame).toContain('accountMenu.open("desktop")');
    expect(frame).toContain('ownLeadershipLive.status !== "loading" && departmentMenuLive.status !== "loading"');
    expect(switcher).not.toContain("useEffect(");
    expect(preload).toContain("getMunicipalAssignmentForAccount(all, session.id, municipalityId)");
    expect(preload).toContain('if (resource.error) return {rows:[],status:"error"}');
  });
});
