BEGIN;
CREATE INDEX IF NOT EXISTS municipal_property_normalized_code_v79 ON public.properties(municipality_id,tenant_id,lower(btrim(iptu_code)));
CREATE TABLE IF NOT EXISTS private.municipal_property_versions_v79(municipality_id uuid NOT NULL REFERENCES public.municipalities(id),property_id uuid NOT NULL REFERENCES public.properties(id),version integer NOT NULL CHECK(version>0),record jsonb NOT NULL,actor_id uuid NOT NULL REFERENCES public.profiles(id),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(municipality_id,property_id,version));
ALTER TABLE private.municipal_property_versions_v79 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.municipal_property_versions_v79 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.property_supplement_v79(m uuid,r uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,private AS $fn$ SELECT record FROM private.municipal_property_versions_v79 WHERE municipality_id=m AND property_id=r ORDER BY version DESC LIMIT 1 $fn$;
REVOKE ALL ON FUNCTION private.property_supplement_v79(uuid,uuid) FROM PUBLIC,authenticated;
DO $patch$
DECLARE s text;BEGIN
SELECT pg_get_functiondef('public.municipal_registry_ingest_v43(uuid,text,jsonb)'::regprocedure) INTO s;
IF position('property_save' in s)>0 THEN RETURN;END IF;
IF position('IF a=''browse'' THEN IF NOT admin' in s)=0 OR position('IF a=''browse'' THEN' in s)=0 OR position('construction_standard,work_type,building_type FROM public.properties t' in s)=0 OR position('t.zone_code,t.usage_type)))' in s)=0 THEN RAISE EXCEPTION 'Contrato cadastral incompatível';END IF;
s:=replace(s,'IF a=''browse'' THEN IF NOT admin','IF a IN (''browse'',''property_detail'',''property_save'') THEN IF NOT admin');
s:=replace(s,'admin OR a<>''browse''','admin OR a NOT IN (''browse'',''property_detail'',''property_save'')');
s:=replace(s,'construction_standard,work_type,building_type FROM public.properties t','construction_standard,work_type,building_type,(SELECT count(*) FROM public.properties q WHERE q.municipality_id=m AND q.tenant_id=m AND lower(btrim(q.iptu_code))=lower(btrim(t.iptu_code))) AS duplicate_count,private.property_supplement_v79(m,t.id)->>''cib'' AS cib,private.property_supplement_v79(m,t.id)->>''venal_total'' AS venal_total,private.property_supplement_v79(m,t.id)->>''exercise'' AS exercise FROM public.properties t');
s:=replace(s,'t.zone_code,t.usage_type)))','t.zone_code,t.usage_type,t.lot,t.block,private.property_supplement_v79(m,t.id)->>''cib'')))');
s:=replace(s,' IF a=''browse'' THEN'||chr(10)||'  search:=',$action$ IF a IN ('property_detail','property_save') THEN
 DECLARE target_id uuid:=(p->>'id')::uuid; current_version integer; data_record jsonb; holder jsonb; field text; field_value text; duplicates bigint; can_edit boolean; history jsonb; BEGIN
 SELECT * INTO oldrow FROM public.properties t WHERE t.id=target_id AND t.municipality_id=m AND t.tenant_id=m;
 IF oldrow.id IS NULL THEN RAISE EXCEPTION 'Imóvel não localizado ou não autorizado.' USING ERRCODE='42501';END IF;
 SELECT count(*) INTO duplicates FROM public.properties t WHERE t.municipality_id=m AND t.tenant_id=m AND lower(btrim(t.iptu_code))=lower(btrim(oldrow.iptu_code));
 can_edit:=coalesce(dep='IPTU' AND profile.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor','fiscal'),false) AND duplicates=1;
 IF a='property_save' THEN
 IF NOT can_edit THEN RAISE EXCEPTION 'Alteração cadastral não autorizada ou inscrição divergente.' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('property-version:'||m::text||':'||target_id::text,0));
 SELECT coalesce(max(version),0) INTO current_version FROM private.municipal_property_versions_v79 WHERE municipality_id=m AND property_id=target_id;
 IF (p->>'expectedVersion')::integer IS DISTINCT FROM current_version THEN RAISE EXCEPTION 'Ficha alterada por outro servidor. Reabra e confira os dados.';END IF;
 data_record:=p->'record';
 IF jsonb_typeof(data_record) IS DISTINCT FROM 'object' OR octet_length(data_record::text)>50000 OR jsonb_typeof(data_record->'holders') IS DISTINCT FROM 'array' OR jsonb_array_length(data_record->'holders')>50 THEN RAISE EXCEPTION 'Ficha inválida.';END IF;
 FOR field IN SELECT jsonb_object_keys(data_record) LOOP
 IF field='holders' THEN CONTINUE;END IF;
 IF field NOT IN ('cib','exercise','land_area','built_area','venal_land','venal_building','venal_total','iptu_amount','source','external_id') OR jsonb_typeof(data_record->field) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Campo cadastral inválido.';END IF;
 field_value:=btrim(data_record->>field);
 IF length(field_value)>(CASE WHEN field='source' THEN 500 ELSE 100 END) THEN RAISE EXCEPTION 'Campo excede o limite.';END IF;
 IF field IN ('land_area','built_area','venal_land','venal_building','venal_total','iptu_amount') AND field_value<>'' THEN
 IF field_value !~ '^[0-9]{1,14}([.,][0-9]{1,4})?$' THEN RAISE EXCEPTION 'Valor ou área inválida: %',field;END IF;
 data_record:=jsonb_set(data_record,ARRAY[field],to_jsonb(replace(field_value,',','.')));
 END IF;
 END LOOP;
 IF length(btrim(coalesce(data_record->>'source','')))<5 THEN RAISE EXCEPTION 'Informe fonte oficial conferida.';END IF;
 IF coalesce(data_record->>'exercise','')<>'' AND (data_record->>'exercise') !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'Exercício fiscal inválido.';END IF;
 IF (coalesce(data_record->>'venal_land','')<>'' OR coalesce(data_record->>'venal_building','')<>'' OR coalesce(data_record->>'venal_total','')<>'' OR coalesce(data_record->>'iptu_amount','')<>'') AND coalesce(data_record->>'exercise','')='' THEN RAISE EXCEPTION 'Informe o exercício dos valores fiscais.';END IF;
 FOR holder IN SELECT value FROM jsonb_array_elements(data_record->'holders') LOOP
 IF jsonb_typeof(holder) IS DISTINCT FROM 'object' OR length(btrim(coalesce(holder->>'name',''))) NOT BETWEEN 2 AND 200 OR coalesce(holder->>'role','') NOT IN ('Proprietário','Coproprietário','Compromissário','Possuidor','Usufrutuário','Responsável tributário') OR length(coalesce(holder->>'document',''))>30 OR (coalesce(holder->>'document','')<>'' AND regexp_replace(holder->>'document','[^0-9]','','g') !~ '^([0-9]{11}|[0-9]{14})$') THEN RAISE EXCEPTION 'Confira nome, vínculo e documento do titular.';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(holder) AS keys(key_name) WHERE keys.key_name NOT IN ('name','role','document','share')) THEN RAISE EXCEPTION 'Campo de titularidade inválido.';END IF;
 IF coalesce(holder->>'share','')<>'' THEN IF (holder->>'share') !~ '^[0-9]{1,3}([.,][0-9]{1,4})?$' THEN RAISE EXCEPTION 'Participação inválida.';END IF;IF replace(holder->>'share',',','.')::numeric>100 THEN RAISE EXCEPTION 'Participação superior a 100%%.';END IF;END IF;
 END LOOP;
 INSERT INTO private.municipal_property_versions_v79(municipality_id,property_id,version,record,actor_id) VALUES(m,target_id,current_version+1,data_record,actor);
 INSERT INTO public.municipal_registry_audit(municipality_id,property_id,actor_id,source) VALUES(m,target_id,actor,btrim(data_record->>'source'));
 END IF;
 SELECT coalesce(max(version),0) INTO current_version FROM private.municipal_property_versions_v79 WHERE municipality_id=m AND property_id=target_id;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO history FROM (SELECT version,record->>'source' AS source,record->>'exercise' AS exercise,updated_at FROM private.municipal_property_versions_v79 WHERE municipality_id=m AND property_id=target_id ORDER BY version DESC LIMIT 50) x;
 RETURN jsonb_build_object('property',to_jsonb(oldrow)||jsonb_build_object('duplicate_count',duplicates),'version',current_version,'supplement',private.property_supplement_v79(m,target_id),'canEdit',can_edit,'history',history);
 END;
 END IF;
 IF a='browse' THEN
  search:=$action$);
IF position('property_save' in s)=0 OR position('INSERT INTO private.municipal_property_versions_v79' in s)=0 OR position('AS duplicate_count' in s)=0 THEN RAISE EXCEPTION 'Patch cadastral incompleto';END IF;
EXECUTE s;END $patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
