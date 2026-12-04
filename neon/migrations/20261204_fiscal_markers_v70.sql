BEGIN;
CREATE TABLE IF NOT EXISTS private.fiscal_markers_v70(municipality_id uuid NOT NULL REFERENCES public.municipalities(id),entity_kind text NOT NULL CHECK(entity_kind IN ('citizen','service')),entity_id uuid NOT NULL,owner_id uuid NOT NULL,slot integer NOT NULL,label text NOT NULL CHECK(length(label) BETWEEN 1 AND 50),color text NOT NULL CHECK(color IN ('blue','emerald','violet','orange','red','green','cyan','indigo','magenta','gold','graphite','royal')),icon text NOT NULL CHECK(icon IN ('tag','flag','clock','alert','check')),changed_by uuid NOT NULL REFERENCES public.profiles(id),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(municipality_id,entity_kind,entity_id,owner_id,slot),CHECK((slot=0 AND owner_id='00000000-0000-0000-0000-000000000000') OR (slot BETWEEN 1 AND 3 AND owner_id<>'00000000-0000-0000-0000-000000000000')));
CREATE TABLE IF NOT EXISTS private.fiscal_marker_audit_v70(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,municipality_id uuid NOT NULL,entity_kind text NOT NULL,entity_id uuid NOT NULL,actor_id uuid NOT NULL,slot integer NOT NULL,previous_value jsonb,new_value jsonb,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE private.fiscal_markers_v70 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.fiscal_marker_audit_v70 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.fiscal_markers_v70,private.fiscal_marker_audit_v70 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.fiscal_markers_read_v70(m uuid,k text,r uuid,actor uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,private AS $fn$ SELECT coalesce(jsonb_agg(jsonb_build_object('slot',v.slot,'label',v.label,'color',v.color,'icon',v.icon) ORDER BY v.slot),'[]'::jsonb) FROM private.fiscal_markers_v70 v WHERE v.municipality_id=m AND v.entity_kind=k AND v.entity_id=r AND v.owner_id IN (actor,'00000000-0000-0000-0000-000000000000'::uuid) $fn$;
REVOKE ALL ON FUNCTION private.fiscal_markers_read_v70(uuid,text,uuid,uuid) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.fiscal_markers_write_v70(m uuid,k text,r uuid,actor uuid,payload jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,private AS $fn$
DECLARE n integer:=(payload->>'slot')::int; owner uuid; previous jsonb; updated jsonb; BEGIN
IF n IS NULL OR n NOT BETWEEN 0 AND 3 OR k NOT IN ('citizen','service') THEN RAISE EXCEPTION 'Marcador inválido.'; END IF;
owner:=CASE WHEN n=0 THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE actor END;
SELECT to_jsonb(v) INTO previous FROM private.fiscal_markers_v70 v WHERE v.municipality_id=m AND v.entity_kind=k AND v.entity_id=r AND v.owner_id=owner AND v.slot=n;
IF coalesce((payload->>'remove')::boolean,false) THEN DELETE FROM private.fiscal_markers_v70 v WHERE v.municipality_id=m AND v.entity_kind=k AND v.entity_id=r AND v.owner_id=owner AND v.slot=n;
ELSE INSERT INTO private.fiscal_markers_v70(municipality_id,entity_kind,entity_id,owner_id,slot,label,color,icon,changed_by) VALUES(m,k,r,owner,n,btrim(coalesce(payload->>'label','')),payload->>'color',payload->>'icon',actor) ON CONFLICT(municipality_id,entity_kind,entity_id,owner_id,slot) DO UPDATE SET label=excluded.label,color=excluded.color,icon=excluded.icon,changed_by=actor,updated_at=clock_timestamp(); END IF;
SELECT to_jsonb(v) INTO updated FROM private.fiscal_markers_v70 v WHERE v.municipality_id=m AND v.entity_kind=k AND v.entity_id=r AND v.owner_id=owner AND v.slot=n;
IF previous IS DISTINCT FROM updated THEN INSERT INTO private.fiscal_marker_audit_v70(municipality_id,entity_kind,entity_id,actor_id,slot,previous_value,new_value) VALUES(m,k,r,actor,n,previous,updated);END IF;
RETURN jsonb_build_object('ok',true,'markers',private.fiscal_markers_read_v70(m,k,r,actor));END $fn$;
REVOKE ALL ON FUNCTION private.fiscal_markers_write_v70(uuid,text,uuid,uuid,jsonb) FROM PUBLIC,authenticated;
DO $patch$ DECLARE s text;BEGIN
SELECT pg_get_functiondef('public.citizen_fiscal_channel_v46(uuid,text,jsonb)'::regprocedure) INTO s;
IF position('fiscal_markers_write_v70' in s)=0 THEN
 IF position('c.status,c.created_at,c.updated_at FROM private.citizen_fiscal_cases_v46' in s)=0 OR position('IF a=''receipt'' THEN' in s)=0 OR position('''unit'',''Fiscalização'',''author_name''' in s)=0 THEN RAISE EXCEPTION 'Contrato de fiscalização divergente';END IF;
 s:=replace(s,'c.status,c.created_at,c.updated_at FROM private.citizen_fiscal_cases_v46','c.status,c.created_at,c.updated_at,CASE WHEN fiscal THEN private.fiscal_markers_read_v70(m,''citizen'',c.id,p.id) ELSE NULL END AS fiscal_markers FROM private.citizen_fiscal_cases_v46');
 s:=replace(s,'IF a=''receipt'' THEN',$act$IF a='marker_set' THEN IF NOT fiscal THEN RAISE EXCEPTION 'Marcadores restritos à Fiscalização.' USING ERRCODE='42501';END IF; RETURN private.fiscal_markers_write_v70(m,'citizen',d.id,p.id,payload);END IF;
 IF a='receipt' THEN$act$);
 s:=replace(s,'''unit'',''Fiscalização'',''author_name''','''unit'',''Fiscalização'',''fiscal_markers'',CASE WHEN fiscal THEN private.fiscal_markers_read_v70(m,''citizen'',d.id,p.id) ELSE NULL END,''author_name''');
 EXECUTE s;END IF;
SELECT pg_get_functiondef('public.municipal_service_v1(uuid,text,jsonb)'::regprocedure) INTO s;
IF position('fiscal_markers_write_v70' in s)=0 THEN
 IF position('r.updated_at,r.intake_channel FROM public.municipal_service_requests' in s)=0 OR position('IF a=''detail'' THEN RETURN jsonb_build_object(''request'',to_jsonb(d)' in s)=0 THEN RAISE EXCEPTION 'Contrato de serviços divergente';END IF;
 s:=replace(s,'r.updated_at,r.intake_channel FROM public.municipal_service_requests','r.updated_at,r.intake_channel,CASE WHEN mode=''fiscal'' THEN private.fiscal_markers_read_v70(m,''service'',r.id,p.id) ELSE NULL END AS fiscal_markers FROM public.municipal_service_requests');
 s:=replace(s,'IF a=''detail'' THEN RETURN jsonb_build_object(''request'',to_jsonb(d)',$act$IF a='marker_set' THEN IF mode<>'fiscal' THEN RAISE EXCEPTION 'Marcadores restritos à Fiscalização.' USING ERRCODE='42501';END IF; RETURN private.fiscal_markers_write_v70(m,'service',d.id,p.id,payload);END IF;
 IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d)||jsonb_build_object('fiscal_markers',CASE WHEN mode='fiscal' THEN private.fiscal_markers_read_v70(m,'service',d.id,p.id) ELSE NULL END)$act$);
 EXECUTE s;END IF;END $patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
