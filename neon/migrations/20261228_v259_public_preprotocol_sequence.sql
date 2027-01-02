-- V259: stable readable public references. Internal IDs, bank references and
-- official municipal protocol sequence are never rewritten.
BEGIN;
ALTER TABLE public.processes ADD COLUMN IF NOT EXISTS preprotocol_display_number text;
CREATE TABLE IF NOT EXISTS sigapro_private.preprotocol_display_counters_v259(
 tenant_id uuid NOT NULL, fiscal_year integer NOT NULL,
 last_number bigint NOT NULL CHECK(last_number>=0), PRIMARY KEY(tenant_id,fiscal_year)
);
REVOKE ALL ON sigapro_private.preprotocol_display_counters_v259 FROM PUBLIC,authenticated;
-- Prevent new intake from racing the deterministic assignment of old records.
LOCK TABLE public.processes IN SHARE ROW EXCLUSIVE MODE;
WITH old_refs AS (
 SELECT id,tenant_id,extract(year FROM created_at AT TIME ZONE 'America/Sao_Paulo')::integer AS yr,
 row_number() OVER(PARTITION BY tenant_id,extract(year FROM created_at AT TIME ZONE 'America/Sao_Paulo') ORDER BY created_at,id) AS seq
 FROM public.processes WHERE nullif(btrim(pre_protocol_number),'') IS NOT NULL AND created_at IS NOT NULL
)
UPDATE public.processes p SET preprotocol_display_number=lpad(r.seq::text,greatest(5,length(r.seq::text)),'0')||'/'||r.yr
FROM old_refs r WHERE p.id=r.id AND p.preprotocol_display_number IS NULL;
INSERT INTO sigapro_private.preprotocol_display_counters_v259(tenant_id,fiscal_year,last_number)
SELECT tenant_id,split_part(preprotocol_display_number,'/',2)::integer,max(split_part(preprotocol_display_number,'/',1)::bigint)
FROM public.processes WHERE preprotocol_display_number ~ '^[0-9]{5,}/[0-9]{4}$' GROUP BY 1,2
ON CONFLICT(tenant_id,fiscal_year) DO UPDATE SET last_number=greatest(preprotocol_display_counters_v259.last_number,excluded.last_number);
CREATE UNIQUE INDEX IF NOT EXISTS processes_preprotocol_display_v259 ON public.processes(tenant_id,preprotocol_display_number) WHERE preprotocol_display_number IS NOT NULL;
CREATE OR REPLACE FUNCTION public.assign_preprotocol_display_v259()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','sigapro_private' AS $assign$
DECLARE yr integer; seq bigint;
BEGIN
 IF TG_OP='UPDATE' AND OLD.preprotocol_display_number IS NOT NULL THEN
   IF NEW.preprotocol_display_number IS DISTINCT FROM OLD.preprotocol_display_number OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
     RAISE EXCEPTION 'Identificação pública do pré-protocolo é imutável';
   END IF;
   RETURN NEW;
 END IF;
 IF NEW.preprotocol_display_number IS NOT NULL THEN RAISE EXCEPTION 'Identificação pública é atribuída pelo sistema'; END IF;
 IF nullif(btrim(NEW.pre_protocol_number),'') IS NULL THEN RETURN NEW; END IF;
 yr:=extract(year FROM coalesce(NEW.created_at,clock_timestamp()) AT TIME ZONE 'America/Sao_Paulo')::integer;
 INSERT INTO sigapro_private.preprotocol_display_counters_v259(tenant_id,fiscal_year,last_number)
 VALUES(NEW.tenant_id,yr,1) ON CONFLICT(tenant_id,fiscal_year) DO UPDATE SET last_number=preprotocol_display_counters_v259.last_number+1
 RETURNING last_number INTO seq;
 NEW.preprotocol_display_number:=lpad(seq::text,greatest(5,length(seq::text)),'0')||'/'||yr;
 RETURN NEW;
END $assign$;
REVOKE ALL ON FUNCTION public.assign_preprotocol_display_v259() FROM PUBLIC;
CREATE OR REPLACE TRIGGER assign_preprotocol_display_v259 BEFORE INSERT OR UPDATE OF pre_protocol_number,preprotocol_display_number,tenant_id ON public.processes
FOR EACH ROW EXECUTE FUNCTION public.assign_preprotocol_display_v259();
COMMIT;
NOTIFY pgrst,'reload schema';
