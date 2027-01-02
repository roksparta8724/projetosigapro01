import {expect,it,vi} from "vitest";
import {refreshAfterBankConfirmation} from "@/lib/guideRefresh";
import {readFileSync} from "node:fs";

it("preserva a confirmação sem repetir operações se a atualização falhar", async()=>{
 const refresh=vi.fn().mockRejectedValue(new Error("falha de leitura"));
 const message=await refreshAfterBankConfirmation(refresh,"Compensação confirmada.");
 expect(message).toMatch(/^Compensação confirmada\..*sem emitir outra cobrança/);
 expect(refresh).toHaveBeenCalledTimes(1);
});
it("mantém o aviso original após a atualização",async()=>{
 const msg="Compensado. NÃO PAGAR.";
 expect(await refreshAfterBankConfirmation(async()=>{},msg)).toBe(msg);
});
it("preserva a mensagem da conciliação em vez de voltar ao aviso de emissão",()=>{
 const page=readFileSync("src/pages/saas/ExternalPaymentsPage.tsx","utf8");
 const action=page.slice(page.indexOf("const opened = await openExternalGuide(process,guide,pixWindow)"));
 expect(action.slice(0,action.indexOf("} else {"))).not.toContain("setGuideActionStatus(");
});
