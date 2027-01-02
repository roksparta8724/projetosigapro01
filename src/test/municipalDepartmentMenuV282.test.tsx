// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/lib/platform";
import type { MunicipalStaffAssignment } from "@/lib/municipalStaffAssignments";
const {read,preload}=vi.hoisted(()=>({read:vi.fn(),preload:vi.fn(async()=>undefined)}));
vi.mock("@/integrations/backend/platform",()=>({listRemoteMunicipalStaffAssignments:read}));
vi.mock("@/lib/loginLandingAccess",()=>({preloadLoginLanding:preload}));
import {useMunicipalDepartmentMenu} from "@/hooks/useMunicipalDepartmentMenu";

const account=(id="profile-a",municipalityId="municipality-a"):SessionUser=>({
  id,municipalityId,name:"Servidor",email:"servidor@example.invalid",title:"Fiscal",role:"fiscal",accessLevel:2,accountStatus:"active",department:"Fiscalização",
});
const assignment=(id:string,profileId="profile-a",municipalityId="municipality-a",isActive=true):MunicipalStaffAssignment=>({
  id, profileId, municipalityId, isActive, departmentId:id,departmentName:id,departmentCode:"FISC",role:"fiscal",isCurrent:false,
});
beforeEach(()=>{read.mockReset();preload.mockClear();});
afterEach(cleanup);
describe("V282 — pré-carregamento das lotações na sessão",()=>{
  it("consulta antes da abertura e filtra exclusivamente vínculos ativos da própria conta e prefeitura",async()=>{
    read.mockResolvedValue([assignment("Fiscalização"),assignment("Outra conta","profile-b"),assignment("Outra prefeitura","profile-a","municipality-b"),assignment("Revogado","profile-a","municipality-a",false)]);
    const {result,rerender}=renderHook(({session})=>useMunicipalDepartmentMenu(session,true),{initialProps:{session:account()}});
    expect(read).toHaveBeenCalledTimes(1);
    await waitFor(()=>expect(result.current.status).toBe("ready"));
    expect(result.current.rows.map(x=>x.id)).toEqual(["Fiscalização"]);
    expect(preload).toHaveBeenCalledTimes(1);
    rerender({session:{...account()}});
    expect(read).toHaveBeenCalledTimes(1);
  });
  it("ignora respostas atrasadas de outra conta e não consulta sem identidade confirmada",async()=>{
    let finish:(value:MunicipalStaffAssignment[])=>void=()=>{};
    read.mockImplementationOnce(()=>new Promise<MunicipalStaffAssignment[]>(resolve=>{finish=resolve;}));
    read.mockResolvedValueOnce([assignment("Protocolo","profile-b","municipality-b")]);
    const {result,rerender}=renderHook(({session,authenticated})=>useMunicipalDepartmentMenu(session,authenticated),{initialProps:{session:account(),authenticated:true}});
    expect(result.current.status).toBe("loading");
    rerender({session:account("profile-b","municipality-b"),authenticated:true});
    await waitFor(()=>expect(result.current.rows.map(row=>row.id)).toEqual(["Protocolo"]));
    await act(async()=>{finish([assignment("Fiscalização")]);});
    expect(result.current.rows.map(row=>row.id)).toEqual(["Protocolo"]);
    rerender({session:account("profile-b","municipality-b"),authenticated:false});
    expect(result.current).toEqual({rows:[],status:"idle"});
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("retira opções antigas diante de erro de revalidação",async()=>{
    read.mockResolvedValueOnce([assignment("Fiscalização")]).mockRejectedValueOnce(new Error("offline"));
    const {result}=renderHook(()=>useMunicipalDepartmentMenu(account(),true));
    await waitFor(()=>expect(result.current.status).toBe("ready"));
    act(()=>window.dispatchEvent(new CustomEvent("sigapro:municipal-organogram-updated",{detail:{municipalityId:"municipality-a"}})));
    await waitFor(()=>expect(result.current).toEqual({rows:[],status:"error"}));
  });
});
