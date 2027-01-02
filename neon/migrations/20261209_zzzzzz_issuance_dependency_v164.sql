BEGIN;
-- All advertised issuance workflows require the existing operational signature.
-- No prices, quotas or assignments are changed. General Documental remains excluded.
UPDATE public.plans SET modules_included=modules_included||'["Assinatura"]'::jsonb,updated_at=clock_timestamp()
WHERE code IN ('plan-basic','plan-pro') AND is_active
AND modules_included @> '["Escopo municipal v1"]'::jsonb
AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(modules_included) x WHERE public.normalize_plan_module_key_v1(x)='assinatura');
CREATE OR REPLACE FUNCTION private.guard_municipal_issuance_dependency_v164()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private AS $dep$
DECLARE modules text[];
BEGIN
 SELECT coalesce(array_agg(public.normalize_plan_module_key_v1(x)),'{}'::text[]) INTO modules FROM jsonb_array_elements_text(coalesce(NEW.modules_included,'[]'::jsonb)) x;
 IF 'escopo municipal v1'=ANY(modules) AND modules && ARRAY['alvaras de obras','alvaras diversos','vigilancia sanitaria','habitacao e reurb']::text[] AND NOT ('assinatura'=ANY(modules)) THEN
  RAISE EXCEPTION 'A assinatura operacional é necessária para os módulos de emissão licenciados.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $dep$;
REVOKE ALL ON FUNCTION private.guard_municipal_issuance_dependency_v164() FROM PUBLIC;
CREATE OR REPLACE TRIGGER guard_municipal_issuance_dependency_v164 BEFORE INSERT OR UPDATE OF modules_included ON public.plans FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_issuance_dependency_v164();
COMMIT;
