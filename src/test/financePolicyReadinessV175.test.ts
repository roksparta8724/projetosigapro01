import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
describe("V175: readiness and fee policy share eligible finance recipients",()=>{
 it("reuses V155 without altering settlement or granting permissions",()=>{
 const sql=readFileSync("neon/migrations/20261210_finance_policy_readiness_v175.sql","utf8");
 expect(sql).toContain("NOT EXISTS(SELECT 1 FROM private.protocol_fee_finance_recipients_v155(m))");
 expect(sql).toContain("expected policy readiness predicate not found");
 expect(sql).not.toMatch(/GRANT EXECUTE|UPDATE public\.payment_guides|DELETE FROM/i);
 });
});
