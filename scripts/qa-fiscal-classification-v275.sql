-- Isolated rehearsal only. Synthetic tenant and all business changes rolled back.
BEGIN;
CREATE TEMP TABLE qa_fiscal_v275_result(passed boolean,checks integer,step text,detail text) ON COMMIT DROP;
DO $qa$
DECLARE source_m uuid; tm uuid:=gen_random_uuid(); dep uuid:=gen_random_uuid(); other_dep uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); citizen uuid:=gen_random_uuid();
 ids uuid[]; departments uuid[]; roles text[]; i int; rid uuid; other_rid uuid; legacy_rid uuid; request_key uuid:=gen_random_uuid(); request_payload jsonb; result jsonb; denied boolean;
 step text:='setup';checks int:=0;passed boolean:=false;failure text;
BEGIN
 IF current_setting('sigapro.qa_fixture_allowed',true) IS DISTINCT FROM 'yes' THEN RAISE EXCEPTION 'Explicit QA fixture authorization required';END IF;
 SELECT municipality_id INTO source_m FROM private.citizen_fiscal_cases_v46 LIMIT 1;
 BEGIN
  INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(tm,'QA Fiscal V275 temporário','qa-v275-'||left(tm::text,8),'active');
  INSERT INTO public.client_plan_assignments(municipality_id,plan_id,contract_status,starts_at,ends_at,billing_cycle)
  SELECT tm,plan_id,contract_status,starts_at,ends_at,billing_cycle FROM public.client_plan_assignments WHERE municipality_id=source_m ORDER BY created_at DESC LIMIT 1;
  INSERT INTO public.departments(id,municipality_id,name,code,is_active) VALUES(dep,tm,'Fiscalização QA','FISC',true),(other_dep,tm,'Protocolo QA','PROT',true);
  ids:=ARRAY[a,b,outsider,citizen];departments:=ARRAY[dep,dep,other_dep,NULL::uuid];roles:=ARRAY['fiscal','fiscal','setor_intersetorial','profissional_externo'];
  FOR i IN 1..4 LOOP
   INSERT INTO public.profiles(id,municipality_id,department_id,role,tipo,full_name,account_status,cpf_cnpj)
   VALUES(ids[i],tm,departments[i],roles[i],CASE WHEN i=4 THEN 'externo' ELSE 'interno' END,'QA sintético fiscal '||i,'active',CASE WHEN i=4 THEN '12345678909' ELSE NULL END);
   INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(ids[i],'neon','qa-fixture-'||ids[i]::text);
   INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT tm,ids[i],r.id,true FROM public.roles r WHERE r.code::text=roles[i];
   IF i<4 THEN INSERT INTO public.municipal_staff_assignments(municipality_id,profile_id,department_id,role_code,is_active) VALUES(tm,ids[i],departments[i],roles[i],true) ON CONFLICT(municipality_id,profile_id,department_id) DO NOTHING;END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||citizen::text,'role','authenticated')::text,true);EXECUTE 'SET LOCAL ROLE authenticated';
  step:='invalid classification';request_payload:=jsonb_build_object('requestKey',request_key,'subject','QA ocorrência de som','address','Rua fictícia QA','body','Manifestação fictícia sobre ruídos.','natureCode','denuncia','categoryCode','ruido','occurrencePeriod','Sábado à noite');
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'create',request_payload||'{"categoryCode":"inexistente"}');EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%Escolha um tipo e um assunto%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Unknown category accepted';END IF;checks:=checks+1;
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'create',request_payload-'categoryCode');EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%Escolha um tipo e um assunto%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Partial classification accepted';END IF;checks:=checks+1;
  step:='valid and idempotent';result:=public.citizen_fiscal_channel_v46(tm,'create',request_payload);rid:=(result->>'id')::uuid;
  result:=public.citizen_fiscal_channel_v46(tm,'create',request_payload);IF result->>'id'<>rid::text THEN RAISE EXCEPTION 'Duplicate request';END IF;checks:=checks+1;
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'create',request_payload||'{"categoryCode":"esgoto"}');EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%já foi registrada com outros dados%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Retry changed original';END IF;checks:=checks+1;
  result:=public.citizen_fiscal_channel_v46(tm,'create',jsonb_build_object('requestKey',gen_random_uuid(),'subject','QA ocorrência de efluentes','address','Rua fictícia QA','body','Outro relato fictício para triagem.','natureCode','reclamacao','categoryCode','esgoto'));other_rid:=(result->>'id')::uuid;
  result:=public.citizen_fiscal_channel_v46(tm,'create',jsonb_build_object('requestKey',gen_random_uuid(),'subject','QA ocorrência antiga','address','Rua fictícia QA','body','Relato de portal antigo compatível.'));legacy_rid:=(result->>'id')::uuid;
  step:='citizen filters';result:=public.citizen_fiscal_channel_v46(tm,'list','{"natureFilter":"denuncia","categoryFilter":"ruido"}');IF jsonb_array_length(result->'rows')<>1 OR result#>>'{rows,0,id}'<>rid::text OR result#>>'{rows,0,nature_code}'<>'denuncia' THEN RAISE EXCEPTION 'Citizen filters wrong';END IF;
  result:=public.citizen_fiscal_channel_v46(tm,'summary','{"categoryFilter":"esgoto"}');IF result->>'total'<>'1' THEN RAISE EXCEPTION 'Category count wrong';END IF;
  result:=public.citizen_fiscal_channel_v46(tm,'list','{"categoryFilter":"sem_classificacao"}');IF jsonb_array_length(result->'rows')<>1 OR result#>>'{rows,0,id}'<>legacy_rid::text THEN RAISE EXCEPTION 'Legacy classified without review';END IF;checks:=checks+1;
  step:='citizen cannot reclassify';denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'classification_set',jsonb_build_object('id',rid,'natureCode','vistoria','categoryCode','comercio','reason','QA reason'));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Citizen reclassified';END IF;checks:=checks+1;
  step:='other unit cannot reclassify';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||outsider::text,'role','authenticated')::text,true);
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'classification_set',jsonb_build_object('id',rid,'natureCode','vistoria','categoryCode','comercio','reason','QA reason'));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Other unit reclassified';END IF;checks:=checks+1;
  step:='fiscal reclassification';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||a::text,'role','authenticated')::text,true);
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'classification_set',jsonb_build_object('id',rid,'natureCode','vistoria','categoryCode','comercio','reason','x'));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%justificativa%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Missing reason accepted';END IF;checks:=checks+1;
  result:=public.citizen_fiscal_channel_v46(tm,'classification_set',jsonb_build_object('id',rid,'natureCode','vistoria','categoryCode','comercio','reason','Ajuste de classificação QA'));IF result->>'ok'<>'true' OR result->>'category_code'<>'comercio' THEN RAISE EXCEPTION 'Reclassification unconfirmed';END IF;
  PERFORM public.citizen_fiscal_channel_v46(tm,'classification_set',jsonb_build_object('id',rid,'natureCode','vistoria','categoryCode','comercio','reason','Repetição idempotente QA'));
  result:=public.citizen_fiscal_channel_v46(tm,'detail',jsonb_build_object('id',rid));
  IF result#>>'{case,nature_code}'<>'vistoria' OR result#>>'{case,category_code}'<>'comercio' OR result#>>'{case,reported_nature_code}'<>'denuncia' OR result#>>'{case,reported_category_code}'<>'ruido' OR result#>>'{case,occurrence_period}'<>'Sábado à noite' OR result#>>'{case,status}'<>'recebida' OR jsonb_array_length(result->'classificationHistory')<>1 THEN RAISE EXCEPTION 'Original, status or audit changed';END IF;checks:=checks+1;
  step:='second officer filters';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||b::text,'role','authenticated')::text,true);
  result:=public.citizen_fiscal_channel_v46(tm,'list','{"categoryFilter":"comercio","natureFilter":"vistoria"}');IF jsonb_array_length(result->'rows')<>1 OR result#>>'{rows,0,id}'<>rid::text THEN RAISE EXCEPTION 'New classification not visible';END IF;
  result:=public.citizen_fiscal_channel_v46(tm,'summary','{"categoryFilter":"ruido"}');IF result->>'total'<>'0' THEN RAISE EXCEPTION 'Old category count stale';END IF;checks:=checks+1;
  step:='citizen privacy and original receipt';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||citizen::text,'role','authenticated')::text,true);
  result:=public.citizen_fiscal_channel_v46(tm,'detail',jsonb_build_object('id',rid));IF jsonb_array_length(result->'classificationHistory')<>0 OR result#>>'{case,category_code}'<>'comercio' THEN RAISE EXCEPTION 'Private audit exposed or classification hidden';END IF;
  result:=public.citizen_fiscal_channel_v46(tm,'receipt',jsonb_build_object('id',rid));IF result#>>'{case,nature_code}'<>'denuncia' OR result#>>'{case,category_code}'<>'ruido' OR result#>>'{case,occurrence_period}'<>'Sábado à noite' THEN RAISE EXCEPTION 'Receipt does not retain original';END IF;checks:=checks+1;
  step:='closed immutable';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||a::text,'role','authenticated')::text,true);
  PERFORM public.citizen_fiscal_channel_v46(tm,'start',jsonb_build_object('id',rid));PERFORM public.citizen_fiscal_channel_v46(tm,'respond',jsonb_build_object('id',rid,'body','Resposta sintética.'));PERFORM public.citizen_fiscal_channel_v46(tm,'close',jsonb_build_object('id',rid));
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'classification_set',jsonb_build_object('id',rid,'natureCode','denuncia','categoryCode','ruido','reason','QA ajuste'));EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%classificação encerrada%' THEN denied:=true;ELSE RAISE;END IF;END;IF NOT denied THEN RAISE EXCEPTION 'Closed case reclassified';END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';step:='audit';IF (SELECT count(*) FROM private.fiscal_classification_audit_v275 WHERE case_id=rid AND municipality_id=tm)<>1 THEN RAISE EXCEPTION 'Duplicate audit';END IF;checks:=checks+1;
  passed:=true;step:='approved';RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='qa rollback';
 EXCEPTION WHEN OTHERS THEN
  EXECUTE 'RESET ROLE';IF NOT(passed AND SQLSTATE='P0002' AND SQLERRM='qa rollback') THEN passed:=false;failure:=SQLERRM;END IF;
 END;
 INSERT INTO qa_fiscal_v275_result VALUES(passed,checks,step,failure);
END $qa$;
SELECT * FROM qa_fiscal_v275_result;
COMMIT;
