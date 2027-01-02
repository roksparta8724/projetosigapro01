import {describe,it,expect,vi} from "vitest";
import {createStandardPixApiAdapter,type ApprovedPixApi} from "../../server/bank-pix-api-client";
import type {BankPixConnection,BankPixGuide} from "../../server/bank-pix-reconciliation";
const base:ApprovedPixApi={code:"bank-placeholder",bankCode:"104",environment:"production",tokenUrl:"https://oauth.bank.example/token",apiBaseUrl:"https://api.bank.example/pix/v2",approvedHosts:["oauth.bank.example","api.bank.example"],oauthClientAuth:"basic"};
const connection:BankPixConnection={id:"c",municipalityId:"m",bankCode:"104",adapterCode:"bank-placeholder",environment:"production",status:"active",beneficiaryDocument:"12345678901234",pixKey:"test@example.invalid",credentialVersion:"v1"};
const guide:BankPixGuide={connectionId:"c",municipalityId:"m",guideId:"g",txid:"SIGAPRO20261228MUNICIPAL000001",pixKey:connection.pixKey,amountCents:400,mode:"dynamic",environment:"production",bankCode:"104",beneficiaryDocument:connection.beneficiaryDocument,issuedAt:"2026-12-28T12:00:00Z",originalPdfSha256:"a".repeat(64)};
const e2e="E"+"1".repeat(31);
const creds={clientId:"test client",clientSecret:"secret",certificatePem:"certificate",privateKeyPem:"private key"};
describe("V264 reusable mTLS / OAuth Pix read transport",()=>{
 it("queries OAuth then bank account proof and exact receipt & charge through pinned hosts",async()=>{
  const transport=vi.fn(async(url:URL)=>url.hostname==="oauth.bank.example"?{access_token:"token",token_type:"Bearer"}:{status:"ok"});
  const load=vi.fn(async()=>creds);
  const verify=vi.fn(async({get})=>{await get("/account");return {bankCode:"104",beneficiaryDocument:connection.beneficiaryDocument,pixKey:connection.pixKey}});
  const adapter=createStandardPixApiAdapter(base,load,verify,transport);
  await adapter.queryReceipt(connection,guide,e2e);
  expect(load).toHaveBeenCalledWith(connection);
  expect(transport.mock.calls.map(([url])=>String(url))).toEqual([base.tokenUrl,base.apiBaseUrl+"/account",base.apiBaseUrl+"/pix/"+e2e,base.apiBaseUrl+"/cob/"+guide.txid]);
  expect(transport).toHaveBeenNthCalledWith(1,expect.any(URL),expect.objectContaining({method:"POST",cert:"certificate",key:"private key"}),expect.stringContaining("grant_type=client_credentials"));
  expect(transport).toHaveBeenNthCalledWith(3,expect.any(URL),expect.objectContaining({method:"GET",headers:{Accept:"application/json",Authorization:"Bearer token"}}));
 });
 it.each(["http://api.bank.example/pix","https://other.example/pix","https://api.bank.example:444/pix","https://user@api.bank.example/pix","https://api.bank.example/pix?redirect=evil"])("rejects disallowed endpoint %s",url=>{
  expect(()=>createStandardPixApiAdapter({...base,apiBaseUrl:url},async()=>creds,async()=>({bankCode:"104",beneficiaryDocument:"",pixKey:""}))).toThrow("BANK_ENDPOINT_NOT_APPROVED");
 });
 it("rejects a foreign tenant before using any credentials",async()=>{
  const load=vi.fn(async()=>creds);const adapter=createStandardPixApiAdapter(base,load,async()=>({bankCode:"104",beneficiaryDocument:"",pixKey:""}));
  await expect(adapter.queryReceipt({...connection,municipalityId:"other"},guide,e2e)).rejects.toThrow("BANK_SCOPE_MISMATCH");expect(load).not.toHaveBeenCalled();
 });
 it("blocks arbitrary account verifier paths",async()=>{
  const transport=vi.fn(async()=>({access_token:"token",token_type:"Bearer"}));
  const adapter=createStandardPixApiAdapter(base,async()=>creds,async({get})=>{await get("/../other");return {bankCode:"104",beneficiaryDocument:"",pixKey:""}},transport);
  await expect(adapter.queryReceipt(connection,guide,e2e)).rejects.toThrow("BANK_PATH_NOT_APPROVED");expect(transport).toHaveBeenCalledOnce();
 });
});
