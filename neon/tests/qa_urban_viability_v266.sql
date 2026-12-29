-- Homologação only. Synthetic geometry, law and profiles always roll back.
DO $qa$
DECLARE t uuid:=gen_random_uuid(); t2 uuid:=gen_random_uuid(); own uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); v uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid(); extra uuid:=gen_random_uuid(); r jsonb;
 d date:=(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF has_function_privilege('anonymous','public.urban_viability_v266(uuid,text,text)','EXECUTE')
 OR has_function_privilege('authenticated','sigapro_private.urban_viability_rules_v266(uuid,text,date,text)','EXECUTE') THEN RAISE EXCEPTION 'Improper function privilege'; END IF;
 BEGIN
 INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(t,'QA V266','qa-v266-'||left(t::text,8),'active'),(t2,'QA V266 B','qa-v266-b-'||left(t2::text,8),'active');
 INSERT INTO public.profiles(id,municipality_id,role,tipo,full_name,account_status,cpf_cnpj) VALUES(own,t,'profissional_externo','externo','QA V266 sintético','active','12345678909');
 INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(own,'neon','qa-fixture-'||own::text);
 INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT t,own,r.id,true FROM public.roles r WHERE r.code::text='profissional_externo';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||own::text,'role','authenticated')::text,true);
 r:=public.urban_viability_v266(t,NULL,NULL);
 IF r->>'status' IS DISTINCT FROM 'readiness' OR r->>'mapReady' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Readiness mismatch %',r; END IF;
 IF public.urban_viability_v266(t2,'0010023',NULL)->>'status' IS DISTINCT FROM 'access_denied' THEN RAISE EXCEPTION 'Cross tenant access'; END IF;
 IF public.urban_viability_v266(t,'12',NULL)->>'status' IS DISTINCT FROM 'invalid_input' THEN RAISE EXCEPTION 'Invalid IPTU accepted'; END IF;
 IF public.urban_viability_v266(t,'001.002-3',NULL)->>'status' IS DISTINCT FROM 'base_pending' THEN RAISE EXCEPTION 'Missing base not blocked'; END IF;
 INSERT INTO public.properties(id,tenant_id,municipality_id,iptu_code,address) VALUES(p,t,t,'001.002-3','Synthetic QA address');
 INSERT INTO public.urban_zoning_map_versions_v1(id,municipality_id,version_label,legal_reference,official_source_url,official_source_sha256,effective_from,status,created_by_profile_id,verified_by_profile_id,verified_at,verification_note)
 VALUES(m,t,'Versão 1','Referência da norma municipal','https://example.invalid/map',repeat('a',64),d-5,'verified',own,own,now(),'Conferência exclusiva no banco de homologação com rollback.');
 INSERT INTO public.urban_zoning_zone_geometries_v1(id,map_id,municipality_id,zone_code,feature_key,footprint)
 VALUES(g,m,t,'Z1','zona-1',ST_Multi(ST_MakeEnvelope(-47,-24,-46,-23,4326)));
 INSERT INTO public.urban_zoning_parcel_geometries_v1(municipality_id,property_id,footprint,cadastral_source,source_sha256,status,created_by_profile_id,verified_by_profile_id,verified_at,verification_note)
 VALUES(t,p,ST_Multi(ST_MakeEnvelope(-46.7,-23.7,-46.6,-23.6,4326)),'Base cadastral isolada de homologação',repeat('b',64),'verified',own,own,now(),'Conferência exclusiva no banco de homologação com rollback.');
 r:=public.urban_viability_v266(t,'0010023',NULL);
 IF r->>'status' IS DISTINCT FROM 'zone_only' OR r->>'zoneCode' IS DISTINCT FROM 'Z1' OR r ? 'propertyId' OR r ? 'address' THEN RAISE EXCEPTION 'Zone-only contract invalid: %',r; END IF;
 IF public.urban_viability_v266(t,'0010024',NULL)->>'status' IS DISTINCT FROM 'parcel_unverified_or_ambiguous' THEN RAISE EXCEPTION 'Wrong IPTU exposed'; END IF;
 INSERT INTO public.urban_regulation_versions(id,municipality_id,zone_code,use_code,effective_from,version,status,rules,created_by_profile_id,activated_by_profile_id,activated_at)
 VALUES(v,t,'Z1','RESIDENCIAL',d-2,1,'active','[{"metric":"occupancy_percent","limit":60,"reference":"Artigo municipal 10"}]'::jsonb,own,own,now());
 IF public.urban_viability_v266(t,'0010023','RESIDENCIAL')->>'status' IS DISTINCT FROM 'zone_only' THEN RAISE EXCEPTION 'Unverified parameter released'; END IF;
 INSERT INTO public.urban_legal_evidence_catalog(id,municipality_id,document_title,document_sha256,page_number,metric,excerpt,confirmed_by_profile_id)
 VALUES(e,t,'Norma municipal de referência',repeat('c',64),10,'occupancy_percent','Taxa de ocupação máxima de 60 por cento.',own);
 INSERT INTO public.urban_legal_evidence_scopes(id,evidence_id,municipality_id,zone_code,use_code,effective_from,confirmed_by_profile_id,verification_method)
 VALUES(s,e,t,'Z1','RESIDENCIAL',d-3,own,'text_layer_verified');
 r:=public.urban_viability_v266(t,'001.002-3',NULL);
 IF r->>'status' IS DISTINCT FROM 'uses_available' OR r->'uses' IS DISTINCT FROM '["RESIDENCIAL"]'::jsonb THEN RAISE EXCEPTION 'Uses unavailable %',r; END IF;
 r:=public.urban_viability_v266(t,'001.002-3','RESIDENCIAL');
 IF r->>'status' IS DISTINCT FROM 'parameters_available' OR r->'parameters'->0->>'limit' IS DISTINCT FROM '60'
 OR r->'parameters'->0->>'page' IS DISTINCT FROM '10' OR r->>'legalConformity' IS DISTINCT FROM 'not_evaluated' THEN RAISE EXCEPTION 'Parameters invalid %',r; END IF;
 IF public.urban_viability_v266(t,'0010023','INDUSTRIAL')->>'status' IS DISTINCT FROM 'use_unavailable' THEN RAISE EXCEPTION 'Unknown use accepted'; END IF;
 INSERT INTO public.urban_zoning_zone_geometries_v1(id,map_id,municipality_id,zone_code,feature_key,footprint)
 VALUES(extra,m,t,'Z2','zona-2',ST_Multi(ST_MakeEnvelope(-46.65,-23.75,-46.5,-23.5,4326)));
 IF public.urban_viability_v266(t,'0010023','RESIDENCIAL')->>'status' IS DISTINCT FROM 'zone_unverified_or_boundary' THEN RAISE EXCEPTION 'Boundary accepted'; END IF;
 RAISE EXCEPTION USING ERRCODE='PZ266',MESSAGE='rollback synthetic QA fixture';
 EXCEPTION WHEN SQLSTATE 'PZ266' THEN NULL;
 END;
END $qa$;
