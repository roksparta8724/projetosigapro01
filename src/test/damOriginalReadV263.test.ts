import {readFileSync} from "node:fs";
import {describe,it,expect} from "vitest";
const sql=readFileSync("neon/migrations/20261228_v263_dam_original_read_parity.sql","utf8");
describe("V263 canonical DAM original read parity",()=>{
 it("reuses canonical guide access without a production dependency on the QA helper",()=>{
  expect(sql).toContain("authorized:=public.get_payment_guide_original_v1(g.municipality_id,g.guide_number)");
  expect(sql).not.toContain("qa_pending_dam_municipal_staff_access_v1");
  expect(sql).toContain("IF public.current_profile_id() IS NULL THEN RETURN false; END IF");
  expect(sql).toContain("authorized IS NOT NULL");
  for(const field of ["id","municipality_id","process_id","original_pdf_key","original_pdf_sha256"])expect(sql).toContain("authorized->>'"+field+"' IS NOT DISTINCT FROM g."+field);
 });
 it("restricts the signed URL to exact tenant, process, guide, key and SHA",()=>{
  for(const token of ["id=_guide_id AND municipality_id=_municipality_id AND process_id=_process_id","p.tenant_id=g.municipality_id","p.municipality_id=g.municipality_id","g.original_pdf_key IS DISTINCT FROM _object_key","g.original_pdf_sha256 !~ '^[a-f0-9]{64}$'","g.process_id||'/dam-originals/'||g.id||'/'||g.original_pdf_sha256||'.pdf'"])expect(sql).toContain(token);
  expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.authorize_payment_guide_original_read_v1(uuid,uuid,uuid,text) TO authenticated");
  expect(sql).not.toMatch(/\b(?:UPDATE|DELETE FROM|INSERT INTO)\s+public\.payment_guides\b/i);
 });
});
