-- Institutional succession: only a unique formally authorized Urbanism successor.
-- Temporary operating-context switches are NOT retirement events.
CREATE TABLE IF NOT EXISTS private.license_succession_retirements_v209(
 municipality_id uuid NOT NULL, profile_id uuid NOT NULL, actor_profile_id uuid NOT NULL,
 retired_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(municipality_id,profile_id)
);
CREATE TABLE IF NOT EXISTS private.license_succession_configuration_audit_v209(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), municipality_id uuid NOT NULL,
 actor_profile_id uuid NOT NULL, source text NOT NULL CHECK(source IN('workflow','policy')),
 previous_authority_id uuid NOT NULL, new_authority_id uuid NOT NULL,
 previous_settings jsonb NOT NULL, new_settings jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON private.license_succession_retirements_v209,private.license_succession_configuration_audit_v209 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.license_formal_urbanism_grant_v209(m uuid,p uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.municipal_department_leadership_v191 a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id WHERE a.municipality_id=m AND a.profile_id=p AND a.is_active AND a.urbanism_authorized AND a.kind IN('diretoria','secretaria') AND d.is_active AND private.is_urbanism_leadership_unit_v200(m,d.id))
 OR EXISTS(SELECT 1 FROM public.municipal_authority_designations a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id WHERE a.municipality_id=m AND a.profile_id=p AND a.is_active AND a.urbanism_authorized AND a.authority_kind IN('diretoria','secretaria') AND d.is_active)
$f$;
CREATE OR REPLACE FUNCTION private.license_retired_authority_v209(m uuid,p uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.profiles z WHERE z.municipality_id=m AND z.id=p AND (
  z.deleted_at IS NOT NULL OR z.account_status IS DISTINCT FROM 'active'
  OR ((EXISTS(SELECT 1 FROM private.license_succession_retirements_v209 t WHERE t.municipality_id=m AND t.profile_id=p)
    OR EXISTS(SELECT 1 FROM private.municipal_leadership_context_audit_v200 h WHERE h.municipality_id=m AND h.profile_id=p AND h.event='competence_revoke'))
   AND NOT private.license_formal_urbanism_grant_v209(m,p) AND NOT private.license_urbanism_authority_v182(m,p))
 ))
$f$;
CREATE OR REPLACE FUNCTION public.reconcile_municipal_license_succession_v209(m uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE actor public.profiles%rowtype; candidates uuid[]; successor uuid; w private.license_workflow_settings_v116%rowtype; w_new private.license_workflow_settings_v116%rowtype; pol public.municipal_license_policy_v97%rowtype; pol_new public.municipal_license_policy_v97%rowtype; r public.municipal_license_requests_v97%rowtype; nw int:=0; np int:=0; nr int:=0; remaining int; reason_text text:='Substituição institucional automática após desligamento ou revogação formal da autoridade.'; previous_reason text;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.role<>'prefeitura_admin' OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Sucessão restrita à Administração desta Prefeitura.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(m::text,209));
 SELECT array_agg(z.id ORDER BY z.id) INTO candidates FROM public.profiles z WHERE z.municipality_id=m AND z.account_status='active' AND z.deleted_at IS NULL AND (private.license_urbanism_authority_v182(m,z.id) OR private.license_formal_urbanism_grant_v209(m,z.id));
 IF coalesce(cardinality(candidates),0)=1 THEN successor:=candidates[1]; END IF;
 IF successor IS NULL OR NOT private.license_formal_urbanism_grant_v209(m,successor) OR NOT private.license_urbanism_authority_v182(m,successor) THEN
  RETURN jsonb_build_object('status','requires_designation','workflows',0,'policies',0,'transferred',0);
 END IF;
 FOR w IN SELECT * FROM private.license_workflow_settings_v116 z WHERE z.municipality_id=m AND z.authority_id IS DISTINCT FROM successor AND private.license_retired_authority_v209(m,z.authority_id) AND private.license_route_ready_v116(m,z.review_department_id,successor) FOR UPDATE LOOP
  UPDATE private.license_workflow_settings_v116 SET authority_id=successor,updated_by=actor.id,updated_at=clock_timestamp() WHERE municipality_id=m RETURNING * INTO w_new;
  INSERT INTO private.license_workflow_history_v116(municipality_id,actor_id,settings) VALUES(m,actor.id,to_jsonb(w_new));
  INSERT INTO private.license_succession_configuration_audit_v209(municipality_id,actor_profile_id,source,previous_authority_id,new_authority_id,previous_settings,new_settings) VALUES(m,actor.id,'workflow',w.authority_id,successor,to_jsonb(w),to_jsonb(w_new));
  nw:=nw+1;
 END LOOP;
 FOR pol IN SELECT * FROM public.municipal_license_policy_v97 z WHERE z.municipality_id=m AND z.active AND z.authority_id IS DISTINCT FROM successor AND private.license_retired_authority_v209(m,z.authority_id) AND private.license_route_ready_v116(m,z.review_department_id,successor) FOR UPDATE LOOP
  UPDATE public.municipal_license_policy_v97 SET authority_id=successor,updated_by=actor.id,updated_at=clock_timestamp() WHERE municipality_id=m AND kind=pol.kind RETURNING * INTO pol_new;
  INSERT INTO private.license_succession_configuration_audit_v209(municipality_id,actor_profile_id,source,previous_authority_id,new_authority_id,previous_settings,new_settings) VALUES(m,actor.id,'policy',pol.authority_id,successor,to_jsonb(pol),to_jsonb(pol_new));
  np:=np+1;
 END LOOP;
 previous_reason:=current_setting('sigapro.license_authority_reason',true);
 PERFORM set_config('sigapro.license_authority_reason',reason_text,true);
 FOR r IN SELECT * FROM public.municipal_license_requests_v97 z WHERE z.municipality_id=m AND z.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND z.approved_by IS NULL AND z.issued_at IS NULL AND z.authority_id IS DISTINCT FROM successor AND z.author_id IS DISTINCT FROM successor AND z.reviewer_id IS DISTINCT FROM successor AND private.license_retired_authority_v209(m,z.authority_id) FOR UPDATE LOOP
  UPDATE public.municipal_license_requests_v97 SET authority_id=successor,updated_at=clock_timestamp() WHERE id=r.id AND municipality_id=m;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(r.id,m,actor.id,actor.full_name,'reassign_authority',reason_text);
  nr:=nr+1;
 END LOOP;
 PERFORM set_config('sigapro.license_authority_reason',coalesce(previous_reason,''),true);
 SELECT count(*) INTO remaining FROM public.municipal_license_requests_v97 z WHERE z.municipality_id=m AND z.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND z.approved_by IS NULL AND z.issued_at IS NULL AND private.license_retired_authority_v209(m,z.authority_id);
 RETURN jsonb_build_object('status',CASE WHEN remaining>0 THEN 'requires_review' ELSE 'reconciled' END,'workflows',nw,'policies',np,'transferred',nr,'remaining',remaining);
