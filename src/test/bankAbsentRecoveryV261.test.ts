import {describe,it,expect,vi,afterEach} from "vitest";
import {parseCompleteOrderSearch,signAbsentAttempt} from "../../server/bank-attempt-recovery";
import {assertProviderBoletoAmount} from "../../server/bank-provider-contract";
import type {StoredGuide} from "../../server/guide-persistence";
const r="DAM-QA-V261",old={id:"ORD-OLD1",external_reference:r,status:"failed"};
const guide:StoredGuide={id:"guide1",municipality_id:"municipality1",process_id:"process1",guide_number:r,amount:1,created_at:"2026-12-27",due_date:"2026-12-29",status:"pendente",paid:false,provider_issue_method:"boleto",provider_issue_reserved_at:"2026-12-28T10:00:00Z",provider_attempt_generation:1};
afterEach(()=>vi.unstubAllEnvs());
describe("V261 ausência de ordem e limites reais",()=>{
 it("only recognizes a complete search with every previous order still terminal",()=>{
  expect(parseCompleteOrderSearch({data:[old],paging:{total:1}},r,[old.id])).toEqual([]);
  expect(parseCompleteOrderSearch({data:[],paging:{total:0}},r,[])).toEqual([]);
  for(const data of [{data:[],paging:{total:0}},{data:[old],paging:{total:2}},{data:[{...old,status:"processed"}],paging:{total:1}},{data:[{...old,external_reference:"other"}],paging:{total:1}},{data:[old,old],paging:{total:2}}])
   expect(()=>parseCompleteOrderSearch(data,r,[old.id])).toThrow();
  expect(parseCompleteOrderSearch({data:[old,{id:"ORD-NEW1",status:"action_required",external_reference:r}],paging:{total:2}},r,[old.id])).toHaveLength(1);
 });
 it("accepts documented decimal-string pagination without accepting ambiguous metadata",()=>{
  expect(parseCompleteOrderSearch({data:[old],paging:{total:"1",total_pages:"1",offset:"0",limit:"100"}},r,[old.id])).toEqual([]);
  expect(parseCompleteOrderSearch({data:[],paging:{total:"0",total_pages:"0",offset:"0"}},r,[])).toEqual([]);
  for(const total of [null,undefined,""," ","1e2","1.0","-1","01",true,false,[],{},-1,1.5,Infinity,"9007199254740999"])
   expect(()=>parseCompleteOrderSearch({data:[],paging:{total}},r,[])).toThrow(/total de ordens válido/);
  for(const paging of [{total:"0",offset:"1"},{total:"0",total_pages:"2"},{total:"1",total_pages:"0"},{total:"1",offset:null}])
   expect(()=>parseCompleteOrderSearch({data:paging.total==="1"?[old]:[],paging},r,paging.total==="1"?[old.id]:[])).toThrow(/paginação/);
  expect(()=>parseCompleteOrderSearch({data:[old],paging:{total:"2"}},r,[old.id])).toThrow(/incompleta/);
  expect(()=>parseCompleteOrderSearch({paging:{total:"0"}},r,[])).toThrow(/lista/);
 });
 it("binds the provider search proof to the exact original reservation and history",()=>{
  vi.stubEnv("SIGAPRO_BANK_CHARGE_SIGNING_SECRET","a".repeat(64));
  const p=signAbsentAttempt(guide,[old.id]);expect(p).toMatchObject({generation:"1",method:"boleto",searchCount:2,knownOrderIds:[old.id]});
  expect(p.mac).toMatch(/^[a-f0-9]{64}$/);expect(signAbsentAttempt({...guide,provider_attempt_generation:2},[old.id]).mac).not.toBe(p.mac);
  expect(signAbsentAttempt(guide,[]).mac).not.toBe(p.mac);
 });
 it("blocks a fee below the live minimum without inventing or altering the value",()=>{
  const methods=[{id:"boleto",status:"active",min_allowed_amount:5,max_allowed_amount:1000}];
  expect(()=>assertProviderBoletoAmount(methods,1)).toThrow(/5,00/);
  expect(()=>assertProviderBoletoAmount(methods,5)).not.toThrow();
  expect(()=>assertProviderBoletoAmount(methods,1001)).toThrow(/limite/);
  expect(()=>assertProviderBoletoAmount([{id:"boleto",status:"inactive"}],5)).toThrow(/ativo/);
 });
});
