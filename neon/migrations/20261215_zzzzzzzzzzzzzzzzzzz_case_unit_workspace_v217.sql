-- V217: shared official and private individual markers; independent unit follow-up.
-- Existing personal Fiscalização archive remains unchanged. No municipal status mutation.
ALTER TABLE private.fiscal_markers_v70 DROP CONSTRAINT IF EXISTS fiscal_markers_v70_entity_kind_check;
ALTER TABLE private.fiscal_markers_v70 ADD CONSTRAINT fiscal_markers_v70_entity_kind_check CHECK(entity_kind IN('citizen','service','license','reurb'));
CREATE TABLE IF NOT EXISTS private.case_unit_follow_v217(
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),entity_kind text NOT NULL CHECK(entity_kind IN('service','license','reurb')),
 entity_id uuid NOT NULL,department_id uuid NOT NULL REFERENCES public.departments(id),phase text NOT NULL,stopped boolean NOT NULL,
 updated_by uuid NOT NULL REFERENCES public.profiles(id),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(municipality_id,entity_kind,entity_id,department_id)
);
CREATE TABLE IF NOT EXISTS private.case_unit_follow_audit_v217(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),municipality_id uuid NOT NULL REFERENCES public.municipalities(id),entity_kind text NOT NULL,entity_id uuid NOT NULL,department_id uuid NOT NULL REFERENCES public.departments(id),phase text NOT NULL,stopped boolean NOT NULL,actor_id uuid NOT NULL REFERENCES public.profiles(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON private.case_unit_follow_v217,private.case_unit_follow_audit_v217 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.case_workspace_actor_v217(m uuid,actor uuid,dep uuid,mode text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT coalesce(mode IN('protocolo','fiscal','finance','cadastro','authority','habitacao','financeiro') AND EXISTS(
 SELECT 1 FROM public.profiles p JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=m AND d.is_active
 WHERE p.id=actor AND actor=public.current_profile_id() AND p.municipality_id=m AND p.department_id=dep AND p.account_status='active' AND p.deleted_at IS NULL
 AND p.role IN('setor_intersetorial','prefeitura_supervisor','analista','fiscal','financeiro')
 AND NOT coalesce(public.is_municipal_ti_department_v1(m,dep),false) AND public.municipal_ti_active_sector_v1(m,actor) IS NULL AND NOT EXISTS(SELECT 1 FROM public.municipal_ti_effective_grants_v1(m,actor))
 AND EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles rr ON rr.id=tm.role_id WHERE tm.tenant_id=m AND tm.profile_id=actor AND tm.is_active AND tm.deleted_at IS NULL AND rr.code::text=p.role)),false)
$f$;
CREATE OR REPLACE FUNCTION private.case_workspace_can_stop_v217(m uuid,k text,rid uuid,dep uuid,phase text,mode text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT coalesce(CASE k
 WHEN 'license' THEN EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 r WHERE r.id=rid AND r.municipality_id=m AND r.status=phase AND r.protocol_number IS NOT NULL AND CASE mode
 WHEN 'protocolo' THEN phase IN('fiscalizacao','retorno','deferido','emitido','indeferido')
 WHEN 'fiscal' THEN phase IN('retorno','deferido','emitido','indeferido') AND NOT(phase IN('retorno','deferido') AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=r.authority_id AND p.department_id=dep AND p.account_status='active' AND p.deleted_at IS NULL))
 WHEN 'finance' THEN phase IN('retorno','deferido','emitido','indeferido') AND (phase IN('emitido','indeferido') OR NOT r.tax_required OR coalesce(r.fee_review_v100->>'status','') IN('documented_payment','exempt'))
 ELSE false END)
 WHEN 'service' THEN EXISTS(SELECT 1 FROM public.municipal_service_requests r WHERE r.id=rid AND r.municipality_id=m AND r.status=phase AND r.protocol_number IS NOT NULL AND CASE mode
 WHEN 'protocolo' THEN phase IN('fiscalizacao','cadastro','concluido','indeferido')
 WHEN 'fiscal' THEN phase IN('cadastro','retorno','concluido','indeferido')
 WHEN 'cadastro' THEN phase IN('retorno','concluido','indeferido')
 WHEN 'finance' THEN phase IN('retorno','concluido','indeferido') AND (phase IN('concluido','indeferido') OR r.fee_snapshot_v140->>'required' IS DISTINCT FROM 'true' OR coalesce(r.fee_review_v140->>'status','') IN('documented_payment','exempt'))
 WHEN 'authority' THEN phase='concluido' AND EXISTS(SELECT 1 FROM private.predial_certificate_v184 c WHERE c.municipality_id=m AND c.request_id=rid)
 ELSE false END)
 WHEN 'reurb' THEN EXISTS(SELECT 1 FROM public.municipal_reurb_cases_v157 r WHERE r.id=rid AND r.municipality_id=m AND r.phase=phase AND r.protocol_number IS NOT NULL AND CASE mode
 WHEN 'protocolo' THEN phase NOT IN('rascunho','requerimento')
 WHEN 'habitacao' THEN phase IN('registrado','indeferido')
 WHEN 'financeiro' THEN r.fee_state IN('not_due','documented_payment') AND phase NOT IN('rascunho','requerimento')
 ELSE false END)
 ELSE false END,false)
