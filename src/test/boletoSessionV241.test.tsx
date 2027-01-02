import {act,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {RealBoletoPayerDialog} from "@/components/platform/RealBoletoPayerDialog";
import {ensureMercadoPagoGuideCharge,readBoletoPayerContext} from "@/lib/mercadoPagoGuide";
const getSession=vi.hoisted(()=>vi.fn());
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{auth:{getSession},rpc}}));
afterEach(()=>{vi.unstubAllGlobals();getSession.mockReset();rpc.mockReset();});
const input={municipalityId:"city",guideCode:"G1",amount:17};
it.each([null,{access_token:"  "},{}])("não transmite dados sem sessão válida",async session=>{
 const request=vi.fn();vi.stubGlobal("fetch",request);
 getSession.mockResolvedValue({data:{session}});
 await expect(ensureMercadoPagoGuideCharge(input)).rejects.toThrow("Sessão");
 expect(request).not.toHaveBeenCalled();
});
it("não transmite o formulário se a sessão falhar ou faltar a prefeitura",async()=>{
 const request=vi.fn();vi.stubGlobal("fetch",request);
 getSession.mockRejectedValue(Error("offline"));
 await expect(ensureMercadoPagoGuideCharge(input)).rejects.toThrow("Sessão");
 await expect(ensureMercadoPagoGuideCharge({...input,municipalityId:""})).rejects.toThrow("prefeitura");
 expect(request).not.toHaveBeenCalled();
});
it("bloqueia submissões simultâneas e limpa o pagador na troca da guia",async()=>{
 let finish!:()=>void;
 const onConfirm=vi.fn(()=>new Promise<void>(r=>{finish=r;}));
 const dialog=(code:string)=><RealBoletoPayerDialog open onOpenChange={()=>{}} guideCode={code} method="pix" payerName="QA" busy={false} onConfirm={onConfirm}/>;
 const view=render(dialog("G1"));
 const email=screen.getByLabelText("E-mail do pagador");
 fireEvent.change(email,{target:{value:"qa@example.org"}});
 const form=email.closest("form")!;
 fireEvent.submit(form);fireEvent.submit(form);
 expect(onConfirm).toHaveBeenCalledTimes(1);
 await act(async()=>finish());
 view.rerender(dialog("G2"));
 expect(screen.getByLabelText("E-mail do pagador")).toHaveValue("");
});

it("não solicita dados pessoais quando a Prefeitura não tem arrecadação ativa", async()=>{
 rpc.mockResolvedValue({data:{payerName:"Titular QA",contact:{email:"qa@example.org"},bankReady:false}});
 await expect(readBoletoPayerContext("city","G1")).rejects.toThrow("A Prefeitura ainda não habilitou");
 rpc.mockResolvedValue({data:{payerName:"Titular QA",payerDocument:"52998224725",contact:{email:"qa@example.org"},bankReady:true}});
 expect(await readBoletoPayerContext("city","G1")).toEqual({payerName:"Titular QA",contact:{email:"qa@example.org"}});
});
