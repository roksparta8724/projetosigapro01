-- Isolated QA only. All synthetic tenants, profiles, requests and attachment metadata are rolled back.
BEGIN;
CREATE TEMP TABLE qa_workflow_results(passed boolean,checks int,step text,detail text) ON COMMIT DROP;
DO $qa$
DECLARE t uuid:=gen_random_uuid(); dep uuid:=gen_random_uuid(); protd uuid:=gen_random_uuid(); adm uuid:=gen_random_uuid(); prot uuid:=gen_random_uuid(); rev uuid:=gen_random_uuid(); ext uuid:=gen_random_uuid(); ext2 uuid:=gen_random_uuid(); ids uuid[]; role_names text[]; dep_ids uuid[]; i int; r jsonb; req uuid; mk uuid; doc uuid; step text:='setup'; msg text; passed boolean:=false; checks int:=0; denied boolean; payload jsonb; category record; choice text;
BEGIN
 BEGIN
  INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(t,'QA V116 MUNICIPIO TEMPORARIO','qa-v116-'||left(t::text,8),'active');
  INSERT INTO public.client_plan_assignments(id,municipality_id,plan_id,contract_status,starts_at,billing_cycle) VALUES(gen_random_uuid()::text,t,'plan-premium','ativo',current_date-1,'mensal');
  INSERT INTO public.departments(id,municipality_id,name,code,is_active) VALUES(protd,t,'Protocolo QA','PROT',true),(dep,t,'Análise QA','ANU',true);
  ids:=ARRAY[adm,prot,rev,ext,ext2];role_names:=ARRAY['prefeitura_admin','setor_intersetorial','analista','profissional_externo','profissional_externo'];dep_ids:=ARRAY[NULL::uuid,protd,dep,NULL::uuid,NULL::uuid];
  FOR i IN 1..5 LOOP
   -- Conventional synthetic checksum-valid examples, isolated and never persisted.
   INSERT INTO public.profiles(id,municipality_id,department_id,role,tipo,full_name,account_status,cpf_cnpj) VALUES(ids[i],t,dep_ids[i],role_names[i],CASE WHEN i<4 THEN 'interno' ELSE 'externo' END,'QA sintético '||i,'active',CASE i WHEN 4 THEN '12345678909' WHEN 5 THEN '11144477735' ELSE NULL END);
   INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(ids[i],'neon','qa-fixture-'||ids[i]::text);
   INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT t,ids[i],rr.id,true FROM public.roles rr WHERE rr.code::text=role_names[i];
  END LOOP;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||adm::text,'role','authenticated')::text,true);EXECUTE 'SET LOCAL ROLE authenticated';
  step:='default';r:=public.municipal_license_v97(t,'context','{}');IF r->>'workflow'<>'regulated' THEN RAISE EXCEPTION 'Default mismatch';END IF;checks:=checks+1;
  step:='activate_simple';r:=public.municipal_license_v97(t,'workflow_save',jsonb_build_object('workflow','simplified','reviewDepartmentId',dep,'authorityId',adm));IF r->>'ok'<>'true' THEN RAISE EXCEPTION 'Workflow not saved';END IF;checks:=checks+1;
  step:='catalog';r:=public.municipal_license_v97(t,'context','{}');IF jsonb_array_length(r->'catalog')<>22 OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'catalog') x WHERE x->>'active'<>'true') THEN RAISE EXCEPTION 'Catalog not available';END IF;checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||ext::text,'role','authenticated')::text,true);
  step:='catalog_after_lotation_loss';EXECUTE 'RESET ROLE';UPDATE public.departments SET is_active=false WHERE id=dep;EXECUTE 'SET LOCAL ROLE authenticated';
  r:=public.municipal_license_v97(t,'context','{}');IF r->>'workflowReady'<>'false' OR EXISTS(SELECT 1 FROM jsonb_array_elements(r->'catalog') x WHERE x->>'active'<>'false') THEN RAISE EXCEPTION 'Unavailable service advertised';END IF;checks:=checks+1;
  denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'create',jsonb_build_object('kind','evento','clientKey',gen_random_uuid()));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%precisa de revisão%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Creation without responsible unit allowed';END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';UPDATE public.departments SET is_active=true WHERE id=dep;EXECUTE 'SET LOCAL ROLE authenticated';
  step:='unauthorized_mode';denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'workflow_save',jsonb_build_object('workflow','regulated'));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'External configuration allowed';END IF;checks:=checks+1;
  -- Every modality must accept a draft without a per-modality rule.
  step:='all_catalog_creates';
  FOR category IN SELECT * FROM jsonb_array_elements((public.municipal_license_v97(t,'context','{}'))->'catalog') AS q(value) LOOP
   payload:=jsonb_build_object('kind',category.value->>'id','clientKey',gen_random_uuid(),'applicant','Pessoa fictícia QA','title','Pedido fictício QA','address','Local fictício QA','activity','Teste de expediente simplificado','startDate',(current_date+10)::text,'endDate',(current_date+11)::text);
   r:=public.municipal_license_v97(t,'create',payload);IF r#>>'{request,options_v99,workflow}'<>'simplified' THEN RAISE EXCEPTION 'Snapshot missing';END IF;checks:=checks+1;
   IF category.value->>'id'='evento' THEN req:=(r#>>'{request,id}')::uuid;
    r:=public.municipal_license_v97(t,'create',payload);IF r#>>'{request,id}'<>req::text THEN RAISE EXCEPTION 'Duplicate';END IF;checks:=checks+1;
   END IF;
  END LOOP;
  IF req IS NULL THEN RAISE EXCEPTION 'Event fixture missing';END IF;
  step:='missing_id';denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'submit',jsonb_build_object('id',req));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%Checklist documental incompleto%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Missing identification allowed';END IF;checks:=checks+1;
  step:='authorize_identification';PERFORM public.municipal_license_v97(t,'authorize_upload',jsonb_build_object('id',req,'documentKind','identificacao','filename','qa.pdf','sizeBytes',128));checks:=checks+1;
  -- Synthetic metadata only, no physical upload. No signing or issuing a real license.
  EXECUTE 'RESET ROLE';doc:=gen_random_uuid();INSERT INTO public.municipal_license_pdfs_v97(id,request_id,municipality_id,author_id,document_kind,filename,object_key,sha256,size_bytes) VALUES(doc,req,t,ext,'identificacao','qa.pdf','municipalities/'||t||'/service-pdfs/'||req||'/'||doc||'.pdf',repeat('a',64),128);EXECUTE 'SET LOCAL ROLE authenticated';
  step:='technical_multiple_authorization';
  PERFORM public.municipal_license_v97(t,'authorize_upload',jsonb_build_object('id',req,'documentKind','art_estrutural','filename','estrutura.pdf','sizeBytes',128));
  PERFORM public.municipal_license_v97(t,'authorize_upload',jsonb_build_object('id',req,'documentKind','art_eletrica','filename','instalacao.pdf','sizeBytes',128));
  PERFORM public.municipal_license_v97(t,'authorize_upload',jsonb_build_object('id',req,'documentKind','projeto_estrutural','filename','prancha.pdf','sizeBytes',128));checks:=checks+3;
  EXECUTE 'RESET ROLE';
  -- Only synthetic attachment metadata, never a purported physical PDF or official ART.
  FOR i IN 1..4 LOOP
   doc:=gen_random_uuid();
   INSERT INTO public.municipal_license_pdfs_v97(id,request_id,municipality_id,author_id,document_kind,filename,object_key,sha256,size_bytes)
   VALUES(doc,req,t,ext,CASE i WHEN 1 THEN 'art_estrutural' WHEN 2 THEN 'art_eletrica' ELSE 'projeto_estrutural' END,CASE WHEN i>2 THEN 'prancha.pdf' ELSE 'responsabilidade.pdf' END,'municipalities/'||t||'/service-pdfs/'||req||'/'||doc||'.pdf',lpad(i::text,64,'c'),128);
  END LOOP;
  EXECUTE 'SET LOCAL ROLE authenticated';
  r:=public.municipal_license_v97(t,'detail',jsonb_build_object('id',req));
  IF (SELECT count(*) FROM jsonb_array_elements(r->'attachments') x WHERE x->>'document_kind'='projeto_estrutural')<>2 OR (SELECT count(*) FROM jsonb_array_elements(r->'attachments') x WHERE x->>'document_kind' IN('art_estrutural','art_eletrica'))<>2 THEN RAISE EXCEPTION 'Distinct technical files were lost';END IF;checks:=checks+1;
  step:='submit';r:=public.municipal_license_v97(t,'submit',jsonb_build_object('id',req));IF r#>>'{request,status}'<>'triagem' OR r#>>'{request,protocol_number}' IS NULL THEN RAISE EXCEPTION 'Submit mismatch';END IF;checks:=checks+1;
  step:='message';mk:=gen_random_uuid();PERFORM public.municipal_license_v97(t,'message',jsonb_build_object('id',req,'note','Manifestação fictícia de teste','messageKey',mk));PERFORM public.municipal_license_v97(t,'message',jsonb_build_object('id',req,'note','Manifestação fictícia de teste','messageKey',mk));r:=public.municipal_license_v97(t,'detail',jsonb_build_object('id',req));IF (SELECT count(*) FROM jsonb_array_elements(r->'events') x WHERE x->>'action'='message')<>1 THEN RAISE EXCEPTION 'Message duplication';END IF;checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||ext2::text,'role','authenticated')::text,true);
  step:='isolation';denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'detail',jsonb_build_object('id',req));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Other applicant allowed';END IF;checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||prot::text,'role','authenticated')::text,true);
  step:='pending_requires_reason';denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'pending',jsonb_build_object('id',req,'note','','requestedKinds',jsonb_build_array('art_rrt')));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%justificativa%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Pending without reason allowed';END IF;checks:=checks+1;
  step:='pending';r:=public.municipal_license_v97(t,'pending',jsonb_build_object('id',req,'note','Solicitamos ART/RRT para o teste','requestedKinds',jsonb_build_array('art_rrt')));IF r#>>'{request,status}'<>'pendencia' OR NOT (r#>'{request,required_kinds}' ? 'art_rrt') THEN RAISE EXCEPTION 'Requirement missing';END IF;checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||adm::text,'role','authenticated')::text,true);
  step:='switch_model';PERFORM public.municipal_license_v97(t,'workflow_save',jsonb_build_object('workflow','regulated'));checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||ext::text,'role','authenticated')::text,true);
  step:='resubmit_missing_art';denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'submit',jsonb_build_object('id',req));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%Checklist documental incompleto%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Missing ART allowed';END IF;checks:=checks+1;
  step:='authorize_art';PERFORM public.municipal_license_v97(t,'authorize_upload',jsonb_build_object('id',req,'documentKind','art_rrt','filename','qa-art.pdf','sizeBytes',128));checks:=checks+1;
  EXECUTE 'RESET ROLE';doc:=gen_random_uuid();INSERT INTO public.municipal_license_pdfs_v97(id,request_id,municipality_id,author_id,document_kind,filename,object_key,sha256,size_bytes) VALUES(doc,req,t,ext,'art_rrt','qa-art.pdf','municipalities/'||t||'/service-pdfs/'||req||'/'||doc||'.pdf',repeat('b',64),128);EXECUTE 'SET LOCAL ROLE authenticated';
  step:='resubmit_after_switch';r:=public.municipal_license_v97(t,'submit',jsonb_build_object('id',req));IF r#>>'{request,status}'<>'triagem' THEN RAISE EXCEPTION 'Existing request blocked by model switch';END IF;checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||prot::text,'role','authenticated')::text,true);
  step:='forward';r:=public.municipal_license_v97(t,'forward',jsonb_build_object('id',req,'note','Encaminhamento QA','reviewDepartmentId',dep,'authorityId',adm));IF r#>>'{request,status}'<>'fiscalizacao' THEN RAISE EXCEPTION 'Forward mismatch';END IF;checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||rev::text,'role','authenticated')::text,true);
  step:='inactive_reviewer_denied';EXECUTE 'RESET ROLE';UPDATE public.departments SET is_active=false WHERE id=dep;EXECUTE 'SET LOCAL ROLE authenticated';
  denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'report',jsonb_build_object('id',req,'note','Parecer de teste','legalBasis','Norma fictícia','feeChoice','not_applicable'));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Inactive unit allowed to decide';END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';UPDATE public.departments SET is_active=true WHERE id=dep;EXECUTE 'SET LOCAL ROLE authenticated';
  step:='report_requires_note';denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'report',jsonb_build_object('id',req,'note','','legalBasis','Norma fictícia','feeChoice','not_applicable'));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%parecer técnico%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Blank report allowed';END IF;checks:=checks+1;
  step:='report_requires_basis';denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'report',jsonb_build_object('id',req,'note','Parecer fictício QA'));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%base legal%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Missing basis allowed';END IF;checks:=checks+1;
  step:='report';r:=public.municipal_license_v97(t,'report',jsonb_build_object('id',req,'note','Parecer fictício QA','legalBasis','NORMA FICTÍCIA EXCLUSIVA DE TESTE','feeChoice','not_applicable'));IF r#>>'{request,status}'<>'retorno' THEN RAISE EXCEPTION 'Report mismatch';END IF;checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||adm::text,'role','authenticated')::text,true);
  step:='approve';r:=public.municipal_license_v97(t,'approve',jsonb_build_object('id',req,'note','Decisão fictícia de teste sem validade'));IF r#>>'{request,status}'<>'deferido' THEN RAISE EXCEPTION 'Approval mismatch';END IF;checks:=checks+1;
  step:='unsigned_issue_denied';denied:=false;BEGIN PERFORM public.municipal_license_v97(t,'issue',jsonb_build_object('id',req,'note','Teste de bloqueio de publicação'));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Unsigned issue allowed';END IF;checks:=checks+1;
  passed:=true;step:='complete';RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='rollback fixture';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL;WHEN OTHERS THEN GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;END;
 INSERT INTO qa_workflow_results VALUES(passed,checks,step,msg);
END $qa$;
SELECT * FROM qa_workflow_results;
DO $check$ BEGIN IF EXISTS(SELECT 1 FROM qa_workflow_results WHERE NOT passed) THEN RAISE EXCEPTION 'Dual workflow QA failed';END IF;END $check$;
ROLLBACK;
