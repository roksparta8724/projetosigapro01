import {describe,it,expect,vi} from "vitest";
import {isTransientLoginTransport,retryLoginTransport,safeLoginError} from "@/lib/loginTransport";
import {readFileSync} from "node:fs";
describe("Login resiliente — SIGAPRO",()=>{
 const wait=()=>Promise.resolve();
 it("repete uma única vez um AbortError lançado, sem requisições concorrentes",async()=>{
  let inFlight=0,max=0;const operation=vi.fn(async()=>{inFlight++;max=Math.max(max,inFlight);try{if(operation.mock.calls.length===1)throw new DOMException("signal is aborted without reason","AbortError");return {error:null,user:{id:"current"}};}finally{inFlight--;}});
  const result=await retryLoginTransport(operation,r=>r.error,wait);
  expect(result.user.id).toBe("current");expect(operation).toHaveBeenCalledTimes(2);expect(max).toBe(1);
 });
 it("recupera cancelamento devolvido pelo adaptador",async()=>{const op=vi.fn<()=>Promise<{error:{message:string}|null}>>().mockResolvedValueOnce({error:{message:"signal is aborted without reason"}}).mockResolvedValueOnce({error:null});expect(await retryLoginTransport(op,r=>r.error,wait)).toEqual({error:null});expect(op).toHaveBeenCalledTimes(2);});
 it("não repete senha incorreta nem bloqueio",async()=>{for(const error of [{message:"Invalid email or password"},{message:"Account blocked"},{message:"Too many requests"}]){const op=vi.fn<()=>Promise<{error:{message:string}}>>().mockResolvedValue({error});expect((await retryLoginTransport(op,r=>r.error,wait)).error).toBe(error);expect(op).toHaveBeenCalledTimes(1);}});
 it("não entra em ciclo de tentativas",async()=>{const op=vi.fn().mockRejectedValue(new DOMException("Aborted","AbortError"));await expect(retryLoginTransport(op,()=>null,wait)).rejects.toThrow();expect(op).toHaveBeenCalledTimes(2);});
 it("traduz a mensagem do print sem confundir com senha incorreta",()=>{expect(isTransientLoginTransport({message:"signal is aborted without reason"})).toBe(true);expect(safeLoginError("signal is aborted without reason")).toContain("conexão");expect(safeLoginError("Invalid email or password")).toBe("E-mail ou senha incorretos.");});
 it("mantém a validação de identidade e impede clique duplicado",()=>{const code=readFileSync("src/hooks/useAppBootstrap.tsx","utf8");const page=readFileSync("src/pages/saas/AcessoPage.tsx","utf8");expect(code).toContain("isNeonBackend && hadPreviousIdentity");expect(code).toContain("normalizeEmail(data.user.email) !== normalized");expect(code).toContain('String(ctx?.auth_subject || "").trim() !== userId');expect(page).toContain("if (submittingRef.current) return");expect(page).toContain("verifyLoginLandingAccess");});
});