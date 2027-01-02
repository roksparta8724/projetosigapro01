import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {fiscalProtocol} from "@/lib/fiscalReceipt";
describe("Atendimento fiscal protocolado V52",()=>{
 it("preserva o número original e o ano de registro no horário da prefeitura",()=>{
  expect(fiscalProtocol({number:1,created_at:"2026-12-03T19:39:18Z"})).toBe("FISC-000001/2026");
  expect(fiscalProtocol({number:"1000000",created_at:"2027-01-01T01:00:00Z"})).toBe("FISC-1000000/2026");
 });
 it("encaminha a manifestação sem ampliar a autorização da unidade ou expor conteúdo na notificação",()=>{
  const sql=readFileSync("neon/migrations/20261203_zzzz_citizen_fiscal_delivery_v52.sql","utf8");
  expect(sql).toContain("p.department_id=c.unit_id");
  expect(sql).toContain("p.municipality_id=c.municipality_id");
  expect(sql).toContain("c.author_id=p.id");
  expect(sql).toContain("public.has_tenant_access(m) IS DISTINCT FROM true");
  expect(sql).toContain("AFTER INSERT ON private.citizen_fiscal_events_v46");
  expect(sql).toContain("'citizen-fiscal-v52:'||e.id::text");
  expect(sql).toContain("PERFORM private.citizen_fiscal_notify_event_v52(event_id)");
  expect(sql).not.toContain("DROP TABLE");
 });
 it("liga fila, notificação e comprovante ao mesmo atendimento",()=>{
  const page=readFileSync("src/pages/saas/CitizenFiscalChannelPage.tsx","utf8");
  const nav=readFileSync("src/components/platform/PortalFrame.tsx","utf8");
  expect(page).toContain('get("atendimento")');
  expect(page).toContain('rpc<Detail>("detail",{id:deepLink})');
  expect(page).toContain('rpc<FiscalReceiptData>("receipt",{id})');
  expect(page).toContain('downloadFiscalReceipt(data,m)');
  expect(page).toContain('data.institution?.municipalityId!==m');
  expect(page).toContain('rpc<Counts>("summary",{archived:archiveView,unitArchived:unitArchive,natureFilter,categoryFilter})');
  expect(nav).toContain('to:"/prefeitura/fiscalizacao/atendimentos",label:"Manifestações do cidadão"');
 });
});