END $f$;
REVOKE ALL ON FUNCTION private.license_formal_urbanism_grant_v209(uuid,uuid),private.license_retired_authority_v209(uuid,uuid),public.reconcile_municipal_license_succession_v209(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_municipal_license_succession_v209(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION private.license_succession_event_v209() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE actor public.profiles%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=NEW.municipality_id AND role='prefeitura_admin' AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR public.has_tenant_access(NEW.municipality_id) IS DISTINCT FROM true THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME<>'profiles' THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.is_active AND OLD.urbanism_authorized AND NOT (NEW.is_active AND NEW.urbanism_authorized) THEN
    INSERT INTO private.license_succession_retirements_v209(municipality_id,profile_id,actor_profile_id) VALUES(NEW.municipality_id,NEW.profile_id,actor.id)
    ON CONFLICT(municipality_id,profile_id) DO UPDATE SET actor_profile_id=excluded.actor_profile_id,retired_at=clock_timestamp();
   END IF;
  END IF;
 END IF;
 PERFORM public.reconcile_municipal_license_succession_v209(NEW.municipality_id);
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.license_succession_event_v209() FROM PUBLIC,authenticated;
DROP TRIGGER IF EXISTS license_succession_profile_v209 ON public.profiles;
CREATE CONSTRAINT TRIGGER license_succession_profile_v209 AFTER UPDATE ON public.profiles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (OLD.account_status IS DISTINCT FROM NEW.account_status OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at) EXECUTE FUNCTION private.license_succession_event_v209();
DROP TRIGGER IF EXISTS license_succession_leadership_v209 ON public.municipal_department_leadership_v191;
CREATE CONSTRAINT TRIGGER license_succession_leadership_v209 AFTER UPDATE ON public.municipal_department_leadership_v191 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (OLD.urbanism_authorized IS DISTINCT FROM NEW.urbanism_authorized OR OLD.is_active IS DISTINCT FROM NEW.is_active) EXECUTE FUNCTION private.license_succession_event_v209();
DROP TRIGGER IF EXISTS license_succession_legacy_v209 ON public.municipal_authority_designations;
CREATE CONSTRAINT TRIGGER license_succession_legacy_v209 AFTER UPDATE ON public.municipal_authority_designations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (OLD.urbanism_authorized IS DISTINCT FROM NEW.urbanism_authorized OR OLD.is_active IS DISTINCT FROM NEW.is_active) EXECUTE FUNCTION private.license_succession_event_v209();
DROP TRIGGER IF EXISTS license_succession_leadership_insert_v209 ON public.municipal_department_leadership_v191;
CREATE CONSTRAINT TRIGGER license_succession_leadership_insert_v209 AFTER INSERT ON public.municipal_department_leadership_v191 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.is_active AND NEW.urbanism_authorized) EXECUTE FUNCTION private.license_succession_event_v209();
DROP TRIGGER IF EXISTS license_succession_legacy_insert_v209 ON public.municipal_authority_designations;
CREATE CONSTRAINT TRIGGER license_succession_legacy_insert_v209 AFTER INSERT ON public.municipal_authority_designations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.is_active AND NEW.urbanism_authorized) EXECUTE FUNCTION private.license_succession_event_v209();
