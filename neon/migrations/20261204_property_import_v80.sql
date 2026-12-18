BEGIN;
CREATE OR REPLACE FUNCTION private.property_validate_v80(data_record jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,private AS $fn$
DECLARE holder jsonb;field text;field_value text;BEGIN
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

RETURN data_record;END $fn$;
REVOKE ALL ON FUNCTION private.property_validate_v80(jsonb) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.property_ingest_supplement_v80(m uuid,r uuid,actor uuid,supp jsonb) RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,private AS $fn$
DECLARE current_record jsonb;BEGIN
IF supp IS NULL THEN RETURN true;END IF;
PERFORM pg_advisory_xact_lock(hashtextextended('property-version:'||m::text||':'||r::text,0));
SELECT record INTO current_record FROM private.municipal_property_versions_v79 WHERE municipality_id=m AND property_id=r ORDER BY version DESC LIMIT 1;
IF current_record IS NOT NULL THEN RETURN (current_record-'source')=(supp-'source');END IF;
INSERT INTO private.municipal_property_versions_v79(municipality_id,property_id,version,record,actor_id) VALUES(m,r,1,supp,actor);
RETURN true;END $fn$;
REVOKE ALL ON FUNCTION private.property_ingest_supplement_v80(uuid,uuid,uuid,jsonb) FROM PUBLIC,authenticated;
DO $patch$ DECLARE s text;BEGIN
SELECT pg_get_functiondef('public.municipal_registry_ingest_v43(uuid,text,jsonb)'::regprocedure) INTO s;
IF position('property_ingest_supplement_v80' in s)>0 THEN RETURN;END IF;
IF position('admin boolean;' in s)=0 OR position('-- Validate the entire batch before any write.' in s)=0 OR position('ELSE unchanged:=unchanged+1;END IF;' in s)=0 OR position('added:=added+1;' in s)=0 THEN RAISE EXCEPTION 'Contrato de importação divergente';END IF;
s:=replace(s,'admin boolean;','admin boolean; supplements jsonb:=''{}''::jsonb; supp jsonb;');
s:=replace(s,'-- Validate the entire batch before any write.',$code$-- Validate supplemental records before any writes, retain the existing base validation.
FOR item IN SELECT value FROM jsonb_array_elements(p->'rows') LOOP
 IF item ? 'supplement' THEN
 IF jsonb_typeof(item->'supplement') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Complemento cadastral inválido';END IF;
 supp:=private.property_validate_v80((item->'supplement')||jsonb_build_object('source',source_name));
 supplements:=jsonb_set(supplements,ARRAY[lower(btrim(item->>'inscription'))],supp,true);
 END IF;
END LOOP;
p:=jsonb_set(p,'{rows}',(SELECT jsonb_agg(value-'supplement' ORDER BY ord) FROM jsonb_array_elements(p->'rows') WITH ORDINALITY AS e(value,ord)));
-- Validate the entire batch before any write.$code$);
s:=replace(s,'ELSE unchanged:=unchanged+1;END IF;',$code$ELSIF NOT private.property_ingest_supplement_v80(m,oldrow.id,actor,supplements->lower(code)) THEN conflicts:=conflicts+1;conflict_codes:=conflict_codes||jsonb_build_array(code);
ELSE
 IF supplements ? lower(code) THEN INSERT INTO public.municipal_registry_audit(municipality_id,property_id,actor_id,source) VALUES(m,oldrow.id,actor,source_name);END IF;
 unchanged:=unchanged+1;END IF;$code$);
s:=replace(s,'added:=added+1;',$code$IF NOT private.property_ingest_supplement_v80(m,id_new,actor,supplements->lower(code)) THEN RAISE EXCEPTION 'Complemento cadastral divergente';END IF;
added:=added+1;$code$);
EXECUTE s;END $patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
