-- Isolated rehearsal only. Synthetic tenant and all business changes rolled back.
BEGIN;
CREATE TEMP TABLE qa_fiscal_v274_result(passed boolean,checks integer,step text,detail text) ON COMMIT DROP;
DO $qa$
DECLARE source_m uuid; tm uuid:=gen_random_uuid(); dep uuid:=gen_random_uuid(); other_dep uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); citizen uuid:=gen_random_uuid();
 ids uuid[]; departments uuid[]; roles text[]; i int; rid uuid; other_rid uuid; result jsonb; denied boolean;
 step text:='setup';checks int:=0;passed boolean:=false;failure text;
BEGIN
 IF current_setting('sigapro.qa_fixture_allowed',true) IS DISTINCT FROM 'yes' THEN RAISE EXCEPTION 'Explicit QA fixture authorization required';END IF;
 SELECT municipality_id INTO source_m FROM private.citizen_fiscal_cases_v46 LIMIT 1;
 BEGIN
  INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(tm,'QA Fiscal V274 temporário','qa-v274-'||left(tm::text,8),'active');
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
  step:='create';result:=public.citizen_fiscal_channel_v46(tm,'create',jsonb_build_object('requestKey',gen_random_uuid(),'subject','QA manifestação','address','Rua fictícia QA','body','Manifestação fictícia para testar arquivo.'));rid:=(result->>'id')::uuid;
  result:=public.citizen_fiscal_channel_v46(tm,'create',jsonb_build_object('requestKey',gen_random_uuid(),'subject','QA segunda manifestação','address','Rua fictícia QA','body','Segunda manifestação fictícia pendente.'));other_rid:=(result->>'id')::uuid;
  IF rid IS NULL OR other_rid IS NULL THEN RAISE EXCEPTION 'No protocol created';END IF;checks:=checks+1;
  step:='external hidden controls';result:=public.citizen_fiscal_channel_v46(tm,'detail',jsonb_build_object('id',rid));IF result#>'{case,workspace}' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'External unit controls exposed';END IF;checks:=checks+1;
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'workspace_follow_set',jsonb_build_object('id',rid,'stopped',true));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'External archive accepted';END IF;checks:=checks+1;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||a::text,'role','authenticated')::text,true);
  step:='active blocked';result:=public.citizen_fiscal_channel_v46(tm,'detail',jsonb_build_object('id',rid));IF result#>>'{case,workspace,canManage}'<>'true' OR result#>>'{case,workspace,canStop}'<>'false' THEN RAISE EXCEPTION 'Workspace control mismatch';END IF;
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'workspace_follow_set',jsonb_build_object('id',rid,'stopped',true));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Unresolved case archived';END IF;checks:=checks+1;
  step:='markers';PERFORM public.citizen_fiscal_channel_v46(tm,'marker_set',jsonb_build_object('id',rid,'slot',0,'label','Oficial QA','color','blue','icon','flag'));PERFORM public.citizen_fiscal_channel_v46(tm,'marker_set',jsonb_build_object('id',rid,'slot',1,'label','Pessoal QA','color','green','icon','tag'));checks:=checks+1;
  step:='respond and close';PERFORM public.citizen_fiscal_channel_v46(tm,'start',jsonb_build_object('id',rid));PERFORM public.citizen_fiscal_channel_v46(tm,'respond',jsonb_build_object('id',rid,'body','Resposta sintética.'));PERFORM public.citizen_fiscal_channel_v46(tm,'close',jsonb_build_object('id',rid));
  result:=public.citizen_fiscal_channel_v46(tm,'detail',jsonb_build_object('id',rid));IF result#>>'{case,status}'<>'concluida' OR result#>>'{case,workspace,canStop}'<>'true' THEN RAISE EXCEPTION 'Completed case not eligible';END IF;checks:=checks+1;
  step:='archive';result:=public.citizen_fiscal_channel_v46(tm,'workspace_follow_set',jsonb_build_object('id',rid,'stopped',true));IF result#>>'{workspace,unitArchived}'<>'true' THEN RAISE EXCEPTION 'Archive not confirmed';END IF;
  PERFORM public.citizen_fiscal_channel_v46(tm,'workspace_follow_set',jsonb_build_object('id',rid,'stopped',true));checks:=checks+1;
  step:='other officer sees unit archive';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||b::text,'role','authenticated')::text,true);
  result:=public.citizen_fiscal_channel_v46(tm,'list','{"unitArchived":true}');IF jsonb_array_length(result->'rows')<>1 OR result#>>'{rows,0,id}'<>rid::text OR jsonb_array_length(result#>'{rows,0,fiscal_markers}')<>1 THEN RAISE EXCEPTION 'Unit archive or private marker isolation';END IF;
  result:=public.citizen_fiscal_channel_v46(tm,'list','{"unitArchived":false}');IF jsonb_array_length(result->'rows')<>1 OR result#>>'{rows,0,id}'<>other_rid::text THEN RAISE EXCEPTION 'Active queue wrong';END IF;
  result:=public.citizen_fiscal_channel_v46(tm,'summary','{"unitArchived":true}');IF result->>'total'<>'1' OR result->>'concluida'<>'1' THEN RAISE EXCEPTION 'Archive count mismatch';END IF;checks:=checks+1;
  step:='other unit denied';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||outsider::text,'role','authenticated')::text,true);
  denied:=false;BEGIN PERFORM public.citizen_fiscal_channel_v46(tm,'workspace_follow_set',jsonb_build_object('id',rid,'stopped',false));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;IF NOT denied THEN RAISE EXCEPTION 'Other unit restored case';END IF;checks:=checks+1;
  step:='citizen unaffected';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||citizen::text,'role','authenticated')::text,true);
  result:=public.citizen_fiscal_channel_v46(tm,'list','{}');IF jsonb_array_length(result->'rows')<>2 THEN RAISE EXCEPTION 'Archive hid citizen record';END IF;
  result:=public.citizen_fiscal_channel_v46(tm,'detail',jsonb_build_object('id',rid));IF result#>>'{case,status}'<>'concluida' OR jsonb_array_length(result->'events')<>4 THEN RAISE EXCEPTION 'Archive changed status/history';END IF;checks:=checks+1;
  step:='restore';PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||b::text,'role','authenticated')::text,true);
  result:=public.citizen_fiscal_channel_v46(tm,'workspace_follow_set',jsonb_build_object('id',rid,'stopped',false));IF result#>>'{workspace,unitArchived}'<>'false' THEN RAISE EXCEPTION 'Restore failed';END IF;
  result:=public.citizen_fiscal_channel_v46(tm,'list','{"unitArchived":false}');IF jsonb_array_length(result->'rows')<>2 THEN RAISE EXCEPTION 'Restored record missing';END IF;checks:=checks+1;
  step:='personal archive remains distinct';PERFORM public.citizen_fiscal_channel_v46(tm,'archive_set',jsonb_build_object('id',rid,'archived',true));
  result:=public.citizen_fiscal_channel_v46(tm,'list','{"archived":true,"unitArchived":false}');IF jsonb_array_length(result->'rows')<>1 THEN RAISE EXCEPTION 'Personal archive lost';END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||a::text,'role','authenticated')::text,true);
  result:=public.citizen_fiscal_channel_v46(tm,'list','{"unitArchived":false}');IF jsonb_array_length(result->'rows')<>2 THEN RAISE EXCEPTION 'Personal archive affected colleague';END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';step:='audit';IF (SELECT count(*) FROM private.case_unit_follow_audit_v217 WHERE entity_kind='citizen' AND entity_id=rid AND municipality_id=tm)<>2 THEN RAISE EXCEPTION 'Archive audit invalid';END IF;checks:=checks+1;
  passed:=true;step:='approved';RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='qa rollback';
 EXCEPTION WHEN OTHERS THEN
  EXECUTE 'RESET ROLE';IF NOT(passed AND SQLSTATE='P0002' AND SQLERRM='qa rollback') THEN passed:=false;failure:=SQLERRM;END IF;
 END;
 INSERT INTO qa_fiscal_v274_result VALUES(passed,checks,step,failure);
END $qa$;
SELECT * FROM qa_fiscal_v274_result;
COMMIT;
