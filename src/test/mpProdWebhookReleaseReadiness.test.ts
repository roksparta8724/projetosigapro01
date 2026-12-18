import {afterEach,describe,expect,it,vi} from "vitest";
import handler from "../../api/mercadopago-webhook";
import {fetchMunicipalMpOrder} from "../../server/mp-prod-order-observation";
const orderId="ORD01QA20261028VALID000000000001";
const paymentId="PAY01QA20261028VALID0000000001";
async function request(method:string,url="/api/mercadopago-webhook"){
 let body:Record<string,unknown>={};
 const req={method,url,headers:{},body:{}};
 const res={statusCode:200,setHeader:vi.fn(),end:vi.fn((data:string)=>{body=JSON.parse(data)})};
 await handler(req as never,res as never);
 return {status:res.statusCode,body};
}
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
describe("municipal production bank release fail-closed",()=>{
 it("denies the production banking route on a preview deployment",async()=>{
  vi.stubEnv("VERCEL_ENV","preview");vi.stubEnv("VERCEL_GIT_COMMIT_REF","release/prod-bank-20261029");
  const x=await request("GET");
  expect(x.status).toBe(503);expect(x.body.code).toBe("PRODUCTION_ONLY");
 });
 it("health on exact main deployment does not imply bank readiness",async()=>{
  vi.stubEnv("VERCEL_ENV","production");vi.stubEnv("VERCEL_GIT_COMMIT_REF","main");
  vi.stubEnv("SIGAPRO_PROD_MP_WEBHOOK_DATABASE_URL","");
  const x=await request("GET");
  expect(x.status).toBe(200);
  expect(x.body).toMatchObject({ok:true,environment:"production",webhooksConfigured:false});
 });
 it("does not open a provider connection for an invalid tenant ID",async()=>{
  vi.stubEnv("VERCEL_ENV","production");vi.stubEnv("VERCEL_GIT_COMMIT_REF","main");
  const bank=vi.fn();vi.stubGlobal("fetch",bank);
  const x=await request("POST","/api/mercadopago-webhook?municipality_id=invalid");
  expect(x.status).toBe(400);expect(bank).not.toHaveBeenCalled();
 });
});
describe("release Orders observation: only accredited PIX can officialize",()=>{
 const base={id:orderId,external_reference:"DAM-PRE-TEST",currency:"BRL",country_code:"BRA",
  status:"processed",status_detail:"accredited",total_amount:"1.00",total_paid_amount:"1.00",
  transactions:{payments:[{id:paymentId,amount:"1.00",paid_amount:"1.00",status:"processed",
    status_detail:"accredited",payment_method:{id:"pix",type:"bank_transfer"}}],refunds:[],chargebacks:[]}};
 async function observe(payload:unknown){
  vi.stubGlobal("AbortSignal",{timeout:()=>new AbortController().signal});
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(JSON.stringify(payload),{status:200,headers:{"Content-Type":"application/json"}})));
  return fetchMunicipalMpOrder(orderId,"test-provider-token");
 }
 it("accepts one accredited PIX with exact amount",async()=>expect((await observe(base)).accredited).toBe(true));
 it("accepts an actually accredited boleto ticket with matching amount and payment ID",async()=>{
  const payload={...base,transactions:{...base.transactions,payments:[
    {...base.transactions.payments[0],payment_method:{id:"boleto",type:"ticket"}}]}};
  expect((await observe(payload)).accredited).toBe(true);
 });
 it("never accepts an unpaid boleto (action_required / waiting_payment)",async()=>{
  const payload={...base,status:"action_required",status_detail:"waiting_payment",
   total_paid_amount:"0.00",transactions:{...base.transactions,payments:[
    {...base.transactions.payments[0],status:"action_required",status_detail:"waiting_payment",
    paid_amount:"0.00",payment_method:{id:"boleto",type:"ticket"}}]}};
  expect((await observe(payload)).accredited).toBe(false);
 });
 it.each([{id:"visa",type:"credit_card"},{id:"ted",type:"bank_transfer"},
  {id:"boleto",type:"bank_transfer"},{id:"pix",type:"ticket"},null])("rejects other or mismatched payment methods %j",async method=>{
  const payload={...base,transactions:{...base.transactions,payments:[{...base.transactions.payments[0],payment_method:method}]}};
  expect((await observe(payload)).accredited).toBe(false);
 });
 it("rejects refunds, multiple payments and wrong order identity",async()=>{
  const payment=base.transactions.payments[0];
  expect((await observe({...base,transactions:{...base.transactions,refunds:[{id:"r1"}]}})).accredited).toBe(false);
  expect((await observe({...base,transactions:{...base.transactions,payments:[payment,payment]}})).accredited).toBe(false);
  expect((await observe({...base,id:"wrong-order"})).fetched).toBe(false);
 });
});

