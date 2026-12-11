-- V175: align fee policy availability with V155 financial readiness. No grants or operational settlement changes.
DO $migration$
DECLARE original text; changed text; target regprocedure;
BEGIN
 FOREACH target IN ARRAY ARRAY['public.municipal_protocol_fee_v141(uuid,text,jsonb)'::regprocedure,'public.municipal_service_v1(uuid,text,jsonb)'::regprocedure] LOOP
 original:=pg_get_functiondef(target);
 changed:=replace(original,$old$NOT EXISTS(SELECT 1 FROM public.profiles u JOIN public.departments z ON z.id=u.department_id AND z.municipality_id=m AND z.is_active WHERE u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND upper(z.code) IN ('FIN','TRIB') AND u.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor'))$old$,$new$NOT EXISTS(SELECT 1 FROM private.protocol_fee_finance_recipients_v155(m))$new$);
 IF original=changed THEN
  IF position('NOT EXISTS(SELECT 1 FROM private.protocol_fee_finance_recipients_v155(m))' IN original)>0 THEN CONTINUE; END IF;
  RAISE EXCEPTION 'V175: expected policy readiness predicate not found';
 END IF;
 EXECUTE changed;
 END LOOP;
END $migration$;
