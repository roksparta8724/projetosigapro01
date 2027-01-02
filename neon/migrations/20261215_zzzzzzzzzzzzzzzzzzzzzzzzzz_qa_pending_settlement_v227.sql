-- V227. Match production's pending-state gate on both sandbox settlement paths.
-- Preserve existing worker grants and skip environments without the QA workers.
DO $migration$
DECLARE
  fn regprocedure;
  source_sql text;
  gate constant text := $gate$  -- A late notification for a superseded guide requires reconciliation.
  IF g.paid IS DISTINCT FROM false OR lower(coalesce(g.status,'')) NOT IN
     ('pendente','pending','aguardando_pagamento') THEN
    RETURN jsonb_build_object('status','manual_review','matched',true);
  END IF;

$gate$;
  marker constant text := '  INSERT INTO public.mp_qa_settlement_evidence_v1';
  old_filter constant text := $old$status NOT IN
    ('compensada','paid','pago','confirmed','confirmado')$old$;
  new_filter constant text := $new$lower(coalesce(status,'')) IN ('pendente','pending','aguardando_pagamento')$new$;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    to_regprocedure('public.mp_qa_boleto_webhook_settle_v177(uuid,uuid,text,text,numeric,text,text,text,numeric,numeric)'),
    to_regprocedure('public.mp_qa_webhook_settle_v1(uuid,uuid,text,text,numeric,text,text,text,numeric,numeric)')
  ] LOOP
    IF fn IS NULL THEN CONTINUE; END IF;
    source_sql := pg_catalog.pg_get_functiondef(fn);
    IF strpos(source_sql, gate || marker)>0 AND strpos(source_sql,new_filter)>0 THEN CONTINUE; END IF;
    IF strpos(source_sql,marker)=0 OR strpos(source_sql,old_filter)=0 OR strpos(source_sql,gate)>0 THEN
      RAISE EXCEPTION 'Unexpected QA settlement definition for %', fn;
    END IF;
    EXECUTE replace(replace(source_sql,marker,gate || marker),old_filter,new_filter);
  END LOOP;
END
$migration$;