$f$;
CREATE OR REPLACE FUNCTION private.case_workspace_hidden_v217(m uuid,k text,rid uuid,actor uuid,dep uuid,phase text,mode text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT private.case_workspace_actor_v217(m,actor,dep,mode) AND private.case_workspace_can_stop_v217(m,k,rid,dep,phase,mode) AND EXISTS(
 SELECT 1 FROM private.case_unit_follow_v217 f WHERE f.municipality_id=m AND f.entity_kind=k AND f.entity_id=rid AND f.department_id=dep AND f.phase=phase AND f.stopped)
$f$;
CREATE OR REPLACE FUNCTION private.case_workspace_meta_v217(m uuid,k text,rid uuid,actor uuid,dep uuid,phase text,mode text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT CASE WHEN private.case_workspace_actor_v217(m,actor,dep,mode) THEN jsonb_build_object('canManage',true,'canStop',private.case_workspace_can_stop_v217(m,k,rid,dep,phase,mode),'unitArchived',private.case_workspace_hidden_v217(m,k,rid,actor,dep,phase,mode),'markers',private.fiscal_markers_read_v70(m,k,rid,actor)) ELSE jsonb_build_object('canManage',false,'canStop',false,'unitArchived',false,'markers','[]'::jsonb) END
$f$;
CREATE OR REPLACE FUNCTION private.case_workspace_action_v217(m uuid,k text,rid uuid,actor uuid,dep uuid,phase text,mode text,a text,payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE target boolean; previous boolean;
BEGIN
 IF NOT private.case_workspace_actor_v217(m,actor,dep,mode) OR k NOT IN('service','license','reurb') THEN RAISE EXCEPTION 'Ação restrita à unidade operacional autorizada.' USING ERRCODE='42501';END IF;
 IF a='workspace_marker_set' THEN
  PERFORM private.fiscal_markers_write_v70(m,k,rid,actor,payload);
 ELSIF a='workspace_follow_set' THEN
  IF jsonb_typeof(payload->'stopped') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Ação de acompanhamento inválida.';END IF;
  target:=(payload->>'stopped')::boolean;
  IF target AND NOT private.case_workspace_can_stop_v217(m,k,rid,dep,phase,mode) THEN RAISE EXCEPTION 'A unidade ainda possui providência obrigatória neste expediente.' USING ERRCODE='42501';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('unit-follow-v217:'||m::text||':'||k||':'||rid::text||':'||dep::text,0));
  previous:=private.case_workspace_hidden_v217(m,k,rid,actor,dep,phase,mode);
  IF previous IS DISTINCT FROM target THEN
   INSERT INTO private.case_unit_follow_v217(municipality_id,entity_kind,entity_id,department_id,phase,stopped,updated_by) VALUES(m,k,rid,dep,phase,target,actor)
   ON CONFLICT(municipality_id,entity_kind,entity_id,department_id) DO UPDATE SET phase=excluded.phase,stopped=excluded.stopped,updated_by=excluded.updated_by,updated_at=clock_timestamp();
   INSERT INTO private.case_unit_follow_audit_v217(municipality_id,entity_kind,entity_id,department_id,phase,stopped,actor_id) VALUES(m,k,rid,dep,phase,target,actor);
  END IF;
 ELSE RAISE EXCEPTION 'Ação inválida.';END IF;
 RETURN jsonb_build_object('ok',true,'workspace',private.case_workspace_meta_v217(m,k,rid,actor,dep,phase,mode));
END $f$;
REVOKE ALL ON FUNCTION private.case_workspace_actor_v217(uuid,uuid,uuid,text),private.case_workspace_can_stop_v217(uuid,text,uuid,uuid,text,text),private.case_workspace_hidden_v217(uuid,text,uuid,uuid,uuid,text,text),private.case_workspace_meta_v217(uuid,text,uuid,uuid,uuid,text,text),private.case_workspace_action_v217(uuid,text,uuid,uuid,uuid,text,text,text,jsonb) FROM PUBLIC,authenticated;

DO $patch$ DECLARE f text:=pg_get_functiondef('private.fiscal_markers_write_v70(uuid,text,uuid,uuid,jsonb)'::regprocedure); old_text text; new_text text; BEGIN
 old_text:=$old$k NOT IN ('citizen','service')$old$; new_text:=$new$k NOT IN ('citizen','service','license','reurb')$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 EXECUTE f;END $patch$;
DO $patch$ DECLARE f text:=pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure); old_text text; new_text text; BEGIN
 old_text:=$old$r.fee_review_v100->>'status' AS fee_review_status FROM public.municipal_license_requests_v97 r$old$; new_text:=$new$r.fee_review_v100->>'status' AS fee_review_status,private.case_workspace_meta_v217(m,'license',r.id,p.id,p.department_id,r.status,mode) AS workspace FROM public.municipal_license_requests_v97 r$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 old_text:=$old$   AND (coalesce(payload->>'kind','')='' OR r.kind=payload->>'kind')$old$; new_text:=$new$   AND (NOT private.case_workspace_actor_v217(m,p.id,p.department_id,mode) OR private.case_workspace_hidden_v217(m,'license',r.id,p.id,p.department_id,r.status,mode)=coalesce((payload->>'unitArchived')::boolean,false))
   AND (coalesce(payload->>'kind','')='' OR r.kind=payload->>'kind')$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 old_text:=$old$ IF d.id IS NULL THEN RAISE EXCEPTION 'Solicitação fora do escopo.' USING ERRCODE='42501';END IF;$old$; new_text:=$new$ IF d.id IS NULL THEN RAISE EXCEPTION 'Solicitação fora do escopo.' USING ERRCODE='42501';END IF;
 IF a IN('workspace_marker_set','workspace_follow_set') THEN RETURN private.case_workspace_action_v217(m,'license',d.id,p.id,p.department_id,d.status,mode,a,payload);END IF;$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 old_text:=$old$IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d),'canEdit'$old$; new_text:=$new$IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d)||jsonb_build_object('workspace',private.case_workspace_meta_v217(m,'license',d.id,p.id,p.department_id,d.status,mode)),'canEdit'$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 EXECUTE f;END $patch$;
