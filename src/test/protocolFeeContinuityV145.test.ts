import {describe,it,expect} from "vitest";
import {confirmedFeeQuote,confirmedFeeMutation,feeAllowsSubmit} from "@/lib/protocolFee";
import {readFileSync} from "node:fs";
const record={module:"servicos",request_id:"r1",kind:"numeracao",applicant:"QA",amount_cents:3500,status:"awaiting_payment",source:"Norma QA"};
const quote={configured:true,required:true,ready:false,amountCents:3500,record};
describe("V145 — continuidade financeira sem liberação fictícia",()=>{
 it("confirma escopo e valor em centavos e rejeita resposta inválida",()=>{
  expect(confirmedFeeQuote(quote,"servicos","r1")).toEqual(quote);
  expect(()=>confirmedFeeQuote(quote,"licencas","r1")).toThrow();
  expect(()=>confirmedFeeQuote(quote,"servicos","r2")).toThrow();
  expect(()=>confirmedFeeQuote({...quote,amountCents:3.5},"servicos","r1")).toThrow();
  expect(()=>confirmedFeeQuote({...quote,ready:true},"servicos","r1")).toThrow();
  expect(()=>confirmedFeeQuote({...quote,record:null,ready:true},"servicos","r1")).toThrow();
 });
 it("aceita somente liberação confirmada, sem impedir serviço sem incidência",()=>{
  const paid={...quote,ready:true,record:{...record,status:"documented_payment"}};
  expect(feeAllowsSubmit(confirmedFeeQuote(paid,"servicos","r1"))).toBe(true);
  expect(feeAllowsSubmit(confirmedFeeQuote({configured:false,required:false,ready:true,amountCents:null,record:null},"servicos","r1"))).toBe(true);
 });
 it("exige confirmação da mutação e escopo do registro",()=>{
  expect(confirmedFeeMutation({ok:true,record},"servicos","r1")).toEqual(record);
  expect(()=>confirmedFeeMutation({ok:false,record},"servicos","r1")).toThrow();
  expect(()=>confirmedFeeMutation({ok:true,record},"servicos","r2")).toThrow();
 });
 it("preserva campos durante upload, impede repetição sem nova leitura e revalida em silêncio",()=>{
  const finance=readFileSync("src/pages/saas/UnifiedProtocolFinance.tsx","utf8");
  const card=readFileSync("src/components/platform/ProtocolFeeCard.tsx","utf8");
  expect(finance).toContain("await open(f,true)");
  expect(finance).toContain("if(!preserveFields)");
  expect(finance).toContain("!detailConfirmed||!canAct");
  expect(finance).toContain("confirmedFeeMutation(response,f.module,f.request_id)");
  expect(card).toContain("useScopedSilentResource(scope,load,30000)");
  expect(card).toContain("feeAllowsSubmit(quote??null)&&!working&&!error");
 });
});

describe("V149 — comprovante financeiro não pode quitar duas taxas",()=>{
 it("impede reutilização entre serviços e licenças no mesmo município, sem reescrever o histórico",()=>{
  const sql=readFileSync("neon/migrations/20261208_zzzzz_protocol_fee_proof_once_v149.sql","utf8");
  expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS municipal_protocol_fee_proof_once_v149");
  expect(sql).toContain("(municipality_id,lower(proof_sha256))");
  expect(sql).toContain("WHERE status='documented_payment'");
  expect(sql).toContain("HAVING count(*)>1");
  expect(sql).toContain("proof_sha256 IS NOT NULL AND proof_sha256 ~");
  expect(sql).not.toMatch(/UPDATE\s+public\.|DELETE\s+FROM|DROP\s+TABLE/i);
 });
 it("orienta o financeiro sobre o comprovante repetido sem liberar o protocolo",()=>{
  const ui=readFileSync("src/pages/saas/UnifiedProtocolFinance.tsx","utf8");
  expect(ui).toContain("Este comprovante já foi utilizado para quitar outra taxa neste município");
  expect(ui).toContain("setDetailConfirmed(false)");
  expect(ui).toContain("confirmedFeeMutation(response,f.module,f.request_id)");
 });
});

describe("V150 — continuidade entre Financeiro e requerente",()=>{
 it("notifica apenas transições válidas e destinatário ativo da mesma prefeitura",()=>{
  const sql=readFileSync("neon/migrations/20261208_zzzzzz_protocol_fee_notifications_v150.sql","utf8");
  for(const rule of ["NEW.status IS NOT DISTINCT FROM OLD.status","OLD.status='awaiting_guide'","OLD.status='awaiting_payment' AND NEW.status='documented_payment'","r.author_id=NEW.author_id","r.municipality_id=NEW.municipality_id","p.municipality_id=NEW.municipality_id","p.account_status='active'","public.enqueue_notification_v1(NEW.author_id","AFTER UPDATE OF status","FROM PUBLIC,authenticated,anonymous"])expect(sql).toContain(rule);
  expect(sql).toContain("protocol-fee-v150:");
  expect(sql).toContain("alvaras?secao=detalhe&id=");
  expect(sql).toContain("O Financeiro confirmou o pagamento documentalmente.");
  expect(sql).not.toMatch(/UPDATE\s+public\.municipal_protocol_fee_v141|DELETE\s+FROM|next_tenant_protocol_number/i);
 });
});
