BEGIN;
-- New complaints require the licensed Fiscalização module. Do not alter existing
-- case access, attachment handling, notifications, receipts or transitions.
CREATE OR REPLACE FUNCTION private.guard_citizen_fiscal_scope_v173()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,private SET row_security TO off AS $guard$
BEGIN
 PERFORM public.assert_municipality_entitlement_v1(NEW.municipality_id,'module:Escopo municipal v1',0);
 PERFORM public.assert_municipality_entitlement_v1(NEW.municipality_id,'module:Fiscalização',0);
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION private.guard_citizen_fiscal_scope_v173() FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE TRIGGER guard_citizen_fiscal_scope_v173
 BEFORE INSERT ON private.citizen_fiscal_cases_v46 FOR EACH ROW EXECUTE FUNCTION private.guard_citizen_fiscal_scope_v173();

-- Prevent an obsolete seed code from being renamed to bypass the archive guard.
CREATE OR REPLACE FUNCTION private.guard_historical_plan_catalog_v172()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private AS $guard$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.code IN ('starter-governo','growth-governo','enterprise-governo') AND NEW.code IS DISTINCT FROM OLD.code THEN
   RAISE EXCEPTION 'Código comercial histórico não pode ser renomeado.' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.code IN ('starter-governo','growth-governo','enterprise-governo')
 AND (NEW.is_active OR NEW.is_public OR NEW.is_visible_in_master) THEN
  RAISE EXCEPTION 'Registro comercial histórico: não pode ser reativado ou publicado.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION private.guard_historical_plan_catalog_v172() FROM PUBLIC,authenticated,anonymous;
COMMIT;
