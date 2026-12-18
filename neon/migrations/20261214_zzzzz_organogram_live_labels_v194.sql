-- V194: keep current institutional roster labels aligned with canonical department UUID.
-- Preserve historical expedientes, signatures, audit events, inactive memberships and permissions.
BEGIN;
CREATE OR REPLACE FUNCTION private.sync_current_department_label_v194()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public SET row_security TO off AS $sync$
BEGIN
 IF NEW.name IS NOT DISTINCT FROM OLD.name THEN RETURN NEW; END IF;
 UPDATE public.tenant_memberships tm
 SET department=NEW.name,updated_at=now()
 FROM public.profiles p
 WHERE p.id=tm.profile_id AND p.municipality_id=NEW.municipality_id
 AND p.department_id=NEW.id AND p.deleted_at IS NULL
 AND tm.tenant_id=NEW.municipality_id AND tm.is_active AND tm.deleted_at IS NULL
 AND (tm.department=OLD.name OR nullif(btrim(tm.department),'') IS NULL);
 RETURN NEW;
END $sync$;
REVOKE ALL ON FUNCTION private.sync_current_department_label_v194() FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE TRIGGER sync_current_department_label_v194
 AFTER UPDATE OF name ON public.departments FOR EACH ROW
 WHEN (OLD.name IS DISTINCT FROM NEW.name)
 EXECUTE FUNCTION private.sync_current_department_label_v194();
COMMIT;
NOTIFY pgrst,'reload schema';