import {prodDatabaseUrl,assertProdBankContract,PROD_BANK_CONTRACT_SQL} from "../../server/mp-prod-webhook";
describe("Production webhook SSL guarantees",()=>{
  const expectedHost="ep-blue-cloud-b4hhgb4t.apirest.c-6.us-east-2.aws.neon.tech";
  afterEach(()=>vi.unstubAllEnvs());
  function configure(mode:string,host=expectedHost){
    vi.stubEnv("VERCEL_ENV","production");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF","main");
    vi.stubEnv("SIGAPRO_PROD_MP_WEBHOOK_DATABASE_URL",
      `postgresql://sigapro_prod_webhook_worker:placeholder@${host}/sigapro_migration_stage_20260923?sslmode=${mode}`);
  }
  it("upgrades legacy require to verified certificate and hostname",()=>{
    configure("require");
    expect(new URL(prodDatabaseUrl()).searchParams.get("sslmode")).toBe("verify-full");
  });
  it("accepts explicit verify-full without weakening it",()=>{
    configure("verify-full");
    expect(new URL(prodDatabaseUrl()).searchParams.get("sslmode")).toBe("verify-full");
  });
  it("rejects unsafe SSL modes, wrong hosts and wrong branches",()=>{
    configure("disable");
    expect(()=>prodDatabaseUrl()).toThrow("PROD_BANK_DATABASE_BRANCH_OR_ROLE_MISMATCH");
    configure("require","staging.example.invalid");
    expect(()=>prodDatabaseUrl()).toThrow("PROD_BANK_DATABASE_BRANCH_OR_ROLE_MISMATCH");
    configure("require");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF","workbench/sigapro-consolidacao-p3-no-deploy-20261029");
    expect(()=>prodDatabaseUrl()).toThrow("PROD_BRANCH_REQUIRED");
  });
});

describe("Financial reversal evidence is never ignored",()=>{
 it("rejects refund and chargeback evidence at root or payment level",async()=>{
  const orderId="ORDER123",payment={id:"PAYMENT123",amount:"1.00",paid_amount:"1.00",status:"processed",status_detail:"accredited",payment_method:{id:"pix",type:"bank_transfer"}};
  const order={id:orderId,status:"processed",status_detail:"accredited",external_reference:"guide",currency:"BRL",total_amount:"1.00",total_paid_amount:"1.00",transactions:{payments:[payment]}};
  for(const payload of [{...order,total_refunded_amount:"0.01"},{...order,refunds:[{}]},{...order,transactions:{payments:[{...payment,refunded_amount:"0.01"}]}},{...order,transactions:{payments:[{...payment,chargebacks:[{}]}]}},{...order,transactions:{payments:[{...payment,refunds:{id:"bad"}}]}}]){
   const mock=vi.fn().mockResolvedValue(new Response(JSON.stringify(payload),{status:200,headers:{"Content-Type":"application/json"}}));vi.stubGlobal("fetch",mock);
   expect((await fetchMunicipalMpOrder(orderId,"fixture-token")).accredited).toBe(false);
   expect(mock.mock.calls[0][1]).toMatchObject({redirect:"error",cache:"no-store"});
  }
 });
});

