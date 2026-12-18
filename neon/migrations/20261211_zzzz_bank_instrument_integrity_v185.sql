-- V185: keep boleto instrument metadata consistent with the provider response.
-- Does not create orders, settle guides, rewrite originals or enable QA in production.
BEGIN;
DO $migration$
DECLARE target regprocedure; original text; changed text; guard_sql text; method_sql text; anchor text;
BEGIN
 FOREACH target IN ARRAY ARRAY[to_regprocedure('public.persist_payment_guide_provider_charge_v2(uuid,text,jsonb)'),to_regprocedure('public.qa_persist_payment_guide_provider_charge_v1(uuid,text,jsonb)')] LOOP
  IF target IS NULL THEN CONTINUE;END IF; -- QA RPC is intentionally absent in production.
  original:=pg_get_functiondef(target);
  IF position('V185_INSTRUMENT_GUARD' IN original)>0 THEN CONTINUE;END IF;
  IF target=to_regprocedure('public.persist_payment_guide_provider_charge_v2(uuid,text,jsonb)') THEN
   guard_sql:=$g$ -- V185_INSTRUMENT_GUARD: validated provider attestation remains mandatory.
 IF nullif(btrim(g.bank_payment_id),'') IS NOT NULL AND nullif(btrim(_charge->>'paymentId'),'') IS NOT NULL AND g.bank_payment_id IS DISTINCT FROM _charge->>'paymentId' THEN RAISE EXCEPTION 'Guia já vinculada a outro pagamento bancário.';END IF;
 IF coalesce(_charge->>'barcodeContent','') ~ '^[0-9]{44}$' AND coalesce(_charge->>'digitableLine','') ~ '^[0-9]{47,48}$' AND nullif(btrim(g.pix_code),'') IS NOT NULL THEN RAISE EXCEPTION 'Guia PIX não pode receber instrumento boleto.';END IF;
 $g$;
   method_sql:=$m$   payment_method=CASE WHEN coalesce(_charge->>'barcodeContent','') ~ '^[0-9]{44}$' AND coalesce(_charge->>'digitableLine','') ~ '^[0-9]{47,48}$' THEN 'boleto' ELSE payment_method END,
$m$;
   anchor:=$a$   payment_provider='mercado_pago',provider_environment=_charge->>'environment',$a$;
  ELSE
   guard_sql:=$g$ -- V185_INSTRUMENT_GUARD: isolated QA, never proof of compensation.
 IF nullif(btrim(v_guide.bank_payment_id),'') IS NOT NULL AND nullif(btrim(_charge->>'paymentId'),'') IS NOT NULL AND v_guide.bank_payment_id IS DISTINCT FROM _charge->>'paymentId' THEN RAISE EXCEPTION 'Guia já vinculada a outro pagamento bancário.';END IF;
 IF v_provider_barcode ~ '^[0-9]{44}$' AND v_provider_digitable_line ~ '^[0-9]{47,48}$' AND nullif(btrim(v_guide.pix_code),'') IS NOT NULL THEN RAISE EXCEPTION 'Guia PIX não pode receber instrumento boleto.';END IF;
 $g$;
   method_sql:=$m$    payment_method=CASE WHEN v_provider_barcode ~ '^[0-9]{44}$' AND v_provider_digitable_line ~ '^[0-9]{47,48}$' THEN 'boleto' ELSE payment_method END,
$m$;
   anchor:=$a$    provider_environment='test',$a$;
  END IF;
  IF position('UPDATE public.payment_guides SET' IN original)=0 OR position(anchor IN original)=0 THEN RAISE EXCEPTION 'V185: contrato de cobrança mudou, revisão necessária.';END IF;
  changed:=replace(original,'UPDATE public.payment_guides SET',guard_sql||'UPDATE public.payment_guides SET');
  changed:=replace(changed,anchor,anchor||chr(10)||method_sql);
  EXECUTE changed;
 END LOOP;
END $migration$;
COMMIT;
