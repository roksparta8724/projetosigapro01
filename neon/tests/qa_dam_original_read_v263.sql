-- Isolated QA ONLY: synthetic tenants, accounts and guide in a rolled-back
-- subtransaction. No actual payment, bank calls or PDF object is created.
DO $qa$
DECLARE t uuid:=gen_random_uuid(); t2 uuid:=gen_random_uuid(); own uuid:=gen_random_uuid(); same_tenant uuid:=gen_random_uuid(); foreign_tenant uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); k text; ref text; x uuid; m uuid; result jsonb; i int;
BEGIN
 BEGIN
  INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(t,'QA V263 Município A','qa-v263-a-'||left(t::text,8),'active'),(t2,'QA V263 Município B','qa-v263-b-'||left(t2::text,8),'active');
  INSERT INTO public.client_plan_assignments(id,municipality_id,plan_id,contract_status,starts_at,billing_cycle) VALUES(gen_random_uuid()::text,t,'plan-premium','ativo',current_date-1,'mensal'),(gen_random_uuid()::text,t2,'plan-premium','ativo',current_date-1,'mensal');
  FOR i IN 1..3 LOOP
   x:=(ARRAY[own,same_tenant,foreign_tenant])[i]; m:=CASE WHEN i=3 THEN t2 ELSE t END;
   INSERT INTO public.profiles(id,municipality_id,role,tipo,full_name,account_status,cpf_cnpj) VALUES(x,m,'profissional_externo','externo','QA V263 sintético '||i,'active',(ARRAY['12345678909','11144477735','52998224725'])[i]);
   INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(x,'neon','qa-fixture-'||x::text);
   INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT m,x,r.id,true FROM public.roles r WHERE r.code::text='profissional_externo';
  END LOOP;
  INSERT INTO public.processes(id,tenant_id,municipality_id,protocol_number,title,process_type,created_by_profile_id,officialized_at) VALUES(p,t,t,'PRE-QA-V263-'||left(p::text,8),'QA sintético V263','Projeto',own,NULL);
  k:='municipalities/'||t||'/processes/'||p||'/dam-originals/'||g||'/'||repeat('a',64)||'.pdf';
  ref:='DAM-QA-V263-'||left(g::text,8);
  INSERT INTO public.payment_guides(id,tenant_id,municipality_id,process_id,guide_number,amount,status,paid,guide_kind,due_date,original_pdf_key,original_pdf_sha256) VALUES(g,t,t,p,ref,4,'pendente',false,'protocolo',current_date+2,k,repeat('a',64));
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||own::text,'role','authenticated')::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF public.get_payment_guide_original_v1(t,ref)->>'id' IS DISTINCT FROM g::text THEN RAISE EXCEPTION 'Fixture owner cannot read canonical guide'; END IF;
  IF public.authorize_payment_guide_original_read_v1(g,t,p,k) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Owner denied'; END IF;
  IF public.authorize_payment_guide_original_read_v1(g,t,p,replace(k,repeat('a',64),repeat('b',64))) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Wrong SHA accepted'; END IF;
  IF public.authorize_payment_guide_original_read_v1(g,t2,p,k) IS DISTINCT FROM false OR public.authorize_payment_guide_original_read_v1(g,t,gen_random_uuid(),k) IS DISTINCT FROM false OR public.authorize_payment_guide_original_read_v1(gen_random_uuid(),t,p,k) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Foreign identifiers accepted'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||same_tenant::text,'role','authenticated')::text,true);
  IF public.authorize_payment_guide_original_read_v1(g,t,p,k) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Unrelated professional accepted'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||foreign_tenant::text,'role','authenticated')::text,true);
  IF public.authorize_payment_guide_original_read_v1(g,t,p,k) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Foreign municipality accepted'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
  IF public.authorize_payment_guide_original_read_v1(g,t,p,k) IS DISTINCT FROM false THEN RAISE EXCEPTION 'Missing identity accepted'; END IF;
  EXECUTE 'RESET ROLE';
  RAISE EXCEPTION USING ERRCODE='PZ263',MESSAGE='rollback synthetic QA fixture';
 EXCEPTION WHEN SQLSTATE 'PZ263' THEN NULL;
 END;
END $qa$;
