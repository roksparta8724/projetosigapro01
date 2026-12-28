import {describe,expect,it,vi} from "vitest";
import {readFileSync} from "node:fs";
import {buildPixPayload,isBankPixPayloadForAmount} from "@/lib/pix";
import {extractMercadoPagoGuideResult} from "../../server/mercadopago";
import {assertProviderChargeMatchesGuide,signVerifiedBankCharge,storedGuideCharge,type StoredGuide} from "../../server/guide-persistence";
const qr=buildPixPayload({key:"synthetic@example.invalid",merchantName:"MUNICIPIO TESTE",merchantCity:"TESTE",amount:1,txid:"SYNTHETIC"})!;
const source=(q=qr)=>({id:"ORD_SYNTHETIC",external_reference:"DAM-SYNTHETIC",total_amount:"1.00",status:"action_required",
 transactions:{payments:[{id:"PAY_SYNTHETIC",amount:"1.00",payment_method:{id:"pix",type:"bank_transfer",qr_code:q}}]}});
const guide:StoredGuide={id:"guide",municipality_id:"city",process_id:"process",guide_number:"DAM-SYNTHETIC",amount:1,due_date:"2027-01-01",
 created_at:"2026-12-27",status:"pending",paid:false,collection_mode_snapshot:"sigapro",provider_issue_method:"pix"};
const result=()=>extractMercadoPagoGuideResult(source(),"production",guide.guide_number,"1.00","pix");
describe("V254 official Pix and municipal guide integrity",()=>{
 it("accepts a bank-confirmed matching order and exact Pix, never a real payment in this test",()=>{
   expect(result()).toMatchObject({ok:true,environment:"production",paymentMethod:"pix",qrCode:qr});
   expect(()=>assertProviderChargeMatchesGuide(guide,result())).not.toThrow();
   expect(storedGuideCharge({...guide,payment_method:"pix",payment_provider:"mercado_pago",provider_environment:"production",bank_reference:"ORD_SYNTHETIC",bank_payment_id:"PAY_SYNTHETIC",pix_code:qr})).toMatchObject({ok:true,qrCode:qr,paymentMethod:"pix"});
 });
 it("rejects wrong amounts, unrelated orders and mixed instruments",()=>{
   expect(extractMercadoPagoGuideResult({...source(),total_amount:"2.00"},"production",guide.guide_number,"1.00","pix").ok).toBe(false);
   expect(extractMercadoPagoGuideResult(source(),"production","OTHER","1.00","pix").ok).toBe(false);
   expect(extractMercadoPagoGuideResult(source(),"production",guide.guide_number,"1.00","boleto").ok).toBe(false);
   expect(()=>assertProviderChargeMatchesGuide({...guide,provider_issue_method:"boleto"},result())).toThrow();
   expect(()=>assertProviderChargeMatchesGuide(guide,{...result(),environment:"test"})).toThrow();
   expect(()=>assertProviderChargeMatchesGuide(guide,{...result(),barcodeContent:"123"})).toThrow();
 });
 it("persists identity only when an accepted order has no valid QR, never fabricates payment data",()=>{
   expect(extractMercadoPagoGuideResult(source("invalid"),"production",guide.guide_number,"1.00","pix")).toMatchObject({ok:true,orderId:"ORD_SYNTHETIC",qrCode:undefined});
   expect(isBankPixPayloadForAmount(qr,200)).toBe(false);
   const arbitrary=buildPixPayload({key:"synthetic@example.invalid",merchantName:"TESTE",merchantCity:"TESTE",txid:"SYNTHETIC"})!;
   expect(isBankPixPayloadForAmount(arbitrary,100)).toBe(false);
 });
 it("attests the exact QR separately from boleto",()=>{
   vi.stubEnv("SIGAPRO_BANK_CHARGE_SIGNING_SECRET","ab".repeat(32));
   try{
     const signed=signVerifiedBankCharge(guide,result());
     expect(signed.__receipt_mac).toMatch(/^[a-f0-9]{64}$/);
     const changed=signVerifiedBankCharge(guide,{...result(),qrCode:undefined});
     expect(signed.__receipt_mac).not.toBe(changed.__receipt_mac);
   }finally{vi.unstubAllEnvs();}
 });
 it("binds one canonical instrument before bank POST and opens only linked municipal PDFs",()=>{
   const server=readFileSync("server/mercadopago.ts","utf8");
   expect(server.indexOf("reserve_payment_guide_instrument_v254")).toBeLessThan(server.indexOf('fetch("https://api.mercadopago.com/v1/orders"'));
   const migration=readFileSync("neon/migrations/20261227_zz_v254_real_payment_integrity.sql","utf8");
   expect(migration).toContain("FOR UPDATE");
   expect(migration).toContain("payment_guides_external_reference_v254");
   expect(migration).toContain("sigapro-pix-charge-v254");
   expect(migration).toContain("municipal_external_document_id=doc_id");
   expect(migration).not.toMatch(/SET\s+paid\s*=\s*true/i);
   const page=readFileSync("src/pages/saas/ExternalPaymentsPage.tsx","utf8");
   expect(page).toContain('data-prod-issue-pix="true"');
   expect(page).toContain("openMunicipalCollectionGuideOriginal(persisted,process.documents");
   const finance=readFileSync("src/pages/saas/FinanceProtocolsPage.tsx","utf8");
   expect(finance).not.toContain("ensureMercadoPagoGuideCharge");
   expect(finance).toContain("guide.code === guideCode");
   expect(finance).toContain("openMunicipalCollectionGuideOriginal(original,match.process.documents");
   expect(migration).toContain("protect_municipal_guide_document_v254");
   expect(migration).toContain("Guia de ISSQN / Projeto revisada e liberada pelo analista");

 });
});
