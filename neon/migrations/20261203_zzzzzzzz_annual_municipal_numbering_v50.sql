-- Annual numbering with independent municipality counters and immutable subnumbers.
BEGIN;
CREATE TABLE IF NOT EXISTS private.municipal_expedient_year_counters_v50(municipality_id uuid NOT NULL REFERENCES public.municipalities(id),year integer NOT NULL CHECK(year BETWEEN 2000 AND 9999),last_value bigint NOT NULL CHECK(last_value>=0),PRIMARY KEY(municipality_id,year));

CREATE TABLE IF NOT EXISTS private.municipal_expedient_piece_counters_v50(municipality_id uuid NOT NULL REFERENCES public.municipalities(id),year integer NOT NULL,expedient_number bigint NOT NULL,last_value integer NOT NULL CHECK(last_value>=0),PRIMARY KEY(municipality_id,year,expedient_number));

ALTER TABLE private.municipal_expedient_year_counters_v50 ENABLE ROW LEVEL SECURITY;

ALTER TABLE private.municipal_expedient_piece_counters_v50 ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.municipal_expedient_year_counters_v50,private.municipal_expedient_piece_counters_v50 FROM PUBLIC,authenticated;

LOCK TABLE public.municipal_ti_documents IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO private.municipal_expedient_year_counters_v50(municipality_id,year,last_value) SELECT municipality_id,expediente_year,max(expediente_number) FROM public.municipal_ti_documents GROUP BY municipality_id,expediente_year ON CONFLICT(municipality_id,year) DO UPDATE SET last_value=greatest(municipal_expedient_year_counters_v50.last_value,excluded.last_value);

INSERT INTO private.municipal_expedient_piece_counters_v50(municipality_id,year,expedient_number,last_value) SELECT municipality_id,expediente_year,expediente_number,max(expediente_sequence) FROM public.municipal_ti_documents GROUP BY municipality_id,expediente_year,expediente_number ON CONFLICT(municipality_id,year,expedient_number) DO UPDATE SET last_value=greatest(municipal_expedient_piece_counters_v50.last_value,excluded.last_value);

CREATE OR REPLACE FUNCTION private.assign_expedient_number_v49() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $fn$
DECLARE parent public.municipal_ti_documents%rowtype;
BEGIN
 IF TG_OP='UPDATE' THEN
 IF NEW.expediente_number IS DISTINCT FROM OLD.expediente_number OR NEW.expediente_year IS DISTINCT FROM OLD.expediente_year OR NEW.expediente_sequence IS DISTINCT FROM OLD.expediente_sequence OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.municipality_id IS DISTINCT FROM OLD.municipality_id THEN RAISE EXCEPTION 'A numeração do expediente é permanente.' USING ERRCODE='23514'; END IF;
 RETURN NEW; END IF;
 IF NEW.parent_id IS NULL THEN
 NEW.expediente_year:=extract(year from clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::int;
 INSERT INTO private.municipal_expedient_year_counters_v50(municipality_id,year,last_value) VALUES(NEW.municipality_id,NEW.expediente_year,1)
 ON CONFLICT(municipality_id,year) DO UPDATE SET last_value=municipal_expedient_year_counters_v50.last_value+1 RETURNING last_value INTO NEW.expediente_number;
 NEW.expediente_sequence:=0;
 ELSE
 SELECT * INTO parent FROM public.municipal_ti_documents WHERE id=NEW.parent_id AND municipality_id=NEW.municipality_id;
 IF parent.id IS NULL THEN RAISE EXCEPTION 'Origem do expediente inválida.' USING ERRCODE='23514';END IF;
 NEW.expediente_number:=parent.expediente_number;NEW.expediente_year:=parent.expediente_year;
 INSERT INTO private.municipal_expedient_piece_counters_v50(municipality_id,year,expedient_number,last_value) VALUES(NEW.municipality_id,NEW.expediente_year,NEW.expediente_number,1)
 ON CONFLICT(municipality_id,year,expedient_number) DO UPDATE SET last_value=municipal_expedient_piece_counters_v50.last_value+1 RETURNING last_value INTO NEW.expediente_sequence;
 END IF;RETURN NEW;
END $fn$;

DO $annual$ DECLARE fn regprocedure; source text; patched text;
BEGIN
 FOREACH fn IN ARRAY ARRAY['public.generate_process_protocol()'::regprocedure,'public.officialize_preprotocol_v1(uuid,uuid)'::regprocedure,'public.municipal_service_v1(uuid,text,jsonb)'::regprocedure] LOOP
 SELECT pg_get_functiondef(fn) INTO source;
 patched:=replace(source,'extract(year from current_date)::integer','extract(year from clock_timestamp() AT TIME ZONE ''America/Sao_Paulo'')::integer');
 IF patched<>source THEN EXECUTE patched; ELSIF position('America/Sao_Paulo' in source)=0 THEN RAISE EXCEPTION 'Contrato anual divergente: %',fn; END IF;
 END LOOP;
 SELECT pg_get_functiondef('public.next_tenant_protocol_number(uuid,text,integer)'::regprocedure) INTO source;
 patched:=replace(source,'lpad(_next_value::text,5,''0'')','lpad(_next_value::text,greatest(5,length(_next_value::text)),''0'')');
 IF patched<>source THEN EXECUTE patched; ELSIF position('greatest(5,length(_next_value::text))' in source)=0 THEN RAISE EXCEPTION 'Contrato de contador divergente'; END IF;
END $annual$;
COMMIT;
