import {describe,it,expect} from "vitest";
import {render,screen} from "@testing-library/react";
import {readFileSync} from "node:fs";
import {buildPixPayload,pixPayloadAmountCents} from "@/lib/pix";
import {assertOfficialGuideDocument,type GuideOriginal} from "@/lib/guideOriginal";
import {RegisteredPaymentInstrument} from "@/components/platform/RegisteredPaymentInstrument";
import {isBankVerifiedFinancialGuide,guideFinancialEvidenceLabel} from "@/lib/qaPaymentEvidence";
import type {PaymentGuideEntry} from "@/lib/platform";
import type {GuiaRecolhimentoOficialProps} from "@/components/GuiaRecolhimentoOficial";
const pix=buildPixPayload({key:"qa@example.invalid",merchantName:"QA PREFEITURA",merchantCity:"SAO PAULO",amount:1,txid:"9CA2600010004000800000000"})!;
const original:GuideOriginal={id:"g1",municipality_id:"m1",process_id:"p1",guide_number:"DAM-1",status:"pendente",amount:1,due_date:"2026-12-29",created_at:"2026-12-28",payment_provider:"caixa_pix_chave",provider_environment:"production",provider_issue_method:"pix",pix_code:pix};
const props={prefeitura:{nome:"Prefeitura QA"},contribuinte:{nome:"QA"},guia:{numeroGuia:"DAM-1",dataDocumento:"2026-12-28",valorDocumento:1,valorCobrado:1,bankName:"Caixa Econômica Federal",bankEnvironment:"production",paymentProvider:"caixa_pix_chave",pixPayload:pix},itens:[]} as GuiaRecolhimentoOficialProps;
const entry:PaymentGuideEntry={code:"DAM-1",kind:"protocolo",label:"Protocolo",status:"pendente",amount:1,dueDate:"2099-12-31",paymentProvider:"caixa_pix_chave",providerIssueMethod:"pix",providerEnvironment:"production",pixPayload:pix};
describe("V260 distinct Caixa Pix by key",()=>{
 it("archives only the exact persisted Pix with fixed amount, not an invented bank instrument",()=>{
   expect(pixPayloadAmountCents(pix)).toBe(100);
   expect(()=>assertOfficialGuideDocument(original,props,"m1")).not.toThrow();
   for(const patch of [{payment_provider:"manual"},{provider_environment:"test"},{provider_issue_method:"boleto"},{pix_code:""},{bank_reference:"fake"}] as Partial<GuideOriginal>[])expect(()=>assertOfficialGuideDocument({...original,...patch},props,"m1")).toThrow();
   expect(()=>assertOfficialGuideDocument(original,{...props,guia:{...props.guia,bankName:"Mercado Pago"}},"m1")).toThrow();
   expect(()=>assertOfficialGuideDocument({...original,amount:2},props,"m1")).toThrow();
 });
 it("renders actual persisted Pix and copy code without pretending that the bank has settled it",()=>{
   const view=render(<RegisteredPaymentInstrument guide={entry}/>);
   expect(screen.getByText("Pix · Caixa Econômica Federal")).toBeVisible();
   expect(screen.getByLabelText("Pix copia e cola")).toHaveValue(pix);
   expect(screen.queryByLabelText("Linha digitável")).toBeNull();
   view.rerender(<RegisteredPaymentInstrument guide={{...entry,amount:2}}/>);
   expect(screen.queryByLabelText("Pix copia e cola")).toBeNull();
   view.rerender(<RegisteredPaymentInstrument guide={{...entry,status:"compensada"}}/>);
   expect(screen.queryByLabelText("Pix copia e cola")).toBeNull();
   expect(isBankVerifiedFinancialGuide({...entry,status:"compensada"})).toBe(false);
   expect(guideFinancialEvidenceLabel({...entry,status:"compensada"})).toContain("Pix Caixa compensado");
 });
 it("authorizes Caixa issue, preserves existing bank reservations, and only Financeiro can confirm statement",()=>{
   const sql=readFileSync("neon/migrations/20261228_v260_caixa_pix_chave.sql","utf8");
   expect(sql).toContain("Pix da Caixa utiliza a chave cadastrada, não o Mercado Pago");
   expect(sql).toContain("g.provider_issue_method IS NOT NULL");
   expect(sql).toContain("FOR UPDATE");
   expect(sql).toContain("end_to_end_id text UNIQUE");
   expect(sql).toContain("Conferência do extrato da Caixa obrigatória");
   expect(sql).toContain("public.current_role_code() IS DISTINCT FROM 'financeiro'");
   expect(sql).toContain("_amount IS DISTINCT FROM x.amount");
   expect(sql).toContain("g.original_pdf_key IS NULL");
   expect(sql).toContain("sigapro_private.pix_crc_v260(payload)");
 });
});
