BEGIN;
CREATE TABLE IF NOT EXISTS private.fiscal_personal_archive_v74(municipality_id uuid NOT NULL REFERENCES public.municipalities(id),entity_kind text NOT NULL CHECK(entity_kind IN ('citizen','service')),entity_id uuid NOT NULL,profile_id uuid NOT NULL REFERENCES public.profiles(id),archived boolean NOT NULL,updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(municipality_id,entity_kind,entity_id,profile_id));
CREATE TABLE IF NOT EXISTS private.fiscal_personal_archive_audit_v74(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,municipality_id uuid NOT NULL,entity_kind text NOT NULL,entity_id uuid NOT NULL,profile_id uuid NOT NULL,archived boolean NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE private.fiscal_personal_archive_v74 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.fiscal_personal_archive_audit_v74 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.fiscal_personal_archive_v74,private.fiscal_personal_archive_audit_v74 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.fiscal_archived_v74(m uuid,k text,r uuid,actor uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,private AS $fn$ SELECT coalesce((SELECT v.archived FROM private.fiscal_personal_archive_v74 v WHERE v.municipality_id=m AND v.entity_kind=k AND v.entity_id=r AND v.profile_id=actor),false) $fn$;
REVOKE ALL ON FUNCTION private.fiscal_archived_v74(uuid,text,uuid,uuid) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.fiscal_archive_set_v74(m uuid,k text,r uuid,actor uuid,payload jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,private AS $fn$
DECLARE target boolean; previous boolean; BEGIN
IF jsonb_typeof(payload->'archived') IS DISTINCT FROM 'boolean' OR k NOT IN ('citizen','service') THEN RAISE EXCEPTION 'Ação de arquivo inválida.';END IF;
target:=(payload->>'archived')::boolean;
PERFORM pg_advisory_xact_lock(hashtextextended('fiscal_archive:'||m::text||':'||k||':'||r::text||':'||actor::text,0));
previous:=private.fiscal_archived_v74(m,k,r,actor);
IF previous IS DISTINCT FROM target THEN
INSERT INTO private.fiscal_personal_archive_v74(municipality_id,entity_kind,entity_id,profile_id,archived) VALUES(m,k,r,actor,target) ON CONFLICT(municipality_id,entity_kind,entity_id,profile_id) DO UPDATE SET archived=excluded.archived,updated_at=clock_timestamp();
INSERT INTO private.fiscal_personal_archive_audit_v74(municipality_id,entity_kind,entity_id,profile_id,archived) VALUES(m,k,r,actor,target);
END IF;
RETURN jsonb_build_object('ok',true,'archived',target);END $fn$;
REVOKE ALL ON FUNCTION private.fiscal_archive_set_v74(uuid,text,uuid,uuid,jsonb) FROM PUBLIC,authenticated;
DO $patch$ DECLARE s text;BEGIN
SELECT pg_get_functiondef('public.citizen_fiscal_channel_v46(uuid,text,jsonb)'::regprocedure) INTO s;
IF position('fiscal_archive_set_v74' in s)=0 THEN
 IF position('AND ((external AND c.author_id=p.id) OR (fiscal AND c.unit_id=p.department_id));' in s)=0 OR position('AND (filter_status='''' OR c.status=filter_status)' in s)=0 OR position('IF a=''marker_set'' THEN' in s)=0 THEN RAISE EXCEPTION 'Contrato de fiscalização divergente';END IF;
 s:=replace(s,'AND ((external AND c.author_id=p.id) OR (fiscal AND c.unit_id=p.department_id));','AND ((external AND c.author_id=p.id) OR (fiscal AND c.unit_id=p.department_id)) AND (NOT fiscal OR private.fiscal_archived_v74(m,''citizen'',c.id,p.id)=coalesce((payload->>''archived'')::boolean,false));');
 s:=replace(s,'AND (filter_status='''' OR c.status=filter_status)','AND (NOT fiscal OR private.fiscal_archived_v74(m,''citizen'',c.id,p.id)=coalesce((payload->>''archived'')::boolean,false)) AND (filter_status='''' OR c.status=filter_status)');
 s:=replace(s,'IF a=''marker_set'' THEN',$act$IF a='archive_set' THEN IF NOT fiscal THEN RAISE EXCEPTION 'Arquivo restrito à Fiscalização.' USING ERRCODE='42501';END IF; RETURN private.fiscal_archive_set_v74(m,'citizen',d.id,p.id,payload);END IF;
 IF a='marker_set' THEN$act$);
 EXECUTE s;END IF;
SELECT pg_get_functiondef('public.municipal_service_v1(uuid,text,jsonb)'::regprocedure) INTO s;
IF position('fiscal_archive_set_v74' in s)=0 THEN
 IF position('AND (wanted_kind='''' OR r.kind=wanted_kind)' in s)=0 OR position('IF a=''marker_set'' THEN' in s)=0 THEN RAISE EXCEPTION 'Contrato de serviços divergente';END IF;
 s:=replace(s,'AND (wanted_kind='''' OR r.kind=wanted_kind)','AND (mode<>''fiscal'' OR private.fiscal_archived_v74(m,''service'',r.id,p.id)=coalesce((payload->>''archived'')::boolean,false)) AND (wanted_kind='''' OR r.kind=wanted_kind)');
 s:=replace(s,'IF a=''marker_set'' THEN',$act$IF a='archive_set' THEN IF mode<>'fiscal' THEN RAISE EXCEPTION 'Arquivo restrito à Fiscalização.' USING ERRCODE='42501';END IF; RETURN private.fiscal_archive_set_v74(m,'service',d.id,p.id,payload);END IF;
 IF a='marker_set' THEN$act$);
 EXECUTE s;END IF;END $patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
