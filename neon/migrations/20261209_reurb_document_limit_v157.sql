BEGIN;
-- REURB only: accommodate the maximum configured checklist and supplementary evidence.
DO $reurb_limit$
DECLARE ddl text; old_guard constant text:='WHERE case_id=c.id)>=20'; new_guard constant text:='WHERE case_id=c.id)>=60';
BEGIN
 SELECT pg_get_functiondef('public.municipal_reurb_v157(uuid,text,jsonb)'::regprocedure) INTO ddl;
 IF strpos(ddl,new_guard)>0 AND strpos(ddl,'Limite de 60 anexos por requerimento de REURB.')>0 THEN RETURN; END IF;
 IF strpos(ddl,old_guard)=0 OR strpos(ddl,'Limite de 20 anexos por requerimento.')=0 THEN RAISE EXCEPTION 'REURB V157 attachment guard not recognized; migration stopped.'; END IF;
 EXECUTE replace(replace(ddl,old_guard,new_guard),'Limite de 20 anexos por requerimento.','Limite de 60 anexos por requerimento de REURB.');
END $reurb_limit$;
COMMIT;
