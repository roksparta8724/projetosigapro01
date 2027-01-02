-- Permanent family number and subnumber; existing official numbers and signed snapshots remain unchanged.
BEGIN;
ALTER TABLE public.municipal_ti_documents ADD COLUMN IF NOT EXISTS expediente_number bigint, ADD COLUMN IF NOT EXISTS expediente_year integer, ADD COLUMN IF NOT EXISTS expediente_sequence integer;

WITH RECURSIVE family AS (
 SELECT d.id,d.municipality_id,d.id AS root_id,d.number AS root_number,extract(year from d.created_at AT TIME ZONE 'America/Sao_Paulo')::int AS root_year,d.created_at,ARRAY[d.id] AS visited FROM public.municipal_ti_documents d WHERE d.parent_id IS NULL
 UNION ALL SELECT c.id,c.municipality_id,f.root_id,f.root_number,f.root_year,c.created_at,f.visited||c.id FROM family f JOIN public.municipal_ti_documents c ON c.parent_id=f.id AND c.municipality_id=f.municipality_id WHERE NOT c.id=ANY(f.visited)
), numbering AS (SELECT id,root_number,root_year,(row_number() OVER(PARTITION BY municipality_id,root_id ORDER BY (id<>root_id),created_at,id)-1)::int AS seq FROM family)
UPDATE public.municipal_ti_documents d SET expediente_number=n.root_number,expediente_year=n.root_year,expediente_sequence=n.seq FROM numbering n WHERE d.id=n.id AND d.expediente_number IS NULL;

DO $check$ BEGIN IF EXISTS(SELECT 1 FROM public.municipal_ti_documents WHERE expediente_number IS NULL OR expediente_year IS NULL OR expediente_sequence IS NULL) THEN RAISE EXCEPTION 'Expediente sem origem válida: regularize o vínculo antes de numerar'; END IF; END $check$;

ALTER TABLE public.municipal_ti_documents ALTER COLUMN expediente_number SET NOT NULL, ALTER COLUMN expediente_year SET NOT NULL, ALTER COLUMN expediente_sequence SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS municipal_expedient_sequence_v49 ON public.municipal_ti_documents(municipality_id,expediente_number,expediente_year,expediente_sequence);

CREATE OR REPLACE FUNCTION private.assign_expedient_number_v49() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $fn$
DECLARE parent public.municipal_ti_documents%rowtype;
BEGIN
 IF TG_OP='UPDATE' THEN
 IF NEW.expediente_number IS DISTINCT FROM OLD.expediente_number OR NEW.expediente_year IS DISTINCT FROM OLD.expediente_year OR NEW.expediente_sequence IS DISTINCT FROM OLD.expediente_sequence OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.municipality_id IS DISTINCT FROM OLD.municipality_id THEN RAISE EXCEPTION 'A numeração do expediente é permanente.' USING ERRCODE='23514'; END IF;
 RETURN NEW; END IF;
 IF NEW.parent_id IS NULL THEN NEW.expediente_number:=NEW.number;NEW.expediente_year:=extract(year from NEW.created_at AT TIME ZONE 'America/Sao_Paulo')::int;NEW.expediente_sequence:=0;
 ELSE
 SELECT * INTO parent FROM public.municipal_ti_documents WHERE id=NEW.parent_id AND municipality_id=NEW.municipality_id;
 IF parent.id IS NULL THEN RAISE EXCEPTION 'Origem do expediente inválida.' USING ERRCODE='23514';END IF;
 NEW.expediente_number:=parent.expediente_number;NEW.expediente_year:=parent.expediente_year;
 PERFORM pg_advisory_xact_lock(hashtextextended('expedient:'||NEW.municipality_id::text||':'||NEW.expediente_number::text||':'||NEW.expediente_year::text,0));
 SELECT coalesce(max(d.expediente_sequence),0)+1 INTO NEW.expediente_sequence FROM public.municipal_ti_documents d WHERE d.municipality_id=NEW.municipality_id AND d.expediente_number=NEW.expediente_number AND d.expediente_year=NEW.expediente_year;
 END IF;RETURN NEW;
END $fn$;

REVOKE ALL ON FUNCTION private.assign_expedient_number_v49() FROM PUBLIC,authenticated;

DO $trigger$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.municipal_ti_documents'::regclass AND tgname='assign_expedient_number_v49') THEN CREATE TRIGGER assign_expedient_number_v49 BEFORE INSERT OR UPDATE OF expediente_number,expediente_year,expediente_sequence,parent_id,municipality_id ON public.municipal_ti_documents FOR EACH ROW EXECUTE FUNCTION private.assign_expedient_number_v49(); END IF; END $trigger$;

DO $rpc$ DECLARE source text; BEGIN
SELECT pg_get_functiondef('public.municipal_ti_workspace_v1(uuid,text,jsonb)'::regprocedure) INTO source;
IF position('z.expediente_sequence' in source)=0 THEN
IF position('t.created_at,t.author_context,t.recipient_context FROM public.municipal_ti_documents t' in source)=0 OR position('z.created_at,(jsonb_build_array' in source)=0 THEN RAISE EXCEPTION 'V49: contrato de peças divergente';END IF;
source:=replace(source,'t.created_at,t.author_context,t.recipient_context FROM public.municipal_ti_documents t','t.created_at,t.author_context,t.recipient_context,t.expediente_number,t.expediente_year,t.expediente_sequence FROM public.municipal_ti_documents t');
source:=replace(source,'z.created_at,(jsonb_build_array','z.created_at,z.expediente_number,z.expediente_year,z.expediente_sequence,(jsonb_build_array');
EXECUTE source;END IF;END $rpc$;
COMMIT;
