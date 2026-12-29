-- Homologação only. All synthetic records and counters roll back atomically.
DO $qa$
DECLARE t uuid:=gen_random_uuid(); t2 uuid:=gen_random_uuid(); own uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); f uuid:=gen_random_uuid();
 p_bank uuid:=gen_random_uuid(); g_bank uuid:=gen_random_uuid();
 yr integer:=extract(year from clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::integer;
 prev text; next_ref text; result jsonb; blocked boolean;
BEGIN
 IF has_function_privilege('authenticated','public.officialize_preprotocol_v1(uuid,uuid)','EXECUTE')
 OR has_function_privilege('anonymous','public.officialize_preprotocol_v1(uuid,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','sigapro_private.next_dam_display_v265(uuid,timestamptz)','EXECUTE')
 THEN RAISE EXCEPTION 'Acesso indevido a sequência financeira'; END IF;
 BEGIN
  INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(t,'QA V265','qa-v265-'||left(t::text,8),'active'),(t2,'QA V265 B','qa-v265-b-'||left(t2::text,8),'active');
  INSERT INTO public.client_plan_assignments(id,municipality_id,plan_id,contract_status,starts_at,billing_cycle) VALUES(gen_random_uuid()::text,t,'plan-premium','ativo',current_date-1,'mensal');
  INSERT INTO public.profiles(id,municipality_id,role,tipo,full_name,account_status,cpf_cnpj) VALUES(own,t,'profissional_externo','externo','QA V265 sintético','active','12345678909');
  INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(own,'neon','qa-fixture-'||own::text);
  INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT t,own,r.id,true FROM public.roles r WHERE r.code::text='profissional_externo';
  INSERT INTO public.processes(id,tenant_id,municipality_id,protocol_number,pre_protocol_number,title,process_type,created_by_profile_id,officialized_at,status)
   VALUES(p,t,t,'PRE-QA-V265-'||left(p::text,8),'PRE-QA-V265-'||left(p::text,8),'QA V265','Projeto',own,NULL,'pagamento_pendente');
  INSERT INTO public.payment_guides(id,tenant_id,municipality_id,process_id,guide_number,amount,status,paid,guide_kind,due_date)
   VALUES(g,t,t,p,'DAM-QA-V265-'||left(g::text,8),4,'pendente',false,'protocolo',(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date-1)
   RETURNING guide_display_number INTO prev;
  IF prev IS DISTINCT FROM 'DAM 000001/'||yr THEN RAISE EXCEPTION 'Número inicial inesperado: %',prev; END IF;
  INSERT INTO public.municipal_protocol_fee_v141(municipality_id,module,request_id,author_id,kind,applicant,amount_cents,source,status)
   VALUES(t,'servicos',f,own,'numeracao_predial','QA V265',400,'qa','awaiting_guide');
  IF EXISTS(SELECT 1 FROM public.municipal_protocol_fee_v141 WHERE request_id=f AND guide_display_number IS NOT NULL) THEN RAISE EXCEPTION 'Rascunho consumiu DAM'; END IF;
  UPDATE public.municipal_protocol_fee_v141 SET guide_reference='ORIGINAL-EXTERNA-QA-V265',status='awaiting_payment' WHERE request_id=f RETURNING guide_display_number INTO next_ref;
  IF next_ref IS DISTINCT FROM 'DAM 000002/'||yr THEN RAISE EXCEPTION 'Taxa avulsa não compartilha a sequência: %',next_ref; END IF;
  blocked:=false;
  BEGIN UPDATE public.payment_guides SET guide_display_number='DAM 999999/'||yr WHERE id=g; EXCEPTION WHEN raise_exception THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Número da guia foi alterado'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||own::text,'role','authenticated')::text,true);
  result:=public.reissue_process_payment_guide(p,'protocolo',NULL);
  IF result->>'process_id' IS DISTINCT FROM p::text OR result#>>'{guide,guide_display_number}' IS DISTINCT FROM 'DAM 000003/'||yr THEN RAISE EXCEPTION 'Reemissão incorreta: %',result; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.payment_guides WHERE id=g AND status='vencida' AND guide_display_number=prev AND amount=4 AND NOT paid) THEN RAISE EXCEPTION 'Guia anterior não preservada'; END IF;
  IF EXISTS(SELECT 1 FROM public.processes WHERE id=p AND officialized_at IS NOT NULL) THEN RAISE EXCEPTION 'Reemissão oficializou processo sem pagamento'; END IF;
  blocked:=false;
  BEGIN PERFORM public.reissue_process_payment_guide(p,'protocolo',NULL); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
  IF NOT blocked OR (SELECT count(*) FROM public.payment_guides WHERE process_id=p)<>2 THEN RAISE EXCEPTION 'Clique repetido gerou cobrança duplicada'; END IF;
  -- The user cannot issue a second payment instrument against an uncertain
  -- bank charge, even after the local due day. Synthetic QA reference only.
  INSERT INTO public.processes(id,tenant_id,municipality_id,protocol_number,pre_protocol_number,title,process_type,created_by_profile_id,officialized_at,status)
   VALUES(p_bank,t,t,'PRE-QA-BANK265-'||left(p_bank::text,8),'PRE-QA-BANK265-'||left(p_bank::text,8),'QA V265 bank guard','Projeto',own,NULL,'pagamento_pendente');
  INSERT INTO public.payment_guides(id,tenant_id,municipality_id,process_id,guide_number,amount,status,paid,guide_kind,due_date,bank_reference)
   VALUES(g_bank,t,t,p_bank,'DAM-QA-V265-'||left(g_bank::text,8),4,'pendente',false,'protocolo',(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date-1,'QA-NOT-A-REAL-BANK-REFERENCE');
  blocked:=false;
  BEGIN PERFORM public.reissue_process_payment_guide(p_bank,'protocolo',NULL); EXCEPTION WHEN raise_exception THEN blocked:=true; END;
  IF NOT blocked OR (SELECT count(*) FROM public.payment_guides WHERE process_id=p_bank)<>1 THEN RAISE EXCEPTION 'Cobrança bancária incerta renovada indevidamente'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
  IF sigapro_private.next_dam_display_v265(t2,'2027-01-01 02:59:59+00') IS DISTINCT FROM 'DAM 000001/2026'
   OR sigapro_private.next_dam_display_v265(t2,'2027-01-01 03:00:00+00') IS DISTINCT FROM 'DAM 000001/2027'
   OR sigapro_private.next_dam_display_v265(t2,'2027-01-01 03:00:01+00') IS DISTINCT FROM 'DAM 000002/2027'
  THEN RAISE EXCEPTION 'Virada de ano/sequência municipal incorreta'; END IF;
  RAISE EXCEPTION USING ERRCODE='PZ265',MESSAGE='rollback synthetic QA fixture';
 EXCEPTION WHEN SQLSTATE 'PZ265' THEN NULL;
 END;
END $qa$;
