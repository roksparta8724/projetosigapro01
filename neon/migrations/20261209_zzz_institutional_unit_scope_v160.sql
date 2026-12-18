BEGIN;
-- Institutional reference units may exist outside the licensed operational quota.
-- Serialize activations with the existing organogram RPC and reject new assignments
-- to inactive or foreign units. Do not rewrite current municipal records.
CREATE OR REPLACE FUNCTION private.guard_institutional_unit_v160()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,private SET row_security TO off AS $guard$
BEGIN
 IF TG_TABLE_NAME='departments' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('municipal-organogram:'||NEW.municipality_id::text,0));
  IF TG_OP='UPDATE' THEN
   IF NEW.municipality_id IS DISTINCT FROM OLD.municipality_id THEN
    RAISE EXCEPTION 'A unidade não pode mudar de Prefeitura.' USING ERRCODE='42501';
   END IF;
   IF OLD.is_active AND NOT NEW.is_active AND (
      EXISTS(SELECT 1 FROM public.profiles p WHERE p.department_id=OLD.id AND p.municipality_id=OLD.municipality_id AND p.deleted_at IS NULL AND p.account_status='active')
      OR EXISTS(SELECT 1 FROM public.municipal_staff_assignments a WHERE a.department_id=OLD.id AND a.municipality_id=OLD.municipality_id AND a.is_active)
   ) THEN RAISE EXCEPTION 'Redistribua ou revogue as lotações ativas antes de desativar esta unidade.' USING ERRCODE='42501'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='profiles' THEN
  IF TG_OP='UPDATE' THEN
   IF NEW.department_id IS NOT DISTINCT FROM OLD.department_id AND NEW.municipality_id IS NOT DISTINCT FROM OLD.municipality_id
     AND NEW.account_status IS NOT DISTINCT FROM OLD.account_status THEN RETURN NEW; END IF;
  END IF;
  IF NEW.department_id IS NULL OR NEW.account_status IS DISTINCT FROM 'active' THEN RETURN NEW; END IF;
 ELSIF TG_TABLE_NAME='municipal_staff_assignments' THEN
  IF NOT NEW.is_active THEN RETURN NEW; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('municipal-organogram:'||NEW.municipality_id::text,0));
 IF NOT EXISTS(SELECT 1 FROM public.departments d WHERE d.id=NEW.department_id AND d.municipality_id=NEW.municipality_id AND d.is_active) THEN
  RAISE EXCEPTION 'Lotação operacional exige unidade ativa da mesma Prefeitura.' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION private.guard_institutional_unit_v160() FROM PUBLIC;
CREATE OR REPLACE TRIGGER aaa_institutional_unit_v160
 BEFORE INSERT OR UPDATE OF is_active,municipality_id ON public.departments FOR EACH ROW EXECUTE FUNCTION private.guard_institutional_unit_v160();
CREATE OR REPLACE TRIGGER guard_institutional_profile_v160
 BEFORE INSERT OR UPDATE OF department_id,municipality_id,account_status ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.guard_institutional_unit_v160();
CREATE OR REPLACE TRIGGER guard_institutional_assignment_v160
 BEFORE INSERT OR UPDATE OF department_id,municipality_id,is_active ON public.municipal_staff_assignments FOR EACH ROW EXECUTE FUNCTION private.guard_institutional_unit_v160();
COMMIT;
