import {describe,it,expect,vi} from "vitest";
import {reconcileBankPix,type BankPixAdapter,type BankPixConnection,type BankPixGuide,type BankPixRepository,type VerifiedPixReceipt} from "../../server/bank-pix-reconciliation";
const municipalityId="49dac0b6-6352-4744-9aab-9ff91c59d970",guideId="01234567-89ab-4cde-8012-123456789abc",connectionId="01234567-89ab-4cde-8012-123456789abd";
const endToEndId="E"+"1".repeat(31),now=()=>Date.parse("2026-12-28T18:00:00Z");
const connection:BankPixConnection={id:connectionId,municipalityId,bankCode:"104",adapterCode:"caixa-approved",environment:"production",status:"active",beneficiaryDocument:"12345678901234",pixKey:"municipio@example.invalid",credentialVersion:"v1"};
const guide:BankPixGuide={municipalityId,guideId,txid:"ABCDEF0123456789012345678",amountCents:400,pixKey:connection.pixKey,connectionId,bankCode:"104",beneficiaryDocument:connection.beneficiaryDocument,environment:"production",mode:"static",issuedAt:"2026-12-28T17:00:00Z",originalPdfSha256:"a".repeat(64)};
const receipt={endToEndId,txid:guide.txid,valor:"4.00",horario:"2026-12-28T17:30:00Z"};
const account={bankCode:"104",beneficiaryDocument:connection.beneficiaryDocument,pixKey:connection.pixKey};
function setup(g:BankPixGuide|null=guide,c:BankPixConnection|null=connection,observation:Awaited<ReturnType<BankPixAdapter["queryReceipt"]>>={receipt,verifiedAccount:account}){
 const queryReceipt=vi.fn(async()=>observation);
 const settleVerifiedReceipt=vi.fn(async(_e:VerifiedPixReceipt)=>({status:"settled",settled:true}));
 const repo:BankPixRepository={loadGuide:vi.fn(async()=>g),loadConnection:vi.fn(async()=>c),settleVerifiedReceipt};
 const adapters=new Map<string,BankPixAdapter>([["caixa-approved",{code:"caixa-approved",bankCode:"104",queryReceipt}]]);
 const run=(input={municipalityId,guideId,endToEndId})=>reconcileBankPix(repo,adapters,input,now);
 return {run,repo,adapters,queryReceipt,settleVerifiedReceipt};
}
describe("V264 bank-neutral authenticated Pix reconciliation",()=>{
 it("queries the installed bank and delegates exactly one validated receipt to the atomic writer",async()=>{
  const s=setup(); expect(await s.run()).toEqual({status:"settled",settled:true});
  expect(s.queryReceipt).toHaveBeenCalledWith(connection,guide,endToEndId);
  expect(s.settleVerifiedReceipt).toHaveBeenCalledOnce();
  expect(s.settleVerifiedReceipt).toHaveBeenCalledWith(expect.objectContaining({municipalityId,guideId,connectionId,amountCents:400,endToEndId,txid:guide.txid,originalPdfSha256:guide.originalPdfSha256,evidenceSha256:expect.stringMatching(/^[a-f0-9]{64}$/)}));
 });
 it("has no bank calls or write without a registered adapter",async()=>{const s=setup();s.adapters.clear();expect((await s.run()).status).toBe("adapter_not_homologated");expect(s.queryReceipt).not.toHaveBeenCalled();expect(s.settleVerifiedReceipt).not.toHaveBeenCalled()});
 it.each([{...connection,status:"pending" as const},{...connection,environment:"test" as const},{...connection,municipalityId:guideId},{...connection,bankCode:"001"},{...connection,beneficiaryDocument:"12345678909"},{...connection,pixKey:"other"},{...connection,credentialVersion:""}])("rejects a mismatched/inactive connection %#",async c=>{const s=setup(guide,c);expect((await s.run()).settled).toBe(false);expect(s.queryReceipt).not.toHaveBeenCalled();expect(s.settleVerifiedReceipt).not.toHaveBeenCalled()});
 it.each([{...guide,environment:"test" as const},{...guide,municipalityId:guideId},{...guide,originalPdfSha256:null},{...guide,txid:"***"},{...guide,issuedAt:"bad"},{...guide,mode:"unknown" as never,txid:"SIGAPRO20261228MUNICIPAL000001"}])("rejects invalid registered guide %#",async g=>{const s=setup(g);expect((await s.run()).settled).toBe(false);expect(s.queryReceipt).not.toHaveBeenCalled();expect(s.settleVerifiedReceipt).not.toHaveBeenCalled()});
 it.each([{...receipt,valor:"3.99"},{...receipt,valor:"4.01"},{...receipt,txid:"OTHER"},{...receipt,endToEndId:"E"+"2".repeat(31)},{...receipt,chave:"other"},{...receipt,devolucoes:[{}]},{...receipt,devolucoes:null},{...receipt,horario:"2026-12-28T16:00:00Z"},{...receipt,horario:"2026-12-28T19:00:00Z"}])("requires exact non-refunded correlated bank receipt %#",async r=>{const s=setup(guide,connection,{receipt:r,verifiedAccount:account});expect((await s.run()).settled).toBe(false);expect(s.settleVerifiedReceipt).not.toHaveBeenCalled()});
 it("rejects unverified beneficiary even if receipt matches",async()=>{const s=setup(guide,connection,{receipt,verifiedAccount:{...account,pixKey:"other"}});expect((await s.run()).status).toBe("beneficiary_mismatch");expect(s.settleVerifiedReceipt).not.toHaveBeenCalled()});
 it("dynamic charge requires a completed charge and a matching single full receipt",async()=>{
  const g={...guide,mode:"dynamic" as const,txid:"SIGAPRO20261228MUNICIPAL000001"};
  const r={...receipt,txid:g.txid};
  const charge={txid:g.txid,chave:g.pixKey,valor:{original:"4.00"},status:"CONCLUIDA",pix:[r]};
  expect((await setup(g,connection,{receipt:r,verifiedAccount:account,charge}).run()).settled).toBe(true);
  const s=setup(g,connection,{receipt:r,verifiedAccount:account,charge:{...charge,status:"ATIVA"}});
  expect((await s.run()).status).toBe("charge_not_fully_settled");expect(s.settleVerifiedReceipt).not.toHaveBeenCalled();
 });
 it("retries preserve the exact evidence identity and database idempotence result",async()=>{
  const s=setup();await s.run();s.settleVerifiedReceipt.mockResolvedValueOnce({status:"already_settled",settled:true});expect((await s.run()).status).toBe("already_settled");expect(s.settleVerifiedReceipt.mock.calls[0][0]).toEqual(s.settleVerifiedReceipt.mock.calls[1][0]);
 });
 it("fails closed when bank query is unavailable",async()=>{const s=setup();s.queryReceipt.mockRejectedValueOnce(Error("timeout"));expect((await s.run()).status).toBe("bank_query_unavailable");expect(s.settleVerifiedReceipt).not.toHaveBeenCalled()});
});
