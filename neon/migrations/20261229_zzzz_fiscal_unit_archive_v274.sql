-- V274: unit-wide, reversible citizen-attendance archive, independent of V74 personal archive.
-- No existing case, status, protocol, event, attachment or personal marker is modified.
BEGIN;
CREATE TABLE IF NOT EXISTS private.citizen_fiscal_unit_archive_v274(
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 case_id uuid NOT NULL REFERENCES private.citizen_fiscal_cases_v46(id),
 department_id uuid NOT NULL REFERENCES public.departments(id),
 archived boolean NOT NULL,updated_by uuid NOT NULL REFERENCES public.profiles(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(municipality_id,case_id,department_id)
);
ALTER TABLE private.citizen_fiscal_unit_archive_v274 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.citizen_fiscal_unit_archive_v274 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.citizen_fiscal_unit_archived_v274(m uuid,rid uuid,dep uuid,phase text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,private SET row_security=off AS $fn$
 SELECT phase='concluida' AND EXISTS(SELECT 1 FROM private.citizen_fiscal_unit_archive_v274 a
 WHERE a.municipality_id=m AND a.case_id=rid AND a.department_id=dep AND a.archived)
$fn$;
CREATE OR REPLACE FUNCTION private.citizen_fiscal_workspace_v274(m uuid,rid uuid,actor uuid,dep uuid,phase text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $fn$
 SELECT jsonb_build_object('canManage',private.case_workspace_actor_v217(m,actor,dep,'fiscal'),
 'canStop',phase='concluida','unitArchived',private.citizen_fiscal_unit_archived_v274(m,rid,dep,phase),
 'markers',private.fiscal_markers_read_v70(m,'citizen',rid,actor))
$fn$;
CREATE OR REPLACE FUNCTION private.citizen_fiscal_unit_archive_set_v274(m uuid,rid uuid,actor uuid,dep uuid,phase text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $fn$
DECLARE target boolean; previous boolean; real_phase text;
BEGIN
 IF NOT private.case_workspace_actor_v217(m,actor,dep,'fiscal') THEN
  RAISE EXCEPTION 'Arquivo restrito à unidade de Fiscalização autorizada.' USING ERRCODE='42501';
 END IF;
 SELECT c.status INTO real_phase FROM private.citizen_fiscal_cases_v46 c
 JOIN public.departments d ON d.id=c.unit_id AND d.municipality_id=m AND d.is_active AND upper(d.code)='FISC'
 WHERE c.id=rid AND c.municipality_id=m AND c.unit_id=dep FOR UPDATE OF c;
 IF real_phase IS NULL OR real_phase IS DISTINCT FROM phase THEN
  RAISE EXCEPTION 'Atendimento fora do escopo ou alterado. Consulte novamente.' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(payload->'stopped') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Ação de arquivo inválida.';END IF;
 target:=(payload->>'stopped')::boolean;
 IF target AND real_phase<>'concluida' THEN
  RAISE EXCEPTION 'Conclua o atendimento antes de arquivá-lo nesta unidade.' USING ERRCODE='42501';
 END IF;
 previous:=private.citizen_fiscal_unit_archived_v274(m,rid,dep,real_phase);
 IF previous IS DISTINCT FROM target THEN
  INSERT INTO private.citizen_fiscal_unit_archive_v274(municipality_id,case_id,department_id,archived,updated_by)
  VALUES(m,rid,dep,target,actor)
  ON CONFLICT(municipality_id,case_id,department_id) DO UPDATE SET archived=excluded.archived,updated_by=excluded.updated_by,updated_at=clock_timestamp();
  INSERT INTO private.case_unit_follow_audit_v217(municipality_id,entity_kind,entity_id,department_id,phase,stopped,actor_id)
  VALUES(m,'citizen',rid,dep,real_phase,target,actor);
 END IF;
 RETURN jsonb_build_object('ok',true,'workspace',private.citizen_fiscal_workspace_v274(m,rid,actor,dep,real_phase));
END $fn$;
REVOKE ALL ON FUNCTION private.citizen_fiscal_unit_archived_v274(uuid,uuid,uuid,text),private.citizen_fiscal_workspace_v274(uuid,uuid,uuid,uuid,text),private.citizen_fiscal_unit_archive_set_v274(uuid,uuid,uuid,uuid,text,jsonb) FROM PUBLIC,authenticated;
DO $patch$
DECLARE s text:=pg_get_functiondef('public.citizen_fiscal_channel_v46(uuid,text,jsonb)'::regprocedure);
 old_filter constant text:=$old$AND (NOT fiscal OR private.fiscal_archived_v74(m,'citizen',c.id,p.id)=coalesce((payload->>'archived')::boolean,false))$old$;
 new_filter constant text:=$new$AND (NOT fiscal OR (private.citizen_fiscal_unit_archived_v274(m,c.id,p.department_id,c.status)=coalesce((payload->>'unitArchived')::boolean,false) AND (coalesce((payload->>'unitArchived')::boolean,false) OR private.fiscal_archived_v74(m,'citizen',c.id,p.id)=coalesce((payload->>'archived')::boolean,false))))$new$;
 old_list constant text:=$old$ELSE NULL END AS fiscal_markers FROM private.citizen_fiscal_cases_v46$old$;
 new_list constant text:=$new$ELSE NULL END AS fiscal_markers,CASE WHEN fiscal THEN private.citizen_fiscal_workspace_v274(m,c.id,p.id,p.department_id,c.status) ELSE NULL END AS workspace FROM private.citizen_fiscal_cases_v46$new$;
 old_detail constant text:=$old$'fiscal_markers',CASE WHEN fiscal THEN private.fiscal_markers_read_v70(m,'citizen',d.id,p.id) ELSE NULL END,'author_name'$old$;
 new_detail constant text:=$new$'fiscal_markers',CASE WHEN fiscal THEN private.fiscal_markers_read_v70(m,'citizen',d.id,p.id) ELSE NULL END,'workspace',CASE WHEN fiscal THEN private.citizen_fiscal_workspace_v274(m,d.id,p.id,p.department_id,d.status) ELSE NULL END,'author_name'$new$;
 old_action constant text:=$old$IF a='archive_set' THEN$old$;
 new_action constant text:=$new$IF a='workspace_follow_set' THEN
  IF NOT fiscal THEN RAISE EXCEPTION 'Arquivo restrito à Fiscalização.' USING ERRCODE='42501';END IF;
  RETURN private.citizen_fiscal_unit_archive_set_v274(m,d.id,p.id,p.department_id,d.status,payload);
 END IF;
 IF a='archive_set' THEN$new$;
BEGIN
 IF position(new_action IN s)>0 THEN RETURN;END IF;
 IF (length(s)-length(replace(s,old_filter,'')))<>2*length(old_filter)
 OR (length(s)-length(replace(s,old_list,'')))<>length(old_list)
 OR (length(s)-length(replace(s,old_detail,'')))<>length(old_detail)
 OR (length(s)-length(replace(s,old_action,'')))<>length(old_action) THEN
  RAISE EXCEPTION 'Contrato fiscal divergente: revisão necessária antes da publicação.';
 END IF;
 EXECUTE replace(replace(replace(replace(s,old_filter,new_filter),old_list,new_list),old_detail,new_detail),old_action,new_action);
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;