import {readFileSync} from "node:fs";
describe("V147 — retomada da conciliação com privilégio mínimo",()=>{
 it("substitui a leitura direta negada ao worker por uma função de escopo exato",()=>{
  const code=readFileSync("server/mp-prod-webhook.ts","utf8");
  expect(code).toContain("FROM public.mp_prod_signed_receipt_for_guide_v147($1::uuid,$2::uuid,$3::text,$4::text)");
  expect(code).not.toContain("SELECT request_id,notification_id,payload_sha256 FROM public.mp_prod_signed_order_receipts_v1");
  expect(code).toContain("SIGNED_BANK_EVENT_REQUIRED");
  expect(code).toContain("await fetchMunicipalMpOrder(guide.bank_reference!,auth.accessToken)");
 });
 it("exige guia, prefeitura, ordem, transação, documento original e evento assinado sem conceder leitura geral",()=>{
  const sql=readFileSync("neon/migrations/20261208_zzzz_prod_receipt_reconciliation_v147.sql","utf8");
  for(const required of ["r.municipality_id=_municipality_id","r.guide_id=_guide_id","r.order_id=_order_id","r.payment_id=_payment_id","r.signature_verified IS TRUE","r.provider_fetch_succeeded IS TRUE","g.tenant_id=_municipality_id","g.bank_reference=_order_id","g.bank_payment_id=_payment_id","g.provider_environment='production'","g.document_snapshot IS NOT NULL","g.original_pdf_sha256 ~","FROM PUBLIC,anonymous,authenticated","TO sigapro_prod_webhook_worker"])expect(sql).toContain(required);
  expect(sql).not.toMatch(/GRANT\s+SELECT/i);
  expect(sql).not.toMatch(/UPDATE\s+public\.payment_guides/i);
 });
});

describe("V148 — verificação de infraestrutura antes da ativação real",()=>{
 const ready={role_name:"sigapro_prod_webhook_worker",connection_rpc:true,settlement_rpc:true,receipt_rpc:true,direct_receipt_access:false,direct_receipt_delete:false};
 it("confirma apenas contrato completo da conexão restrita",async()=>{
  const db={query:vi.fn().mockResolvedValue({rows:[ready]})};
  await expect(assertProdBankContract(db)).resolves.toBeUndefined();
  expect(db.query).toHaveBeenCalledWith(PROD_BANK_CONTRACT_SQL,[]);
 });
 it.each([{receipt_rpc:false},{settlement_rpc:false},{connection_rpc:false},{direct_receipt_access:true},{direct_receipt_delete:true},{role_name:"neondb_owner"},{receipt_rpc:null}])("nega contrato incompleto ou excessivo %j",async override=>{
  await expect(assertProdBankContract({query:vi.fn().mockResolvedValue({rows:[{...ready,...override}]})})).rejects.toThrow("PROD_BANK_RECONCILIATION_CONTRACT_NOT_READY");
 });
 it("nega resultado ausente ou falha de conexão",async()=>{
  await expect(assertProdBankContract({query:vi.fn().mockResolvedValue({rows:[]})})).rejects.toThrow();
  await expect(assertProdBankContract({query:vi.fn().mockRejectedValue(Error("unavailable"))})).rejects.toThrow();
 });
 it("executa a verificação antes de assinar uma nova ativação de produção",()=>{
  const api=readFileSync("api/mercadopago.ts","utf8");
  const gate=api.indexOf("await assertProdBankReconciliationReady()");
  expect(gate).toBeGreaterThan(api.indexOf('if(prior?.provider==="mercado_pago" && prior.environment==="production")'));
  expect(gate).toBeLessThan(api.indexOf('municipalPaymentSetupProof(exact,municipalityId,"activate"'));
  expect(PROD_BANK_CONTRACT_SQL).toContain("to_regprocedure");
  expect(PROD_BANK_CONTRACT_SQL).not.toMatch(/UPDATE\s+public\.|INSERT\s+INTO|DELETE\s+FROM/i);
 });
});

