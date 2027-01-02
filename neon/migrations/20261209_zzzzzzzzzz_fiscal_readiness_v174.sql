BEGIN;
-- Amend only the existing readiness response. The document, event, attachment,
-- idempotency, access-control and tramitation branches are retained verbatim.
DO $migration$
DECLARE definition text; old_context constant text := $old$IF a='context' THEN RETURN jsonb_build_object('mode',CASE WHEN external THEN 'external' ELSE 'fiscal' END,'ready',units=1,'unit','Fiscalização'); END IF;$old$;
 new_context constant text := $new$IF a='context' THEN
  IF external AND units=1 THEN
   BEGIN
    PERFORM public.assert_municipality_entitlement_v1(m,'module:Escopo municipal v1',0);
    PERFORM public.assert_municipality_entitlement_v1(m,'module:Fiscalização',0);
   EXCEPTION WHEN raise_exception OR insufficient_privilege THEN
    RETURN jsonb_build_object('mode','external','ready',false,'unit','Fiscalização','reason','A abertura de novos atendimentos depende da contratação e habilitação do módulo Fiscalização.');
   END;
  END IF;
  RETURN jsonb_build_object('mode',CASE WHEN external THEN 'external' ELSE 'fiscal' END,'ready',units=1,'unit','Fiscalização');
 END IF;$new$;
BEGIN
 definition:=pg_get_functiondef('public.citizen_fiscal_channel_v46(uuid,text,jsonb)'::regprocedure);
 IF position(new_context in definition)>0 THEN RETURN; END IF;
 IF (length(definition)-length(replace(definition,old_context,'')))/length(old_context)<>1 THEN
  RAISE EXCEPTION 'Canal fiscal alterado: revisão manual necessária para preservar o fluxo existente.';
 END IF;
 EXECUTE replace(definition,old_context,new_context);
END $migration$;
COMMIT;
