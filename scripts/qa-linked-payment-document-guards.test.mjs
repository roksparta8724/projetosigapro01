import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const sql=readFileSync("neon/migrations/20261130_zzz_linked_payment_and_valid_documents_v1.sql","utf8");
test("linked guide settlement must match its paid flag, legacy unlinked rows are preserved",()=>{assert.match(sql,/process_id IS NULL OR coalesce\(paid,false\) =/);assert.match(sql,/VALIDATE CONSTRAINT payment_guides_linked_settlement_consistent_v1/);});
test("both automatic and manual document checks reject invalidated documents and placeholder paths",()=>{assert.match(sql,/d\.is_valid IS TRUE AND d\.invalidated_at IS NULL/);assert.match(sql,/doc\.is_valid IS TRUE AND doc\.invalidated_at IS NULL/);assert.ok(!sql.includes("preview_url"));assert.match(sql,/file_path NOT LIKE 'pending\/%'/);});
