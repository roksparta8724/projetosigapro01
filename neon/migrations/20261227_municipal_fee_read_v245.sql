-- A JSON null from a client must behave like an omitted SQL argument.
DO $fix$
DECLARE def text:=pg_get_functiondef('public.municipal_fee_settings_v244(uuid,jsonb)'::regprocedure);
BEGIN
 IF position('payload:=nullif(payload' in def)=0 THEN
   IF position('IF payload IS NOT NULL THEN' in def)=0 THEN RAISE EXCEPTION 'Unexpected fee procedure'; END IF;
   EXECUTE replace(def,'IF payload IS NOT NULL THEN',$body$payload:=nullif(payload,'null'::jsonb);
 IF payload IS NOT NULL THEN$body$);
 END IF;
END $fix$;
NOTIFY pgrst,'reload schema';
