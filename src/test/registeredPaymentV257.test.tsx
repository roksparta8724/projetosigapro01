import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,describe,it,expect,vi} from "vitest";
import {readFileSync} from "node:fs";
import {formatPreProtocolReference,formatPendingGuideReference,officialBankTicketUrl} from "@/lib/paymentReferenceDisplay";
import {RegisteredPaymentInstrument} from "@/components/platform/RegisteredPaymentInstrument";
import {RealBoletoPayerDialog} from "@/components/platform/RealBoletoPayerDialog";
import {buildPixPayload} from "@/lib/pix";
import {barcodeFromDigitableLine} from "@/lib/bankCodes";
import {getPaymentGuideDisplayReference,type PaymentGuideEntry} from "@/lib/platform";
const ref="PRE-PM-20261227-ABCDEF12";
const line="23793388096060157364540663333335168400000300000";
const base:PaymentGuideEntry={code:"DAM-"+ref,kind:"protocolo",label:"Protocolo QA",amount:1,status:"pendente",dueDate:"2099-12-31",paymentProvider:"mercado_pago",providerEnvironment:"production",bankReference:"ORD-QA",bankPaymentId:"PAY-QA"};
const pix=buildPixPayload({key:"qa@example.invalid",merchantName:"TESTE",merchantCity:"TESTE",amount:1,txid:"QA257"})!;
afterEach(()=>vi.unstubAllGlobals());
describe("V257 checkout and original bank instrument",()=>{
 it("formats only presentation, never rewriting official identifiers",()=>{
   expect(formatPreProtocolReference(ref)).toBe("ABCDEF12/2026");
   expect(formatPendingGuideReference("DAM-"+ref)).toBe("DAM ABCDEF12/2026");
   expect(formatPreProtocolReference("PM-2026-00001")).toBe("PM-2026-00001");
   expect(formatPendingGuideReference("DAM-0001")).toBe("DAM-0001");
 });
 it("uses the short stable numeric alias without replacing the bank or official reference",()=>{
   expect(formatPreProtocolReference(ref,"00002/2026")).toBe("00002/2026");
   expect(getPaymentGuideDisplayReference({isOfficial:false,preProtocolDisplayNumber:"00002/2026"},base)).toBe("DAM 00002/2026");
   expect(getPaymentGuideDisplayReference({isOfficial:true,preProtocolDisplayNumber:"00002/2026"},{...base,officialProcessReference:"PM-2026-00010"})).toBe("DAM 00002/2026");
   expect(base.code).toBe("DAM-"+ref);
 });
 it("only accepts the verified provider's HTTPS ticket route",()=>{
   expect(officialBankTicketUrl("https://www.mercadopago.com.br/payments/123/ticket?hash=qa")).toContain("/payments/123/ticket");
   for(const url of ["https://mercadopago.com.br.evil.example/payments/123/ticket","http://mercadopago.com.br/payments/123/ticket","https://evil.example/payments/123/ticket","https://mercadopago.com.br@evil.example/payments/123/ticket","https://mercadopago.com.br/redirect?url=evil"])expect(officialBankTicketUrl(url)).toBeNull();
 });
 it("renders the verified Pix and hides a paid or unmatched charge",()=>{
   const view=render(<RegisteredPaymentInstrument guide={{...base,providerIssueMethod:"pix",pixPayload:pix}}/>);
   expect(screen.getByLabelText("Pix copia e cola")).toHaveValue(pix);
   expect(screen.getByLabelText("QR Code Pix oficial")).toBeVisible();
   view.rerender(<RegisteredPaymentInstrument guide={{...base,providerIssueMethod:"pix",pixPayload:pix,amount:2}}/>);
   expect(screen.queryByLabelText("Pix copia e cola")).toBeNull();
   view.rerender(<RegisteredPaymentInstrument guide={{...base,providerIssueMethod:"pix",pixPayload:pix,status:"compensada"}}/>);
   expect(screen.queryByLabelText("Pix copia e cola")).toBeNull();
 });
 it("renders a registered bank line, never a fake Pix for boleto",()=>{
   render(<RegisteredPaymentInstrument guide={{...base,providerIssueMethod:"boleto",barcode:barcodeFromDigitableLine(line),digitableLine:line,ticketUrl:"https://www.mercadopago.com.br/payments/123/ticket"}}/>);
   expect(screen.getByLabelText("Linha digitável")).toHaveValue(line);
   expect(screen.getByRole("link",{name:"Boleto original do banco"})).toHaveAttribute("href","https://www.mercadopago.com.br/payments/123/ticket");
   expect(screen.queryByLabelText("Pix copia e cola")).toBeNull();
 });
 it("pre-fills the postal data only after an explicit CEP lookup",async()=>{
   const fetch=vi.fn(async()=>({ok:true,json:async()=>({logradouro:"Rua QA",bairro:"Centro",localidade:"Cidade QA",uf:"SP"})}));
   vi.stubGlobal("fetch",fetch);
   const onConfirm=vi.fn(async()=>{});
   render(<RealBoletoPayerDialog open guideCode="DAM-QA" method="boleto" payerName="Titular QA" busy={false} initialValues={{email:"qa@example.invalid"}} onOpenChange={()=>{}} onConfirm={onConfirm}/>);
   fireEvent.change(screen.getByLabelText("CEP"),{target:{value:"12345678"}});
   expect(fetch).not.toHaveBeenCalled();
   await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Buscar CEP"})));
   await waitFor(()=>expect(screen.getByLabelText("Rua ou avenida")).toHaveValue("Rua QA"));
   expect(screen.getByLabelText("Bairro")).toHaveValue("Centro");
   expect(screen.getByLabelText("Cidade")).toHaveValue("Cidade QA");
   expect(screen.getByLabelText("UF")).toHaveValue("SP");
   expect(screen.getByLabelText("Número")).toHaveValue("");
   expect(screen.getByRole("button",{name:"Confirmar emissão bancária"})).toBeDisabled();
   fireEvent.change(screen.getByLabelText("Número"),{target:{value:"10"}});
   expect(onConfirm).not.toHaveBeenCalled();
   await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Confirmar emissão bancária"})));
   expect(onConfirm).toHaveBeenCalledTimes(1);
 });
 it("keeps the old HTTP RPC contract and internally delegates Pix",()=>{
   const server=readFileSync("server/mercadopago.ts","utf8");
   expect(server).toContain('callDataApiRpc<typeof stored>(req,"bind_payment_guide_payer_v251"');
   expect(server).not.toContain('callDataApiRpc<typeof stored>(req,"bind_payment_guide_pix_payer_v256"');
   const migration=readFileSync("neon/migrations/20261228_v257_stable_payer_entry.sql","utf8");
   expect(migration).toContain("RETURN public.bind_payment_guide_pix_payer_v256");
   expect(migration).toContain("public.get_payment_guide_payer_v251");
 });
});