DO $patch$ DECLARE f text:=pg_get_functiondef('public.municipal_service_v1(uuid,text,jsonb)'::regprocedure); old_text text; new_text text; BEGIN
 old_text:=$old$IF mode='authority' AND a NOT IN ('context','list','detail','read')$old$; new_text:=$new$IF mode='authority' AND a NOT IN ('context','list','detail','read','workspace_marker_set','workspace_follow_set')$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 old_text:=$old$ELSE NULL END AS fiscal_markers FROM public.municipal_service_requests r WHERE r.municipality_id=m$old$; new_text:=$new$ELSE NULL END AS fiscal_markers,private.case_workspace_meta_v217(m,'service',r.id,p.id,p.department_id,r.status,mode) AS workspace FROM public.municipal_service_requests r WHERE r.municipality_id=m AND (NOT private.case_workspace_actor_v217(m,p.id,p.department_id,mode) OR private.case_workspace_hidden_v217(m,'service',r.id,p.id,p.department_id,r.status,mode)=coalesce((payload->>'unitArchived')::boolean,false))$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 old_text:=$old$ IF a='archive_set' THEN IF mode<>'fiscal'$old$; new_text:=$new$ IF a IN('workspace_marker_set','workspace_follow_set') THEN RETURN private.case_workspace_action_v217(m,'service',d.id,p.id,p.department_id,d.status,mode,a,payload);END IF;
 IF a='archive_set' THEN IF mode<>'fiscal'$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 old_text:=$old$'fiscal_markers',CASE WHEN mode='fiscal' THEN private.fiscal_markers_read_v70(m,'service',d.id,p.id) ELSE NULL END),'canEdit'$old$; new_text:=$new$'fiscal_markers',CASE WHEN mode='fiscal' THEN private.fiscal_markers_read_v70(m,'service',d.id,p.id) ELSE NULL END,'workspace',private.case_workspace_meta_v217(m,'service',d.id,p.id,p.department_id,d.status,mode)),'canEdit'$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 EXECUTE f;END $patch$;
DO $patch$ DECLARE f text:=pg_get_functiondef('public.municipal_reurb_v157(uuid,text,jsonb)'::regprocedure); old_text text; new_text text; BEGIN
 old_text:=$old$phase,protocol_number,fee_state,updated_at FROM public.municipal_reurb_cases_v157 t WHERE t.municipality_id=m AND$old$; new_text:=$new$phase,protocol_number,fee_state,updated_at,private.case_workspace_meta_v217(m,'reurb',t.id,p.id,p.department_id,t.phase,mode) AS workspace FROM public.municipal_reurb_cases_v157 t WHERE t.municipality_id=m AND (NOT private.case_workspace_actor_v217(m,p.id,p.department_id,mode) OR private.case_workspace_hidden_v217(m,'reurb',t.id,p.id,p.department_id,t.phase,mode)=coalesce((payload->>'unitArchived')::boolean,false)) AND$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 old_text:=$old$ is_author:=c.author_id=p.id;$old$; new_text:=$new$ IF a IN('workspace_marker_set','workspace_follow_set') THEN RETURN private.case_workspace_action_v217(m,'reurb',c.id,p.id,p.department_id,c.phase,mode,a,payload);END IF;
 is_author:=c.author_id=p.id;$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 old_text:=$old$ELSE to_jsonb(c) END,'allowedUploadKinds'$old$; new_text:=$new$ELSE to_jsonb(c) END||jsonb_build_object('workspace',private.case_workspace_meta_v217(m,'reurb',c.id,p.id,p.department_id,c.phase,mode)),'allowedUploadKinds'$new$;
 IF position(new_text IN f)=0 THEN IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V217 anchor not unique: %',left(old_text,110);END IF; f:=replace(f,old_text,new_text);END IF;
 EXECUTE f;END $patch$;
NOTIFY pgrst,'reload schema';
