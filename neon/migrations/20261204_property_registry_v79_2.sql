BEGIN;
DO $patch$ DECLARE s text; BEGIN SELECT pg_get_functiondef('public.municipal_registry_ingest_v43(uuid,text,jsonb)'::regprocedure) INTO s;IF position('FROM jsonb_object_keys(holder) k WHERE k NOT IN' in s)>0 THEN s:=replace(s,'FROM jsonb_object_keys(holder) k WHERE k NOT IN','FROM jsonb_object_keys(holder) AS keys(key_name) WHERE keys.key_name NOT IN');EXECUTE s;END IF;IF position('FROM jsonb_object_keys(holder) AS keys(key_name) WHERE keys.key_name NOT IN' in s)=0 THEN RAISE EXCEPTION 'Validação cadastral divergente';END IF;END $patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
