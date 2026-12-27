-- QA-only, transaction rollback: simulated authenticated professional and fictional
-- R2 metadata, never payment or an actual storage write.
DO $test$
DECLARE
 _profile uuid; _tenant uuid; _sub text; _other text; _key text; _key2 text; _key3 text;
 _payload jsonb; _docs jsonb; _result jsonb; _again jsonb; _recover jsonb; _legacy_a jsonb; _legacy_b jsonb;
 _id uuid; _guide uuid; _legacy_id uuid; _duplicate_id uuid; _n integer:=0; _denied boolean;
 _stage text:='profile'; _hash text:=encode(sha256(convert_to('QA ONLY fictional bytes','UTF8')),'hex');
BEGIN
 SELECT p.created_by_profile_id,p.tenant_id,i.provider_user_id INTO _profile,_tenant,_sub
 FROM public.processes p JOIN public.profile_auth_identities i ON i.profile_id=p.created_by_profile_id AND i.is_active AND i.provider='neon'
 WHERE p.protocol_number='PM-2026-00005' LIMIT 1;
 IF _profile IS NULL OR _sub IS NULL THEN RAISE EXCEPTION 'QA identity not found'; END IF;
 BEGIN
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',_sub,'role','authenticated')::text,true);
   IF public.current_profile_id() IS DISTINCT FROM _profile OR public.current_role_code()<>'profissional_externo' THEN RAISE EXCEPTION 'QA identity not resolved'; END IF;
   _key:=format('municipalities/%s/protocols/%s/%s-qa.pdf',_tenant,_profile,gen_random_uuid());
   _key2:=format('municipalities/%s/protocols/%s/%s-qa2.pdf',_tenant,_profile,gen_random_uuid());
   _key3:=format('municipalities/%s/protocols/%s/%s-qa3.pdf',_tenant,_profile,gen_random_uuid());
   _docs:=jsonb_build_array(jsonb_build_object('label','Projeto Arquitetônico','fileName','qa.pdf','filePath',_key,'fileHash',_hash,'fileSizeBytes',24,'required',true,'source','profissional','reviewStatus','pendente','annotations','[]'::jsonb));
   _payload:=jsonb_build_object('title','QA V249 FICTÍCIO','type','Aprovação de Projeto Residencial','address','Rua QA','iptu','QA-V249','registration','QA','area',42,'ownerName','QA Ficticio','technicalLead','Profissional QA','documents',_docs,'clientDraftNumber','PRE-QA-V249-'||gen_random_uuid()::text);
   _stage:='atomic create';
   _result:=public.create_external_process_v4(_tenant,_payload,'PM',NULL);
   _id:=(_result->>'process_id')::uuid;_guide:=(_result->>'guide_id')::uuid;
   IF (_result->>'documents_confirmed')::int<>1 OR NOT EXISTS(SELECT 1 FROM public.process_documents WHERE process_id=_id AND file_hash=_hash AND file_size_bytes=24 AND is_valid) THEN RAISE EXCEPTION 'True attachment missing'; END IF;
   _n:=_n+1;
   _stage:='idempotent retry';
   _again:=public.create_external_process_v4(_tenant,_payload,'PM',NULL);
   IF _again->>'process_id'<>_id::text OR _again->>'guide_id'<>_guide::text OR (SELECT count(*) FROM public.payment_guides WHERE process_id=_id)<>1 THEN RAISE EXCEPTION 'Duplicate guide'; END IF;
   _n:=_n+1;
   _stage:='replace pending required attachment';
   _docs:=jsonb_build_array((_docs->0)||jsonb_build_object('filePath',_key2,'fileName','qa2.pdf'));
   _payload:=jsonb_set(_payload,'{documents}',_docs);
   _again:=public.create_external_process_v4(_tenant,_payload,'PM',_result->>'pre_protocol_number');
   IF _again->>'guide_id'<>_guide::text OR (SELECT count(*) FROM public.process_documents WHERE process_id=_id AND is_valid)<>1 OR NOT EXISTS(SELECT 1 FROM public.process_documents WHERE process_id=_id AND file_path=_key AND NOT is_valid) THEN RAISE EXCEPTION 'Replacement or guide integrity failed'; END IF;
   _n:=_n+1;
   _stage:='invalid hash is blocked';
   _denied:=false;
   BEGIN PERFORM public.create_external_process_v4(_tenant,jsonb_set(_payload,'{documents}',jsonb_build_array((_docs->0)-'fileHash')),'PM',NULL);
   EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%integridade confirmada%' THEN _denied:=true; ELSE RAISE; END IF; END;
   IF NOT _denied THEN RAISE EXCEPTION 'Invalid hash accepted'; END IF; _n:=_n+1;
   _stage:='foreign R2 path blocked';
   _denied:=false;
   BEGIN PERFORM public.create_external_process_v4(_tenant,jsonb_set(_payload,'{documents}',jsonb_build_array((_docs->0)||jsonb_build_object('filePath',replace(_key2,_profile::text,gen_random_uuid()::text)))),'PM',NULL);
   EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%integridade confirmada%' THEN _denied:=true; ELSE RAISE; END IF; END;
   IF NOT _denied THEN RAISE EXCEPTION 'Foreign path accepted'; END IF; _n:=_n+1;
   _stage:='legacy duplicate recovery';
   _docs:=jsonb_build_array((_docs->0)||jsonb_build_object('filePath',_key3,'fileName','qa3.pdf'));
   _payload:=jsonb_set(_payload-'clientDraftNumber','{documents}',_docs);
   _legacy_a:=public.create_external_process_v3(_tenant,_payload,'PM',NULL);
   _legacy_b:=public.create_external_process_v3(_tenant,_payload,'PM',NULL);
   _legacy_id:=(_legacy_a->>'process_id')::uuid; _duplicate_id:=(_legacy_b->>'process_id')::uuid;
   UPDATE public.processes SET preprotocol_payload=_payload WHERE id IN (_legacy_id,_duplicate_id);
   _recover:=public.create_external_process_v4(_tenant,_payload||jsonb_build_object('clientDraftNumber','PRE-QA-RECOVER-'||gen_random_uuid()::text),'PM',NULL);
   IF _recover->>'process_id' NOT IN (_legacy_id::text,_duplicate_id::text) OR (_recover->>'duplicates_retired')::int<>1 OR
      (SELECT count(*) FROM public.payment_guides WHERE process_id IN (_legacy_id,_duplicate_id) AND status='pendente')<>1 OR
      (SELECT count(*) FROM public.payment_guides WHERE process_id IN (_legacy_id,_duplicate_id) AND status='cancelada')<>1 OR
      NOT EXISTS(SELECT 1 FROM public.process_documents WHERE process_id=(_recover->>'process_id')::uuid AND file_hash=_hash AND file_size_bytes=24)
   THEN RAISE EXCEPTION 'Legacy retry did not recover one canonical guide: %',_recover; END IF;
   _n:=_n+1;
   _stage:='cancelled duplicate is not editable';
   _denied:=false;
   BEGIN PERFORM public.get_external_preprotocol_draft_v1((SELECT pre_protocol_number FROM public.processes WHERE id IN (_legacy_id,_duplicate_id) AND status='arquivado'));
   EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%Pré-protocolo arquivado%' THEN _denied:=true; ELSE RAISE; END IF; END;
   IF NOT _denied THEN RAISE EXCEPTION 'Cancelled duplicate could be reopened'; END IF; _n:=_n+1;
   _stage:='remote draft preserves verified hash';
   IF (public.get_external_preprotocol_draft_v1(_recover->>'pre_protocol_number')->'payload'->'documents'->0->>'fileHash') IS DISTINCT FROM _hash THEN RAISE EXCEPTION 'Hash lost on reopen'; END IF;
   _n:=_n+1;
   RAISE EXCEPTION USING ERRCODE='PZZ01',MESSAGE='rollback success';
 EXCEPTION WHEN SQLSTATE 'PZZ01' THEN
   PERFORM set_config('sigapro.qa_v249_result',jsonb_build_object('ok',true,'checks',_n,'rolled_back',true)::text,true);
 WHEN OTHERS THEN
   PERFORM set_config('sigapro.qa_v249_result',jsonb_build_object('ok',false,'stage',_stage,'error',SQLERRM,'checks',_n,'rolled_back',true)::text,true);
 END;
END $test$;