import {standaloneProtocolFeeReference,assertStandaloneFeeWorker} from "../../server/mp-prod-webhook";
import {protocolFeeBankReference,confirmedFeeQuote,feeAllowsSubmit} from "@/lib/protocolFee";
describe("V154 — conciliação bancária independente para guia avulsa",()=>{
 it("reconhece somente referência exclusiva e não intercepta guias de engenharia",()=>{
  const id="00000000-0000-4000-8000-000000000001";
  const ref=protocolFeeBankReference("servicos",id);
  expect(standaloneProtocolFeeReference(ref)).toBe(true);
  expect(standaloneProtocolFeeReference(protocolFeeBankReference("licencas",id))).toBe(true);
  expect(standaloneProtocolFeeReference("DAM-PRE-TEST")).toBe(false);
  expect(standaloneProtocolFeeReference(ref+"x")).toBe(false);
 });
 it("distingue compensação bancária de conferência documental",()=>{
  const id="r1",record={module:"servicos",request_id:id,amount_cents:100,status:"bank_confirmed"};
  expect(feeAllowsSubmit(confirmedFeeQuote({configured:true,required:true,ready:true,amountCents:100,record},"servicos",id))).toBe(true);
  expect(()=>confirmedFeeQuote({configured:true,required:true,ready:true,amountCents:100,record:{...record,status:"awaiting_payment"}},"servicos",id)).toThrow();
 });
 it("exige evento assinado, consulta fresca, guia arquivada e valores exatos, sem liberar a tabela",()=>{
  const sql=readFileSync("neon/migrations/20261208_zzzzzzzzz_protocol_fee_bank_settlement_v154.sql","utf8");
  const server=readFileSync("server/mp-prod-webhook.ts","utf8");
  for(const text of ["session_user<>'sigapro_prod_webhook_worker'","observation->'accredited' IS DISTINCT FROM 'true'::jsonb","f.guide_reference IS DISTINCT FROM ref","expected_hash IS DISTINCT FROM f.guide_sha256","amount','paidAmount','transactionAmount','transactionPaidAmount","order_id text NOT NULL UNIQUE","payment_id text NOT NULL UNIQUE","status='bank_confirmed'","reviewer_id IS NULL","FROM PUBLIC,anonymous,authenticated,sigapro_prod_webhook_worker"])expect(sql).toContain(text);
  expect(server.indexOf("if(standaloneProtocolFeeReference(o.reference))")).toBeGreaterThan(server.indexOf("if(!valid.ok)"));
  expect(server).toContain("SIGAPRO_PROD_PROTOCOL_FEE_RECONCILIATION_ENABLED");
  expect(sql).not.toMatch(/UPDATE\s+public\.payment_guides/i);
 });
});

describe("V154 — recibo obrigatório no estado bancário",()=>{
 it("exige evidência persistida em qualquer caminho de escrita",()=>{
  const sql=readFileSync("neon/migrations/20261208_zzzzzzzzzz_protocol_fee_bank_receipt_guard_v154.sql","utf8");
  expect(sql).toContain("BEFORE INSERT OR UPDATE ON public.municipal_protocol_fee_v141");
  expect(sql).toContain("b.guide_sha256=NEW.guide_sha256");
  expect(sql).toContain("NEW.settlement_reference='MP:'||b.payment_id");
  expect(sql).toContain("OLD.status='bank_confirmed'");
 });
});

describe("V154 — privilégio mínimo do novo worker",()=>{
 it("recusa acesso direto aos recibos ou às taxas",async()=>{
  const ready={can_settle:true,direct_receipt:false,direct_receipt_delete:false,direct_fee_write:false,direct_fee_delete:false};
  await expect(assertStandaloneFeeWorker({query:vi.fn().mockResolvedValue({rows:[ready]})})).resolves.toBeUndefined();
  for(const changed of [{can_settle:false},{direct_receipt:true},{direct_receipt_delete:true},{direct_fee_write:true},{direct_fee_delete:true}]){
   await expect(assertStandaloneFeeWorker({query:vi.fn().mockResolvedValue({rows:[{...ready,...changed}]})})).rejects.toThrow("STANDALONE_WORKER_CONTRACT_NOT_READY");
  }
 });
});
