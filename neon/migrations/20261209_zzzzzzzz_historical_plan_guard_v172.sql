BEGIN;
-- Archive the three obsolete seed offers logically, not by deleting any records.
CREATE OR REPLACE FUNCTION private.guard_historical_plan_catalog_v172()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private AS $guard$
BEGIN
 IF NEW.code IN ('starter-governo','growth-governo','enterprise-governo')
 AND (NEW.is_active OR NEW.is_public OR NEW.is_visible_in_master) THEN
  RAISE EXCEPTION 'Registro comercial histórico: não pode ser reativado ou publicado.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION private.guard_historical_plan_catalog_v172() FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE TRIGGER guard_historical_plan_catalog_v172 BEFORE INSERT OR UPDATE OF code,is_active,is_public,is_visible_in_master ON public.plans FOR EACH ROW EXECUTE FUNCTION private.guard_historical_plan_catalog_v172();

CREATE OR REPLACE FUNCTION private.guard_historical_plan_assignment_v172()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $guard$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.plan_id IS NOT DISTINCT FROM OLD.plan_id AND NEW.municipality_id IS NOT DISTINCT FROM OLD.municipality_id THEN RETURN NEW; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.plans p WHERE p.id=NEW.plan_id AND p.code IN ('starter-governo','growth-governo','enterprise-governo')) AND NOT EXISTS(SELECT 1 FROM public.client_plan_assignments a WHERE a.municipality_id=NEW.municipality_id AND a.plan_id=NEW.plan_id) THEN
  RAISE EXCEPTION 'Planos históricos não estão disponíveis para novos vínculos.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION private.guard_historical_plan_assignment_v172() FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE TRIGGER guard_historical_plan_assignment_v172 BEFORE INSERT OR UPDATE OF plan_id,municipality_id ON public.client_plan_assignments FOR EACH ROW EXECUTE FUNCTION private.guard_historical_plan_assignment_v172();
COMMIT;
