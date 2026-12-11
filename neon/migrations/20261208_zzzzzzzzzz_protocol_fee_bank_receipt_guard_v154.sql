BEGIN;
-- Defense in depth: the status alone is not proof of bank settlement.
CREATE OR REPLACE FUNCTION private.protocol_fee_require_bank_receipt_v154() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $require$
BEGIN
 IF NEW.status='bank_confirmed' AND NOT EXISTS(
  SELECT 1 FROM public.protocol_fee_bank_receipts_v154 b WHERE b.municipality_id=NEW.municipality_id AND b.module=NEW.module AND b.request_id=NEW.request_id
  AND b.guide_reference=NEW.guide_reference AND b.guide_sha256=NEW.guide_sha256 AND b.amount_cents=NEW.amount_cents AND NEW.paid_cents=b.amount_cents AND NEW.settlement_reference='MP:'||b.payment_id
  AND NEW.payment_method IN (b.method,'both')
 ) THEN RAISE EXCEPTION 'A baixa bancária exige recibo bancário vinculado ao expediente.' USING ERRCODE='23514';END IF;
 IF TG_OP='UPDATE' AND OLD.status='bank_confirmed' AND NEW.status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION 'A baixa bancária confirmada exige procedimento formal de estorno.' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $require$;
REVOKE ALL ON FUNCTION private.protocol_fee_require_bank_receipt_v154() FROM PUBLIC,anonymous,authenticated;
DO $trigger$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.municipal_protocol_fee_v141'::regclass AND tgname='protocol_fee_require_bank_receipt_v154' AND NOT tgisinternal) THEN
 CREATE TRIGGER protocol_fee_require_bank_receipt_v154 BEFORE INSERT OR UPDATE ON public.municipal_protocol_fee_v141 FOR EACH ROW EXECUTE FUNCTION private.protocol_fee_require_bank_receipt_v154();
 END IF;
END $trigger$;
COMMIT;
