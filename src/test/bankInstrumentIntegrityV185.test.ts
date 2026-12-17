import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const sql=readFileSync("neon/migrations/20261211_zzzz_bank_instrument_integrity_v185.sql","utf8");
describe("V185 — instrumento bancário coerente sem compensação artificial",()=>{
 it("preserva atestado do servidor e diferencia boleto de PIX",()=>{
  expect(sql).toContain("public.persist_payment_guide_provider_charge_v2");
  expect(sql).toContain("Guia PIX não pode receber instrumento boleto");
  expect(sql).toContain("payment_method=CASE WHEN");
  expect(sql).toContain("THEN 'boleto' ELSE payment_method END");
  expect(sql).toContain("bank_payment_id IS DISTINCT FROM");
  expect(sql).not.toMatch(/paid\s*=\s*true|status\s*=\s*'compensada'/i);
 });
 it("não instala infraestrutura QA na produção",()=>{
  expect(sql).toContain("IF target IS NULL THEN CONTINUE");
  expect(sql).not.toMatch(/CREATE ROLE|GRANT EXECUTE|PM-2026/);
 });
});
