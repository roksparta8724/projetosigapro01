import {afterEach,describe,expect,it,vi} from "vitest";
import {readFileSync} from "node:fs";
import {municipalPaymentSetupProof,assertMunicipalPaymentRuntimeEnvironment,assertProductionMunicipalSetupRuntime} from "../../server/municipal-payment-setup-proof";
import {testMercadoPagoToken} from "../../server/municipal-payment";
import {parseMercadoPagoMethods} from "../../server/bank-provider-contract";
import {createQa04ArchitecturalPdfBytes} from "@/lib/qa04ArchitecturalFixture";
import {createHash} from "node:crypto";
const city="49dac0b6-6352-4744-9aab-9ff91c59d970";
const config={municipality_id:city,provider:"mercado_pago",environment:"production",credentials_ciphertext:"synthetic-a",webhook_secret_ciphertext:"synthetic-b"} as const;
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
describe("municipal setup evidence",()=>{
 it("binds server evidence to operation, tenant and exact encrypted credentials",()=>{
  vi.stubEnv("SIGAPRO_BANK_CHARGE_SIGNING_SECRET","a".repeat(64));
  const now=1700000000000;
  const p=municipalPaymentSetupProof(config,city,"test",true,true,false,now);
  expect(p._mac).toMatch(/^[a-f0-9]{64}$/);
  expect(municipalPaymentSetupProof({...config,credentials_ciphertext:"new"},city,"test",true,true,false,now)._mac).not.toBe(p._mac);
  expect(municipalPaymentSetupProof(config,city,"activate",true,false,false,now)._mac).not.toBe(p._mac);
  expect(()=>municipalPaymentSetupProof(config,"other","test",true,true,false,now)).toThrow();
  expect(JSON.stringify(p)).not.toContain("synthetic-a");
 });
 it("requires fresh exact sandbox test evidence even on direct legacy activation RPC",()=>{
  const sql=readFileSync("neon/migrations/20261126_zz_municipal_payment_test_activation_guard_v1.sql","utf8");
  expect(sql).toContain("connection.last_test_status IS DISTINCT FROM 'ok'");
  expect(sql).toContain("connection.environment IS DISTINCT FROM 'test'");
  expect(sql).toContain("connection.last_tested_at IS NULL");
  expect(sql).toContain("interval '24 hours'");
  expect(sql).toContain("connection.verified_test_digest IS DISTINCT FROM");
  expect(sql).toContain("extensions.digest(connection.credentials_ciphertext,'sha256')");
  expect(sql).toContain("REVOKE ALL ON FUNCTION public.activate_municipal_payment_connection_v1(uuid) FROM PUBLIC,anonymous");
  expect(sql).not.toContain("UPDATE public.payment_guides");
 });
 it("rejeita configuração de teste no site oficial sem afetar a homologação",()=>{
  expect(()=>assertMunicipalPaymentRuntimeEnvironment("test",{VERCEL_ENV:"production"})).toThrow(/somente arrecadação de produção/);
  expect(()=>assertMunicipalPaymentRuntimeEnvironment(undefined,{VERCEL_ENV:"production"})).toThrow();
  expect(()=>assertMunicipalPaymentRuntimeEnvironment("production",{VERCEL_ENV:"production"})).not.toThrow();
  expect(()=>assertMunicipalPaymentRuntimeEnvironment("test",{VERCEL_ENV:"preview"})).not.toThrow();
  const api=readFileSync("api/mercadopago.ts","utf8");
  for(const expression of ["assertMunicipalPaymentRuntimeEnvironment(environment)","assertMunicipalPaymentRuntimeEnvironment(secretConfig.environment)","assertMunicipalPaymentRuntimeEnvironment(prior?.environment)"])expect(api).toContain(expression);
 });
 it("never accepts a production setup on preview",()=>{
  expect(()=>assertProductionMunicipalSetupRuntime({VERCEL_ENV:"preview",VERCEL_GIT_COMMIT_REF:"main"})).toThrow();
  expect(()=>assertProductionMunicipalSetupRuntime({VERCEL_ENV:"production",VERCEL_GIT_COMMIT_REF:"main"})).not.toThrow();
 });
 it("rejects an invalid response or unavailable payment methods",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify({ok:true}),{status:200,headers:{"Content-Type":"application/json"}})));
  await expect(testMercadoPagoToken("synthetic")).rejects.toThrow();
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify([{id:"visa"}]),{status:200,headers:{"Content-Type":"application/json"}})));
  await expect(testMercadoPagoToken("synthetic")).rejects.toThrow();
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify([{id:"pix"}]),{status:200,headers:{"Content-Type":"application/json"}})));
  expect(await testMercadoPagoToken("synthetic")).toMatchObject({pixAvailable:true,boletoAvailable:false});
 });
});

describe("V146 — evidência bancária consistente e PDF sintético reproduzível",()=>{
 it("não confirma modalidade inativa ou um nome comercial parecido com PIX",()=>{
  const result=parseMercadoPagoMethods([{id:"pix",status:"inactive",payment_type_id:"bank_transfer"},{id:"pix_fake",name:"PIX",status:"active",payment_type_id:"bank_transfer"},{id:"bolbradesco",name:"Boleto",status:"active",payment_type_id:"ticket"}]);
  expect(result).toMatchObject({pixAvailable:false,boletoAvailable:true});
  expect(result.methods).toHaveLength(2);
  expect(parseMercadoPagoMethods([{id:"pix",status:"active",payment_type_id:"bank_transfer"}])).toMatchObject({pixAvailable:true,boletoAvailable:false});
  expect(()=>parseMercadoPagoMethods({methods:[]})).toThrow();
 });
 it("produz os mesmos bytes e SHA-256 para duas novas plantas sintéticas",()=>{
  const first=Buffer.from(createQa04ArchitecturalPdfBytes());
  const second=Buffer.from(createQa04ArchitecturalPdfBytes());
  expect(first.equals(second)).toBe(true);
  expect(createHash("sha256").update(first).digest("hex")).toBe(createHash("sha256").update(second).digest("hex"));
  expect(first.subarray(0,5).toString()).toBe("%PDF-");
 });
});
