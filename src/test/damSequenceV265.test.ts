import {describe,expect,it} from "vitest";
import {getPaymentGuideDisplayReference,processReferenceSearchValues,type ProcessRecord} from "@/lib/platform";
import {isGuideOverdue} from "@/lib/paymentReferenceDisplay";
import {isPendingFinancialGuide} from "@/lib/qaPaymentEvidence";

describe("V265: permanent municipal DAM and civil due date",()=>{
 const pre={isOfficial:false,preProtocolDisplayNumber:"00002/2026"};
 const official={...pre,isOfficial:true};
 const guide={kind:"protocolo" as const,code:"DAM-PRE-20261228-AABBCCDD",displayNumber:"DAM 000009/2026",officialProcessReference:"PM-2027-00001"};
 it("keeps the independent DAM after officialization, including across fiscal years",()=>{
  expect(getPaymentGuideDisplayReference(pre,guide)).toBe("DAM 000009/2026");
  expect(getPaymentGuideDisplayReference(official,guide)).toBe("DAM 000009/2026");
 });
 it("preserves the exact archived PDF label even when the old label resembled PRE",()=>{
  expect(getPaymentGuideDisplayReference(official,{...guide,originalDisplayNumber:"DAM 00002/2026"})).toBe("DAM 00002/2026");
 });
 it("searches process, PRE and DAM without conflating the bank code",()=>{
  const process={...official,protocol:"PM-2027-00001",preProtocol:"PRE-PM-20261228-AABBCCDD",payment:{guides:[guide]}} as unknown as ProcessRecord;
  expect(processReferenceSearchValues(process)).toEqual(expect.arrayContaining(["DAM 000009/2026","00002/2026","Processo nº 000001/2027",guide.code]));
  expect(processReferenceSearchValues(process,false)).not.toContain(guide.code);
 });
 it("honors the entire civil due date and correctly parses Brazilian dates",()=>{
  expect(isGuideOverdue("31/12/2026",new Date("2027-01-01T02:59:59Z"))).toBe(false);
  expect(isGuideOverdue("31/12/2026",new Date("2027-01-01T03:00:00Z"))).toBe(true);
  expect(isGuideOverdue("2026-12-31T00:00:00",new Date("2027-01-01T02:59:59Z"))).toBe(false);
  expect(isGuideOverdue("25/12/2026",new Date("2026-12-28T12:00:00Z"))).toBe(true);
  expect(isPendingFinancialGuide({status:"pendente",superseded:true})).toBe(false);
 });
});
