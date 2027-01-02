import {describe,it,expect,vi} from "vitest";
import {createBankPixRepository} from "../../server/bank-pix-repository";
import {assertMunicipalCredentialSave} from "../../server/municipal-payment-credential-validation";
describe("V264 future bank worker database boundary",()=>{
 it("uses scoped functions and binds all exact evidence without direct table writes",async()=>{
  const query=vi.fn(async()=>({rows:[{value:{status:"settled",settled:true}}]}));
  const r=createBankPixRepository({query});
  await r.loadGuide("tenant","guide");await r.loadConnection("tenant","connection");
  expect(await r.settleVerifiedReceipt({municipalityId:"tenant",guideId:"guide",connectionId:"connection",credentialVersion:"v1",bankCode:"104",beneficiaryDocument:"doc",pixKey:"key",txid:"tx",endToEndId:"e2e",amountCents:401,receivedAt:"received",observedAt:"observed",evidenceSha256:"evidence",originalPdfSha256:"pdf"})).toEqual({status:"settled",settled:true});
  expect(query).toHaveBeenNthCalledWith(1,expect.stringContaining("get_bank_pix_guide_v264"),["tenant","guide"]);
  expect(query).toHaveBeenNthCalledWith(2,expect.stringContaining("get_bank_pix_connection_v264"),["tenant","connection"]);
  expect(query).toHaveBeenNthCalledWith(3,expect.stringContaining("settle_bank_pix_receipt_v264"),["tenant","guide","connection","v1","104","doc","key","tx","e2e","4.01","received","observed","evidence","pdf"]);
 });
 it("prevents switching an active boleto connection to unsupported bank credentials",()=>{
  expect(()=>assertMunicipalCredentialSave({provider:"bank_direct",environment:"production",accessToken:"",webhookSecret:""},{provider:"mercado_pago",environment:"production",status:"active",credentials_configured:true})).toThrow(/preservada/);
 });
});
