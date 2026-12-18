-- V43: authenticated canonical batch ingestion. No remote URL fetching, no destructive merge.
CREATE OR REPLACE FUNCTION public.municipal_registry_ingest_v43(m uuid,a text,p jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=off AS $f$
DECLARE actor uuid:=public.current_profile_id(); profile public.profiles%ROWTYPE; dep text; source_name text; item jsonb; k text; val text; code text; existing_count int; oldrow public.properties%ROWTYPE; id_new uuid; added int:=0; unchanged int:=0; conflicts int:=0; area numeric; conflict_codes jsonb:='[]'; result_rows jsonb; total bigint; off int; search text; admin boolean;
BEGIN
 SELECT * INTO profile FROM public.profiles WHERE id=actor AND municipality_id=m AND deleted_at IS NULL AND account_status='active';
 IF profile.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 SELECT upper(d.code) INTO dep FROM public.departments d WHERE d.id=profile.department_id AND d.municipality_id=m AND d.is_active;
 admin:=profile.role='prefeitura_admin';
 IF NOT admin AND NOT coalesce(dep='IPTU' AND profile.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor','fiscal'),false) THEN RAISE EXCEPTION 'Acesso restrito ao cadastro imobiliário.' USING ERRCODE='42501'; END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN admin THEN 'module:Configurações' ELSE 'module:Financeiro' END,0);
 IF a='browse' THEN
  search:=left(btrim(coalesce(p->>'search','')),100);off:=greatest(0,least(100000,coalesce((p->>'offset')::int,0)));
  SELECT count(*) INTO total FROM public.properties t WHERE t.municipality_id=m AND t.tenant_id=m AND (search='' OR position(lower(search) IN lower(concat_ws(' ',t.iptu_code,t.address,t.registry_code,t.zone_code,t.usage_type)))>0);
  SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO result_rows FROM (SELECT id,iptu_code,address,registry_code,lot,block,zone_code,usage_type,area_m2,construction_standard,work_type,building_type FROM public.properties t WHERE t.municipality_id=m AND t.tenant_id=m AND (search='' OR position(lower(search) IN lower(concat_ws(' ',t.iptu_code,t.address,t.registry_code,t.zone_code,t.usage_type)))>0) ORDER BY iptu_code,id LIMIT 30 OFFSET off) x;
  RETURN jsonb_build_object('rows',result_rows,'total',total);
 END IF;
 IF admin THEN RAISE EXCEPTION 'Importação restrita à unidade IPTU.' USING ERRCODE='42501'; END IF;
 IF a IS DISTINCT FROM 'ingest' OR jsonb_typeof(p->'rows') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Lote inválido.'; END IF;
 source_name:=btrim(coalesce(p->>'source',''));
 IF length(source_name) NOT BETWEEN 5 AND 500 OR jsonb_array_length(p->'rows') NOT BETWEEN 1 AND 250 OR octet_length(p::text)>1500000 THEN RAISE EXCEPTION 'Limite do lote ou origem inválido.'; END IF;
 -- Validate the entire batch before any write.
 FOR item IN SELECT value FROM jsonb_array_elements(p->'rows') LOOP
  IF jsonb_typeof(item)<>'object' THEN RAISE EXCEPTION 'Registro inválido.'; END IF;
  FOR k IN SELECT jsonb_object_keys(item) LOOP
   IF k NOT IN ('inscription','address','registryCode','lot','block','zoneCode','usageType','areaM2','constructionStandard','workType','buildingType') OR jsonb_typeof(item->k) NOT IN ('string','null') THEN RAISE EXCEPTION 'Campo não homologado ou tipo inválido.'; END IF;
   val:=coalesce(item->>k,'');
   IF length(val)>(CASE WHEN k='address' THEN 500 WHEN k='areaM2' THEN 40 ELSE 100 END) THEN RAISE EXCEPTION 'Campo excede limite.'; END IF;
  END LOOP;
  IF length(btrim(coalesce(item->>'inscription','')))<2 OR length(btrim(coalesce(item->>'address','')))<5 THEN RAISE EXCEPTION 'Inscrição ou endereço inválido.'; END IF;
  val:=coalesce(item->>'areaM2','');IF val<>'' THEN IF val !~ '^[0-9]+(\.[0-9]+)?$' THEN RAISE EXCEPTION 'Área inválida.'; END IF; IF val::numeric>1000000000000 THEN RAISE EXCEPTION 'Área inválida.'; END IF; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p->'rows') x GROUP BY lower(btrim(x->>'inscription')) HAVING count(*)>1) THEN RAISE EXCEPTION 'Inscrições repetidas no lote.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('property-registry:'||m::text,0));
 FOR item IN SELECT value FROM jsonb_array_elements(p->'rows') LOOP
  code:=btrim(item->>'inscription');area:=nullif(item->>'areaM2','')::numeric;
  SELECT count(*) INTO existing_count FROM public.properties t WHERE t.municipality_id=m AND t.tenant_id=m AND lower(btrim(t.iptu_code))=lower(code);
  IF existing_count>1 THEN conflicts:=conflicts+1;conflict_codes:=conflict_codes||jsonb_build_array(code);CONTINUE; END IF;
  IF existing_count=1 THEN
   SELECT * INTO oldrow FROM public.properties t WHERE t.municipality_id=m AND t.tenant_id=m AND lower(btrim(t.iptu_code))=lower(code);
   IF btrim(oldrow.address) IS DISTINCT FROM btrim(item->>'address') OR EXISTS(SELECT 1 FROM (VALUES ('registryCode',oldrow.registry_code),('lot',oldrow.lot),('block',oldrow.block),('zoneCode',oldrow.zone_code),('usageType',oldrow.usage_type),('constructionStandard',oldrow.construction_standard),('workType',oldrow.work_type),('buildingType',oldrow.building_type)) x(key,value) WHERE nullif(item->>x.key,'') IS NOT NULL AND nullif(item->>x.key,'') IS DISTINCT FROM x.value) OR (area IS NOT NULL AND area IS DISTINCT FROM oldrow.area_m2) THEN conflicts:=conflicts+1;conflict_codes:=conflict_codes||jsonb_build_array(code);ELSE unchanged:=unchanged+1;END IF;
   CONTINUE;
  END IF;
  INSERT INTO public.properties(tenant_id,municipality_id,iptu_code,address,registry_code,lot,block,zone_code,usage_type,area_m2,construction_standard,work_type,building_type) VALUES(m,m,code,btrim(item->>'address'),nullif(item->>'registryCode',''),nullif(item->>'lot',''),nullif(item->>'block',''),nullif(item->>'zoneCode',''),nullif(item->>'usageType',''),area,nullif(item->>'constructionStandard',''),nullif(item->>'workType',''),nullif(item->>'buildingType','')) RETURNING id INTO id_new;
  INSERT INTO public.municipal_registry_audit(municipality_id,property_id,actor_id,source) VALUES(m,id_new,actor,source_name);
  added:=added+1;
 END LOOP;
 RETURN jsonb_build_object('inserted',added,'existing',unchanged,'conflicts',conflicts,'conflict_codes',conflict_codes);
END $f$;
REVOKE ALL ON FUNCTION public.municipal_registry_ingest_v43(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_registry_ingest_v43(uuid,text,jsonb) TO authenticated;
