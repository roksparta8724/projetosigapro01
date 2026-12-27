-- QA ONLY. Run on a verified isolated Neon branch, never production.
-- In the SAME session/transaction, set sigapro.qa_fixture_allowed='yes'
-- and sigapro.qa_source_tenant to the source municipality UUID.
-- Uses synthetic identities and transaction-local JWT claims; does NOT test real login.
-- The inner exception rolls back every fixture before returning evidence.
BEGIN;
CREATE TEMP TABLE qa_department_results(code text,checks int,failed_step text,error text) ON COMMIT DROP;
DO $qa$
DECLARE linked_id uuid; source_m uuid; tm uuid:=gen_random_uuid(); x record; pid uuid; role_code text; idmap jsonb:='{}'; pmap jsonb:='{}'; r jsonb; a jsonb; n int; denied boolean; step text:='setup'; checks int; outcomes jsonb:='[]'; msg text; expected_ti boolean; target_pid uuid; docid uuid; request_key uuid; payload jsonb; adminpid uuid:=gen_random_uuid(); expected_grants jsonb; service_expected text; service_id uuid; service_key uuid; svc_payload jsonb; prot_pid uuid; fisc_pid uuid; iptu_pid uuid; property_id uuid; doc_kind text; flow_checks int:=0; protocol text;
BEGIN
 IF current_setting('sigapro.qa_fixture_allowed',true) IS DISTINCT FROM 'yes' THEN RAISE EXCEPTION 'Explicit QA fixture authorization required'; END IF;
 source_m:=nullif(current_setting('sigapro.qa_source_tenant',true),'')::uuid;
 IF source_m IS NULL OR (SELECT count(*) FROM public.departments WHERE municipality_id=source_m AND is_active)<>48 THEN RAISE EXCEPTION 'Expected source municipality with exactly 48 active units'; END IF;
 BEGIN
  INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(tm,'QA 48 UNIDADES TEMPORARIO','qa-48-'||left(tm::text,8),'active');
  INSERT INTO public.client_plan_assignments(municipality_id,plan_id,contract_status,starts_at,ends_at,billing_cycle) SELECT tm,plan_id,contract_status,starts_at,ends_at,billing_cycle FROM public.client_plan_assignments WHERE municipality_id=source_m ORDER BY created_at DESC LIMIT 1;
  FOR x IN SELECT id FROM public.departments WHERE municipality_id=source_m AND is_active LOOP idmap:=idmap||jsonb_build_object(x.id::text,gen_random_uuid()); END LOOP;
  INSERT INTO public.departments(id,municipality_id,name,code,is_active,parent_department_id,unit_type,sort_order)
  SELECT (idmap->>d.id::text)::uuid,tm,d.name,d.code,true,(idmap->>d.parent_department_id::text)::uuid,d.unit_type,d.sort_order FROM public.departments d WHERE d.municipality_id=source_m AND d.is_active;
  FOR x IN SELECT id,code,name FROM public.departments WHERE municipality_id=tm ORDER BY code LOOP
   pid:=gen_random_uuid(); role_code:=CASE x.code WHEN 'ANU' THEN 'analista' WHEN 'FIN' THEN 'financeiro' WHEN 'FISC' THEN 'fiscal' ELSE 'setor_intersetorial' END;
   INSERT INTO public.profiles(id,municipality_id,department_id,role,tipo,full_name,account_status) VALUES(pid,tm,x.id,role_code,'interno','QA sintético '||x.code,'active');
   INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(pid,'neon','qa-fixture-'||pid::text);
   INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT tm,pid,rr.id,true FROM public.roles rr WHERE rr.code::text=role_code;
   INSERT INTO public.municipal_staff_assignments(municipality_id,profile_id,department_id,role_code,is_active) VALUES(tm,pid,x.id,role_code,true) ON CONFLICT (municipality_id,profile_id,department_id) DO NOTHING;
   pmap:=pmap||jsonb_build_object(x.id::text,pid);
  END LOOP;
  INSERT INTO public.profiles(id,municipality_id,role,tipo,full_name,account_status) VALUES(adminpid,tm,'prefeitura_admin','interno','QA sintético ADMIN','active');
  INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(adminpid,'neon','qa-fixture-'||adminpid::text);
  INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT tm,adminpid,rr.id,true FROM public.roles rr WHERE rr.code::text='prefeitura_admin';
  FOR x IN SELECT id,code,name FROM public.departments WHERE municipality_id=tm ORDER BY code LOOP
   pid:=(pmap->>x.id::text)::uuid;SELECT (pmap->>id::text)::uuid INTO STRICT target_pid FROM public.departments WHERE municipality_id=tm AND code=CASE WHEN x.code='ANU' THEN 'FIN' ELSE 'ANU' END;checks:=0;msg:=null;
   BEGIN
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||pid::text,'role','authenticated')::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    step:='identity'; IF public.current_profile_id() IS DISTINCT FROM pid THEN RAISE EXCEPTION 'Identity mismatch'; END IF;checks:=checks+1;
    step:='organization'; SELECT count(*) INTO n FROM public.list_internal_municipal_departments_v1(tm);IF n<>48 THEN RAISE EXCEPTION 'Org count %',n;END IF;checks:=checks+1;
    step:='assignment';r:=public.list_municipal_staff_assignments_v1();IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r) e WHERE e->>'departmentId'=x.id::text AND e->>'isCurrent'='true') THEN RAISE EXCEPTION 'Current unit mismatch';END IF;checks:=checks+1;
    step:='cross_tenant';denied:=false;BEGIN PERFORM public.list_internal_municipal_departments_v1(source_m);EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%Sem permissão%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Cross tenant accessible';END IF;checks:=checks+1;
    step:='ti_context';r:=public.municipal_ti_login_context_v1(tm);expected_ti:=x.code='TI' OR x.code LIKE 'TI-%';IF (r->>'isTi')::boolean IS DISTINCT FROM expected_ti OR (r->>'allowed')::boolean IS DISTINCT FROM NOT expected_ti THEN RAISE EXCEPTION 'TI gate mismatch: %',r;END IF;checks:=checks+1;
    step:='service_context';IF x.code='FISC' AND r->>'serviceMode' IS DISTINCT FROM 'fiscal' OR x.code='IPTU' AND r->>'serviceMode' IS DISTINCT FROM 'cadastro' THEN RAISE EXCEPTION 'Service context mismatch';END IF;checks:=checks+1;
    step:='communication_access';a:=public.municipal_ti_workspace_v1(tm,'access','{}');IF a->>'admin'<>'false' OR a->>'support'<>'false' THEN RAISE EXCEPTION 'Excess privilege';END IF;checks:=checks+1;
    step:='admin_grant_denied';denied:=false;BEGIN PERFORM public.municipal_ti_workspace_v1(tm,'grant_list','{}');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Grant list leaked';END IF;checks:=checks+1;
    step:='service_scope';service_expected:=CASE x.code WHEN 'ADM' THEN 'protocolo' WHEN 'PROT' THEN 'protocolo' WHEN 'FIN' THEN 'finance' WHEN 'TRIB' THEN 'finance' WHEN 'FISC' THEN 'fiscal' WHEN 'IPTU' THEN 'cadastro' ELSE NULL END;
    IF service_expected IS NULL THEN denied:=false;BEGIN PERFORM public.municipal_service_v1(tm,'context','{}');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Unauthorized municipal service';END IF;checks:=checks+1;
    ELSE
     r:=public.municipal_service_v1(tm,'context','{}');IF r->>'mode' IS DISTINCT FROM service_expected THEN RAISE EXCEPTION 'Service mode mismatch %',r->>'mode';END IF;checks:=checks+1;
     step:='service_list';r:=public.municipal_service_v1(tm,'list',jsonb_build_object('kind','numeracao'));IF jsonb_typeof(r->'rows') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Service list invalid';END IF;checks:=checks+1;
     step:='service_admin_denied';denied:=false;BEGIN PERFORM public.municipal_service_v1(tm,'set_predial_fee_policy',jsonb_build_object('required',false,'source','QA synthetic'));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Nonadmin changed fee policy';END IF;checks:=checks+1;
     IF x.code='PROT' THEN
      step:='predial_create';service_key:=gen_random_uuid();svc_payload:=jsonb_build_object('kind','numeracao','applicant','QA fictício','address','Rua fictícia QA','inscription','QA-01','clientRequestKey',service_key);
      r:=public.municipal_service_v1(tm,'create',svc_payload);service_id:=(r#>>'{request,id}')::uuid;IF service_id IS NULL OR r#>>'{request,status}'<>'rascunho' OR r#>>'{request,intake_channel}'<>'balcao' THEN RAISE EXCEPTION 'Predial draft failed';END IF;checks:=checks+1;
      step:='predial_idempotence';r:=public.municipal_service_v1(tm,'create',svc_payload);IF r#>>'{request,id}'<>service_id::text OR r->>'replayed'<>'true' THEN RAISE EXCEPTION 'Predial duplicate';END IF;checks:=checks+1;
      step:='predial_list_draft';r:=public.municipal_service_v1(tm,'list',jsonb_build_object('kind','numeracao'));IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'rows') e WHERE e->>'id'=service_id::text) THEN RAISE EXCEPTION 'Predial draft missing';END IF;checks:=checks+1;
     ELSIF x.code='IPTU' THEN
      step:='registry_import';svc_payload:=jsonb_build_object('source','QA FICTICIO','rows',jsonb_build_array(jsonb_build_object('inscription','QA-01','address','Rua fictícia QA')));
      r:=public.municipal_service_v1(tm,'registry_import',svc_payload);IF (r->>'inserted')::int<>1 THEN RAISE EXCEPTION 'Import failed';END IF;checks:=checks+1;
      step:='registry_idempotence';r:=public.municipal_service_v1(tm,'registry_import',svc_payload);IF (r->>'existing')::int<>1 OR (r->>'inserted')::int<>0 THEN RAISE EXCEPTION 'Import duplicate';END IF;checks:=checks+1;
      step:='registry_query';r:=public.municipal_service_v1(tm,'registry_browse',jsonb_build_object('search','QA-01'));IF (r->>'total')::int<>1 THEN RAISE EXCEPTION 'Registry query failed';END IF;checks:=checks+1;
     END IF;
    END IF;
    -- V158 requires an officialized municipal process. Never use an existing case.
    step:='communication_process';EXECUTE 'RESET ROLE';
    linked_id:=gen_random_uuid();
    INSERT INTO public.processes(id,tenant_id,municipality_id,protocol_number,title,process_type,created_by_profile_id,officialized_at)
    VALUES(linked_id,tm,tm,'QA-'||linked_id,'QA temporário','Aprovação de Projeto Comercial',pid,now());
    INSERT INTO public.process_parties(process_id,tenant_id,municipality_id,profile_id,party_type,display_name)
    VALUES(linked_id,tm,tm,target_pid,'interno','QA destinatário');
    EXECUTE 'SET LOCAL ROLE authenticated';
    step:='communication_draft';request_key:=gen_random_uuid();payload:=jsonb_build_object('folder','comunicacoes','kind','memorando','subject','QA sintético '||x.code,'body','Documento fictício descartável sem valor oficial','processId',linked_id,'recipientId',target_pid,'clientRequestKey',request_key);
    IF expected_ti THEN denied:=false;BEGIN PERFORM public.municipal_ti_workspace_v1(tm,'doc_create',payload);EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Undelegated TI compose allowed';END IF;checks:=checks+1;
     step:='ti_delegation_fixture';EXECUTE 'RESET ROLE';INSERT INTO public.municipal_it_delegations(municipality_id,profile_id,granted_by,active) VALUES(tm,pid,adminpid,true);
     SELECT coalesce(jsonb_agg(jsonb_build_object('folder',folder,'can_edit',can_edit) ORDER BY folder),'[]') INTO expected_grants FROM public.municipal_ti_sector_defaults_v1(x.code);
     PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||adminpid::text,'role','authenticated')::text,true);EXECUTE 'SET LOCAL ROLE authenticated';
     step:='ti_grant_preset';r:=public.municipal_ti_workspace_v1(tm,'grant_preset',jsonb_build_object('profileId',pid,'model',x.code));IF r->>'ok'<>'true' THEN RAISE EXCEPTION 'Preset rejected';END IF;checks:=checks+1;
     PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||pid::text,'role','authenticated')::text,true);
     step:='ti_authorized_login';r:=public.municipal_ti_login_context_v1(tm);IF r->>'allowed'<>'true' OR r->>'isTi'<>'true' THEN RAISE EXCEPTION 'Delegated TI still denied';END IF;checks:=checks+1;
     step:='ti_exact_permissions';r:=public.municipal_ti_workspace_v1(tm,'access','{}');IF r->>'support'<>'true' OR r->>'admin'<>'false' OR NOT ((r->'grants') @> expected_grants AND expected_grants @> (r->'grants')) THEN RAISE EXCEPTION 'Grant preset mismatch: %',r;END IF;checks:=checks+1;
     step:='ti_delegated_compose';IF x.code='TI-INF' THEN denied:=false;BEGIN PERFORM public.municipal_ti_workspace_v1(tm,'doc_create',payload);EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'TI-INF compose allowed';END IF;ELSE r:=public.municipal_ti_workspace_v1(tm,'doc_create',payload);IF r#>>'{document,status}'<>'draft' THEN RAISE EXCEPTION 'TI compose failed';END IF;END IF;checks:=checks+1;

    ELSE
     r:=public.municipal_ti_workspace_v1(tm,'doc_create',payload);docid:=(r#>>'{document,id}')::uuid;IF docid IS NULL OR r#>>'{document,status}'<>'draft' THEN RAISE EXCEPTION 'Draft failed';END IF;checks:=checks+1;
     step:='idempotence';r:=public.municipal_ti_workspace_v1(tm,'doc_create',payload);IF r#>>'{document,id}'<>docid::text OR r->>'replayed'<>'true' THEN RAISE EXCEPTION 'Duplicate draft';END IF;checks:=checks+1;
     step:='draft_detail';r:=public.municipal_ti_workspace_v1(tm,'doc_detail',jsonb_build_object('folder','comunicacoes','id',docid));IF r#>>'{document,id}'<>docid::text THEN RAISE EXCEPTION 'Draft detail mismatch';END IF;checks:=checks+1;
     step:='draft_list';r:=public.municipal_ti_workspace_v1(tm,'doc_list',jsonb_build_object('folder','comunicacoes','box','draft'));IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'rows') e WHERE e->>'id'=docid::text) THEN RAISE EXCEPTION 'Draft missing from box';END IF;checks:=checks+1;
     step:='draft_isolation';r:=public.municipal_ti_workspace_v1(tm,'doc_list',jsonb_build_object('folder','comunicacoes','box','all'));IF EXISTS(SELECT 1 FROM jsonb_array_elements(r->'rows') e WHERE e->>'id'=docid::text) THEN RAISE EXCEPTION 'Draft visible in all box';END IF;checks:=checks+1;
     step:='recipient_draft_denied';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||target_pid::text,'role','authenticated')::text,true);denied:=false;BEGIN PERFORM public.municipal_ti_workspace_v1(tm,'doc_detail',jsonb_build_object('folder','comunicacoes','id',docid));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Recipient accessed unsigned draft';END IF;checks:=checks+1;
    END IF;
    EXECUTE 'RESET ROLE';
   EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;EXECUTE 'RESET ROLE';END;
   outcomes:=outcomes||jsonb_build_array(jsonb_build_object('code',x.code,'checks',checks,'failed_step',CASE WHEN msg IS NULL THEN null ELSE step END,'error',msg));
  END LOOP;
  -- End-to-end service journey in synthetic municipality: metadata only, never a real PDF upload.
  BEGIN
   SELECT (pmap->>id::text)::uuid INTO prot_pid FROM public.departments WHERE municipality_id=tm AND code='PROT';
   SELECT (pmap->>id::text)::uuid INTO fisc_pid FROM public.departments WHERE municipality_id=tm AND code='FISC';
   SELECT (pmap->>id::text)::uuid INTO iptu_pid FROM public.departments WHERE municipality_id=tm AND code='IPTU';
   SELECT id INTO property_id FROM public.properties WHERE municipality_id=tm AND iptu_code='QA-01';
   step:='predial_missing_documents';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||prot_pid::text,'role','authenticated')::text,true);EXECUTE 'SET LOCAL ROLE authenticated';denied:=false;BEGIN PERFORM public.municipal_service_v1(tm,'submit',jsonb_build_object('id',service_id));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%Anexe a documentação%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Missing docs not blocked';END IF;flow_checks:=flow_checks+1;
   r:=public.municipal_service_v1(tm,'context','{}');
   EXECUTE 'RESET ROLE';FOR doc_kind IN SELECT jsonb_array_elements_text(r->'requiredKinds') LOOP
    INSERT INTO public.municipal_service_pdfs(id,request_id,municipality_id,author_id,filename,object_key,sha256,size_bytes,document_kind) VALUES(gen_random_uuid(),service_id,tm,prot_pid,'qa-ficticio.pdf','municipalities/'||tm||'/service-pdfs/'||service_id||'/'||gen_random_uuid()||'.pdf',repeat('a',64),128,doc_kind);
   END LOOP;EXECUTE 'SET LOCAL ROLE authenticated';
   step:='predial_submit';r:=public.municipal_service_v1(tm,'submit',jsonb_build_object('id',service_id));protocol:=r#>>'{request,protocol_number}';IF r#>>'{request,status}'<>'triagem' OR protocol IS NULL THEN RAISE EXCEPTION 'Protocol not confirmed';END IF;flow_checks:=flow_checks+1;
   step:='predial_fiscal';r:=public.municipal_service_v1(tm,'fiscal',jsonb_build_object('id',service_id,'note','Encaminhamento fictício QA'));IF r#>>'{request,status}'<>'fiscalizacao' THEN RAISE EXCEPTION 'Fiscal route failed';END IF;flow_checks:=flow_checks+1;
   step:='predial_wrong_role_denied';denied:=false;BEGIN PERFORM public.municipal_service_v1(tm,'report',jsonb_build_object('id',service_id,'note','Parecer fictício QA'));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Protocol acted as fiscal';END IF;flow_checks:=flow_checks+1;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||fisc_pid::text,'role','authenticated')::text,true);
   step:='predial_fiscal_report';r:=public.municipal_service_v1(tm,'report',jsonb_build_object('id',service_id,'note','Parecer fictício QA'));IF r#>>'{request,status}'<>'cadastro' THEN RAISE EXCEPTION 'Fiscal report failed';END IF;flow_checks:=flow_checks+1;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||iptu_pid::text,'role','authenticated')::text,true);
   step:='predial_registry_verify';r:=public.municipal_service_v1(tm,'verify',jsonb_build_object('id',service_id,'propertyId',property_id,'number','123','note','Conferência fictícia QA'));IF r#>>'{request,status}'<>'retorno' THEN RAISE EXCEPTION 'Registry verify failed';END IF;flow_checks:=flow_checks+1;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||prot_pid::text,'role','authenticated')::text,true);
   step:='predial_complete';r:=public.municipal_service_v1(tm,'complete',jsonb_build_object('id',service_id,'note','Conclusão fictícia QA'));IF r#>>'{request,status}'<>'concluido' OR r#>>'{request,protocol_number}' IS DISTINCT FROM protocol THEN RAISE EXCEPTION 'Completion or protocol changed';END IF;flow_checks:=flow_checks+1;
   EXECUTE 'RESET ROLE';
   step:='predial_history';IF (SELECT count(*) FROM public.municipal_service_events WHERE municipality_id=tm AND request_id=service_id)<6 THEN RAISE EXCEPTION 'Incomplete history';END IF;flow_checks:=flow_checks+1;
   outcomes:=(SELECT jsonb_agg(CASE WHEN e->>'code'='PROT' THEN e||jsonb_build_object('checks',(e->>'checks')::int+flow_checks) ELSE e END) FROM jsonb_array_elements(outcomes) e);
  EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;EXECUTE 'RESET ROLE';outcomes:=(SELECT jsonb_agg(CASE WHEN e->>'code'='PROT' THEN e||jsonb_build_object('checks',(e->>'checks')::int+flow_checks,'failed_step',step,'error',msg) ELSE e END) FROM jsonb_array_elements(outcomes) e);END;
  RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='rollback fixture';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;outcomes:=outcomes||jsonb_build_array(jsonb_build_object('code','SETUP','checks',0,'failed_step',step,'error',msg));END;
 INSERT INTO qa_department_results SELECT * FROM jsonb_to_recordset(outcomes) AS q(code text,checks int,failed_step text,error text);
END $qa$;
SELECT * FROM qa_department_results ORDER BY code;
DO $check$ BEGIN
 IF (SELECT count(*) FROM qa_department_results)<>48 OR EXISTS(SELECT 1 FROM qa_department_results WHERE error IS NOT NULL) THEN RAISE EXCEPTION 'Department QA failed'; END IF;
END $check$;
ROLLBACK;
