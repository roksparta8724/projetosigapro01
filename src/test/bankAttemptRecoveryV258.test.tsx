import {describe,it,expect,vi,afterEach} from "vitest";
import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {readFileSync} from "node:fs";
import {bankFailureCodes,describeBankFailure,verifiedTerminalFailure,signFailedAttempt} from "../../server/bank-attempt-recovery";
import type {StoredGuide} from "../../server/guide-persistence";
import {RealBoletoPayerDialog} from "@/components/platform/RealBoletoPayerDialog";
import {parsePropertyStreet,findPropertyStreetCep} from "@/lib/billingPropertyAddress";
const guide:StoredGuide={id:"guide1",municipality_id:"municipality1",process_id:"process1",guide_number:"DAM-TEST",amount:1,created_at:"2026-12-27",due_date:"2026-12-29",status:"pendente",paid:false,provider_issue_method:"pix",provider_issue_reserved_at:"2026-12-28T10:00:00+00:00",provider_attempt_generation:0};
const order={id:"ORD0123456789",external_reference:guide.guide_number,total_amount:"1.00",status:"failed",status_detail:"processing_error",transactions:{payments:[{id:"PAY0123456789",amount:"1.00",status:"failed",status_detail:"processing_error",payment_method:{id:"pix",type:"bank_transfer"}}]}};
const cep=[{cep:"13230-000",logradouro:"Rua Exemplo",bairro:"Centro",localidade:"Campo Limpo Paulista",uf:"SP"}];
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe("V258 conservative bank recovery",()=>{
 it("confirms only the precise failed bank order without any active instrument",()=>{
  expect(verifiedTerminalFailure(order,guide)).toMatchObject({orderId:order.id,status:"failed",detail:"processing_error"});
  for(const patch of [{external_reference:"other"},{total_amount:"2.00"},{status:"action_required"},{id:""}])expect(verifiedTerminalFailure({...order,...patch},guide)).toBeNull();
  for(const payment of [{...order.transactions.payments[0],status:"processed"},{...order.transactions.payments[0],payment_method:{id:"pix",type:"bank_transfer",qr_code:"some-code"}},{...order.transactions.payments[0],paid_amount:"1.00"},{...order.transactions.payments[0],payment_method:{id:"boleto",type:"ticket"}}])expect(verifiedTerminalFailure({...order,transactions:{payments:[payment]}},guide)).toBeNull();
 });
 it("extracts nested codes, not private messages, and signs exact reservation",()=>{
  const codes=bankFailureCodes({errors:[{code:"failed",message:"email foo@private.invalid",details:[{code:"processing_error"}]}],transactions:order.transactions});
  expect(codes).toEqual(["processing_error"]);expect(describeBankFailure(codes)).not.toContain("private.invalid");
  vi.stubEnv("SIGAPRO_BANK_CHARGE_SIGNING_SECRET","a".repeat(64));
  const proof=signFailedAttempt(guide,verifiedTerminalFailure(order,guide)!);
  expect(proof).toMatchObject({generation:"0",method:"pix",reservedAt:guide.provider_issue_reserved_at,orderId:order.id});
  expect(proof.mac).toMatch(/^[a-f0-9]{64}$/);
  expect(signFailedAttempt({...guide,provider_attempt_generation:1},verifiedTerminalFailure(order,guide)!).mac).not.toBe(proof.mac);
 });
 it("release requires signed terminal evidence and preserves previous generation key",()=>{
  const sql=readFileSync("neon/migrations/20261228_v258_failed_bank_attempt_recovery.sql","utf8");
  expect(sql).toContain("sigapro-failed-attempt-v258");expect(sql).toContain("expected IS DISTINCT FROM _proof->>'mac'");
  expect(sql).toContain("INSERT INTO sigapro_private.bank_attempt_recovery_v258");expect(sql).toContain("provider_attempt_generation=g.provider_attempt_generation+1");
  expect(sql).toContain("g.bank_reference IS NOT NULL");expect(sql).toContain("FOR UPDATE");
  const server=readFileSync("server/mercadopago.ts","utf8");
  expect(server).toContain('generation>0?"|attempt:"+generation:""');
 });
 it("only uses the confirmed street, never the property number or personal data in CEP lookup",async()=>{
  expect(parsePropertyStreet("Rua Exemplo, 211")).toEqual({street:"Rua Exemplo",number:"211"});
  expect(parsePropertyStreet("Rua Exemplo")).toBeNull();
  const fetcher=vi.fn(async(url:string)=>{expect(url).toContain("viacep.com.br");return new Response(JSON.stringify([...cep,{...cep[0],logradouro:"Rua Outra"}]),{status:200});});
  vi.stubGlobal("fetch",fetcher);
  const result=await findPropertyStreetCep("Rua Exemplo","Campo Limpo Paulista","SP");
  expect(result).toHaveLength(1);expect(String(fetcher.mock.calls[0][0])).not.toContain("211");
 });
 it("automatically proposes the property address and fills a unique CEP without a second click",async()=>{
  const onConfirm=vi.fn(async()=>{});
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify(cep),{status:200})));
  render(<RealBoletoPayerDialog open guideCode="DAM-TEST" method="boleto" payerName="Contribuinte" busy={false} initialValues={{email:"titular@example.invalid"}} propertyAddress="Rua Exemplo, 211" municipalityCity="Campo Limpo Paulista" municipalityState="SP" onOpenChange={()=>{}} onConfirm={onConfirm}/>);
  expect(screen.getByRole("button",{name:"Confirmar emissão bancária"})).toBeDisabled();
  await waitFor(()=>expect(screen.getByText(/Rua Exemplo · 211 · Centro · Campo Limpo Paulista · SP · 13230-000/)).toBeInTheDocument());
  expect(screen.getByRole("button",{name:"Confirmar emissão bancária"})).toBeEnabled();
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Confirmar emissão bancária"}));
  await waitFor(()=>expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({zip_code:"13230-000",street_number:"211",neighborhood:"Centro",city:"Campo Limpo Paulista",state:"SP"})));
 });
});
