-- Homologação only: all synthetic data rolls back in a PL/pgSQL subtransaction.
DO $qa$
DECLARE t uuid:=gen_random_uuid(); t2 uuid:=gen_random_uuid(); own uuid:=gen_random_uuid();
 m uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r jsonb;
 d date:=(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF has_function_privilege('anonymous','public.urban_territorial_view_v267(uuid)','EXECUTE') OR NOT has_function_privilege('authenticated','public.urban_territorial_view_v267(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Incorrect privileges';END IF;
 BEGIN
  INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(t,'QA V267','qa-v267-'||left(t::text,8),'active'),(t2,'QA V267 B','qa-v267-b-'||left(t2::text,8),'active');
  INSERT INTO public.profiles(id,municipality_id,role,tipo,full_name,account_status,cpf_cnpj) VALUES(own,t,'profissional_externo','externo','QA V267','active','12345678909');
  INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(own,'neon','qa-fixture-'||own::text);
  INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT t,own,r.id,true FROM public.roles r WHERE r.code::text='profissional_externo';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||own::text,'role','authenticated')::text,true);
  IF public.urban_territorial_view_v267(t)->>'status' IS DISTINCT FROM 'awaiting_verified_map' THEN RAISE EXCEPTION 'Missing base not indicated'; END IF;
  IF public.urban_territorial_view_v267(t2)->>'status' IS DISTINCT FROM 'access_denied' THEN RAISE EXCEPTION 'Tenant isolation broken'; END IF;
  INSERT INTO public.urban_zoning_map_versions_v1(id,municipality_id,version_label,legal_reference,official_source_url,official_source_sha256,effective_from,status,created_by_profile_id)
   VALUES(m,t,'Versão 1','Norma municipal de referência','https://example.invalid/map',repeat('a',64),d-5,'draft_unverified',own);
  INSERT INTO public.urban_zoning_zone_geometries_v1(map_id,municipality_id,zone_code,feature_key,footprint)
   VALUES(m,t,'Z1','zona-1',ST_Multi(ST_MakeEnvelope(-47,-24,-46,-23,4326)));
  IF public.urban_territorial_view_v267(t)->>'status' IS DISTINCT FROM 'awaiting_verified_map' THEN RAISE EXCEPTION 'Unverified layer exposed'; END IF;
  UPDATE public.urban_zoning_map_versions_v1 SET status='verified',verified_by_profile_id=own,verified_at=now(),verification_note='Conferência exclusiva em homologação com rollback.' WHERE id=m;
  INSERT INTO public.properties(id,tenant_id,municipality_id,iptu_code,address) VALUES(p,t,t,'1111','QA privado');
  INSERT INTO public.urban_zoning_parcel_geometries_v1(municipality_id,property_id,footprint,cadastral_source,source_sha256,status,created_by_profile_id)
   VALUES(t,p,ST_Multi(ST_MakeEnvelope(-46.7,-23.7,-46.6,-23.6,4326)),'Base cadastral isolada de homologação',repeat('b',64),'draft_unverified',own);
  r:=public.urban_territorial_view_v267(t);
  IF r->>'status' IS DISTINCT FROM 'verified_map_available' OR r->>'purpose' IS DISTINCT FROM 'visualization_only'
   OR r->>'featureCount' IS DISTINCT FROM '1' OR r->'features'->0->>'zoneCode' IS DISTINCT FROM 'Z1'
   OR r::text LIKE '%QA privado%' OR r::text LIKE '%'||p::text||'%' OR r::text LIKE '%1111%' THEN RAISE EXCEPTION 'Incorrect display or private data leak: %',r;END IF;
  IF public.urban_viability_v266(t,'1111',NULL)->>'status' IS DISTINCT FROM 'base_pending' THEN RAISE EXCEPTION 'Visual map bypassed viability gate'; END IF;
  RAISE EXCEPTION USING ERRCODE='PZ267',MESSAGE='rollback synthetic fixture';
 EXCEPTION WHEN SQLSTATE 'PZ267' THEN NULL;
 END;
END $qa$;
