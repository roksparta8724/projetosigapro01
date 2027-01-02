import {describe,it,expect} from "vitest";
import {confirmedFeeQuote,confirmedFeeMutation,feeAllowsSubmit} from "@/lib/protocolFee";
import {readFileSync} from "node:fs";
import {validateInitialFeeReservation} from "../../server/protocol-fee-sandbox-bank";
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

describe("V152 — ensaio bancário da taxa inicial em ambos os módulos",()=>{
 const id="00000000-0000-4000-8000-000000000001",m="00000000-0000-4000-8000-000000000002";
 const charge={module:"servicos" as const,request_id:id,municipality_id:m,reference:"PROTQA-servicos-"+id.replace(/-/g,""),method:"boleto" as const,amount_cents:123,idempotency_key:"00000000-0000-4000-8000-000000000003"};
 it("valida referência, município, módulo, expediente, modalidade e valor congelado",()=>{
  expect(()=>validateInitialFeeReservation(charge,m,"servicos",id)).not.toThrow();
  expect(()=>validateInitialFeeReservation(charge,m,"licencas",id)).toThrow();
  expect(()=>validateInitialFeeReservation({...charge,amount_cents:1.2},m,"servicos",id)).toThrow();
  expect(()=>validateInitialFeeReservation({...charge,reference:"other"},m,"servicos",id)).toThrow();
  expect(()=>validateInitialFeeReservation({...charge,module:"licencas",reference:"PROTQA-licencas-"+id.replace(/-/g,"")},m,"licencas",id)).not.toThrow();
 });
 it("não altera taxas reais e preserva a segregação por município e perfil",()=>{
  const sql=readFileSync("neon/migrations/20261208_zzzzzzz_protocol_fee_sandbox_v152.sql","utf8");
  expect(sql).toContain("environment='test'");expect(sql).toContain("idempotency_key uuid NOT NULL UNIQUE");
  expect(sql).toContain("PRIMARY KEY(module,request_id)");expect(sql).toContain("public.has_tenant_access(m)");
  expect(sql).toContain("f.status<>'awaiting_guide'");expect(sql).toContain("FROM PUBLIC,authenticated,anonymous");
  expect(sql).not.toMatch(/UPDATE\s+public\.municipal_(protocol_fee_v141|service_requests|license_requests_v97)/i);
 });
 it("limita emissão ao ambiente isolado e verifica capacidade antes de emitir",()=>{
  const server=readFileSync("server/protocol-fee-sandbox-bank.ts","utf8");
  expect(server).toContain("currentQaPreview(process.env)");
  expect(server).toContain('connection.environment!=="test"');
  expect(server).toContain("testMercadoPagoToken(connection.token)");
  expect(server).toContain("X-Idempotency-Key");
  expect(server).toContain("fetchMunicipalMpOrder(evidence.orderId,connection.token)");
  const ui=readFileSync("src/pages/saas/UnifiedProtocolFinance.tsx","utf8");
  expect(ui).toContain('import.meta.env.VITE_SIGAPRO_NEON_ISOLATED==="true"');
  expect(ui).toContain("O retorno bancário não libera o protocolo nem quita a taxa real.");
 });
});

describe("V153 — encaminhamento da reserva e preparação administrativa",()=>{
 it("notifica somente destinatários municipais ativos, e aciona a administração se não houver equipe habilitada",()=>{
 const sql=readFileSync("neon/migrations/20261208_zzzzzzzz_protocol_fee_routing_v153.sql","utf8");
 for(const rule of ["NEW.status<>'awaiting_guide'","r.author_id=NEW.author_id","p.id<>actor","p.municipality_id=NEW.municipality_id","tm.tenant_id=NEW.municipality_id","upper(d.code) IN ('FIN','TRIB')","IF notified=0 THEN","AFTER INSERT ON public.municipal_protocol_fee_v141","protocol-fee-v153-unassigned:"])expect(sql).toContain(rule);
 expect(sql).not.toMatch(/UPDATE\s+public\.municipal_protocol_fee_v141|UPDATE\s+public\.profiles|DELETE\s+FROM/i);
 });
 it("oferece os atalhos existentes sem alterar credenciais ou atribuições",()=>{
 const ui=readFileSync("src/components/platform/ProtocolFeePolicy.tsx","utf8");
 expect(ui).toContain('session.role==="prefeitura_admin"');
 expect(ui).toContain('/prefeitura?secao=usuarios');
 expect(ui).toContain('/prefeitura/arrecadacao');
 expect(ui).toContain("não comprova baixa automática");
 });
});

describe("V155 — lotações adicionais e encaminhamento financeiro",()=>{
 it("considera a equipe habilitada sem ampliar permissões de execução",()=>{
  const sql=readFileSync("neon/migrations/20261208_zzzzzzzzzzz_protocol_fee_staff_assignments_v155.sql","utf8");
  for(const rule of ["a.profile_id=p.id","a.municipality_id=m","a.is_active","d.is_active","upper(d.code) IN ('FIN','TRIB')","p.role IN ('analista','financeiro','fiscal','setor_intersetorial')","tm.tenant_id=m","r.profile_id<>actor","FROM private.protocol_fee_finance_recipients_v155(m)","FROM PUBLIC,anonymous,authenticated"])expect(sql).toContain(rule);
  expect(sql).not.toMatch(/UPDATE\\s+public\\.profiles|INSERT\\s+INTO\\s+public\\.municipal_staff_assignments|GRANT\\s+EXECUTE/i);
 });
});
