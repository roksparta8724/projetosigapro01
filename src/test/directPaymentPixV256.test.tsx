import {describe,it,expect,vi} from "vitest";
import {render,screen,fireEvent,act} from "@testing-library/react";
import {readFileSync} from "node:fs";
import {RealBoletoPayerDialog} from "@/components/platform/RealBoletoPayerDialog";
import {buildProductionBoletoPayer,buildProductionPixPayer} from "../../server/mercadopago-payer";
import type {StoredGuide} from "../../server/guide-persistence";

const guide:StoredGuide={id:"qa",municipality_id:"qa",process_id:"qa",guide_number:"DAM-QA",amount:1,status:"pending",created_at:"2026-12-28",paid:false,due_date:"2026-12-29",owner_name_snapshot:"Titular QA",owner_document_snapshot:"52998224725"};
const contact={email:"qa@example.invalid"};
describe("V256 real payment journey",()=>{
 it("uses only canonical identity and email in Pix",()=>{
   expect(buildProductionPixPayer(guide,{...contact,identification:{number:"11111111111"},street_name:"ignored"})).toEqual({email:contact.email,first_name:"Titular",last_name:"QA",identification:{type:"CPF",number:"52998224725"}});
   expect(()=>buildProductionPixPayer(guide,{email:"bad"})).toThrow(/e-mail/);
   expect(()=>buildProductionPixPayer({...guide,owner_document_snapshot:"11111111111"},contact)).toThrow(/CPF/);
   expect(()=>buildProductionBoletoPayer(guide,contact)).toThrow(/CEP/);
 });
 it("only requests or edits email for Pix, with explicit confirmation",async()=>{
   const onConfirm=vi.fn(async()=>{});
   render(<RealBoletoPayerDialog open guideCode="DAM-QA" amount={1} method="pix" payerName="Titular QA" busy={false} initialValues={contact} onConfirm={onConfirm} onOpenChange={()=>{}}/>);
   expect(screen.getByText(contact.email)).toBeVisible();
   expect(screen.queryByLabelText("CEP")).toBeNull();
   expect(onConfirm).not.toHaveBeenCalled();
   fireEvent.click(screen.getByRole("button",{name:"Editar"}));
   expect(screen.getByLabelText("E-mail do pagador")).toHaveValue(contact.email);
   expect(screen.queryByLabelText("CEP")).toBeNull();
   fireEvent.change(screen.getByLabelText("E-mail do pagador"),{target:{value:""}});
   expect(screen.getByRole("button",{name:"Confirmar emissão bancária"})).toBeDisabled();
   fireEvent.change(screen.getByLabelText("E-mail do pagador"),{target:{value:contact.email}});
   await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Confirmar emissão bancária"})));
   expect(onConfirm).toHaveBeenCalledTimes(1);
   expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining(contact));
 });
 it("keeps correspondence required for boleto",()=>{
   const onConfirm=vi.fn(async()=>{});
   render(<RealBoletoPayerDialog open guideCode="DAM-QA" method="boleto" payerName="Titular QA" busy={false} initialValues={contact} onConfirm={onConfirm} onOpenChange={()=>{}}/>);
   expect(screen.getByLabelText("CEP")).toBeVisible();
   expect(screen.getByRole("button",{name:"Confirmar emissão bancária"})).toBeDisabled();
   expect(onConfirm).not.toHaveBeenCalled();
 });
 it("opens the payment choice rather than silently creating a bill",()=>{
   const page=readFileSync("src/pages/saas/ExternalPaymentsPage.tsx","utf8");
   const button=page.slice(page.indexOf('data-payment-primary-action="true"'),page.indexOf('data-payment-primary-action="true"')+720);
   expect(button).toContain('showView("guias",key)');
   expect(button).toContain("Pagar guia");
   expect(button).not.toContain("ensureMercadoPagoGuideCharge");
   expect(page).toContain("collectionConfig.bank_ready===true");
   expect(page).toContain("Prévia (não pagável)");
   const server=readFileSync("server/mercadopago.ts","utf8");
   expect(server).toContain("bind_payment_guide_payer_v251");
   expect(server).toContain("paymentMethod:method,email:payer.email");
 });
});
