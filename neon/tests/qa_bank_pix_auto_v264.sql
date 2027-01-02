-- QA ONLY. Synthetic evidence/beneficiary/guide, rolled back. No bank call or
-- payment was made. This tests the restricted settlement transaction and triggers.
DO $qa$
DECLARE t uuid:=gen_random_uuid(); own uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 t2 uuid:=gen_random_uuid(); g2 uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); prop uuid:=gen_random_uuid(); gp uuid; pp uuid; txp text; pay text; tx text; tx2 text; payload text; key text:='qa-bank@example.invalid'; doc text:='12345678000199'; sha text:=repeat('a',64); received timestamptz:=clock_timestamp()-interval '1 minute'; e2e text:='E'||upper(left(replace(gen_random_uuid()::text,'-',''),31)); result jsonb; f text:='sigapro_private.settle_bank_pix_receipt_v264(uuid,uuid,uuid,text,text,text,text,text,text,numeric,timestamptz,timestamptz,text,text)';
BEGIN
 IF has_function_privilege('authenticated',f,'EXECUTE') OR has_function_privilege('anonymous',f,'EXECUTE') OR has_function_privilege('sigapro_prod_webhook_worker',f,'EXECUTE') THEN RAISE EXCEPTION 'Unsafe API settlement privilege'; END IF;
 BEGIN
  INSERT INTO public.municipalities(id,name,subdomain,status) VALUES(t,'QA V264 Município','qa-v264-'||left(t::text,8),'active'),(t2,'QA V264 Município B','qa-v264-b-'||left(t2::text,8),'active');
  INSERT INTO public.client_plan_assignments(id,municipality_id,plan_id,contract_status,starts_at,billing_cycle) VALUES(gen_random_uuid()::text,t,'plan-premium','ativo',current_date-1,'mensal');
  INSERT INTO public.profiles(id,municipality_id,role,tipo,full_name,account_status,cpf_cnpj) VALUES(own,t,'profissional_externo','externo','QA V264 sintético','active','12345678909');
  INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id) VALUES(own,'neon','qa-fixture-'||own::text);
  INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) SELECT t,own,r.id,true FROM public.roles r WHERE r.code::text='profissional_externo';
  INSERT INTO public.departments(municipality_id,name,is_active) VALUES(t,'Análise Urbanística',true);
  INSERT INTO public.properties(id,tenant_id,municipality_id,iptu_code,address,area_m2) VALUES(prop,t,t,'QA-V264-'||left(prop::text,8),'Endereço sintético QA',100);
  INSERT INTO sigapro_private.pix_api_connections_v264(id,municipality_id,bank_code,adapter_code,environment,beneficiary_document,pix_key,credential_version) VALUES(c,t,'104','qa-fixture','production',doc,key,'v1');
  FOR i IN 1..2 LOOP
   gp:=(ARRAY[g,g2])[i]; pp:=(ARRAY[p,p2])[i]; txp:=upper(left(replace(gp::text,'-',''),25));
   IF i=1 THEN tx:=txp; ELSE tx2:=txp; END IF;
   INSERT INTO public.processes(id,tenant_id,municipality_id,protocol_number,title,process_type,created_by_profile_id,officialized_at,status) VALUES(pp,t,t,'PRE-QA-V264-'||left(pp::text,8),'QA V264','Projeto',own,NULL,'pagamento_pendente');
   IF i=1 THEN
    UPDATE public.processes SET property_id=prop WHERE id=pp;
    INSERT INTO public.process_parties(process_id,tenant_id,municipality_id,party_type,display_name,profile_id) VALUES(pp,t,t,'proprietario','QA proprietário',own),(pp,t,t,'profissional_externo','QA técnico',own);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub','qa-fixture-'||own::text,'role','authenticated')::text,true);
    INSERT INTO public.process_documents(tenant_id,municipality_id,process_id,title,file_path,file_hash,source,file_size_bytes)
     SELECT t,t,pp,d,'qa/v264/'||md5(d)||'.pdf',repeat('b',64),'externo',100 FROM unnest(ARRAY['Projeto Arquitetônico','Memorial Descritivo','ART/RRT','Escritura/Matrícula']) d;
    PERFORM set_config('request.jwt.claims','{}',true);
   END IF;
   INSERT INTO public.payment_guides(id,tenant_id,municipality_id,process_id,guide_number,amount,status,paid,guide_kind,due_date) VALUES(gp,t,t,pp,'DAM-QA-V264-'||left(gp::text,8),4,'pendente',false,'protocolo',current_date+2);
   pay:='000201'||sigapro_private.pix_tlv_v260('26',sigapro_private.pix_tlv_v260('00','BR.GOV.BCB.PIX')||sigapro_private.pix_tlv_v260('01',key))||'52040000530398654044.005802BR5902QA6002QA'||sigapro_private.pix_tlv_v260('62',sigapro_private.pix_tlv_v260('05',txp))||'6304';
   pay:=pay||sigapro_private.pix_crc_v260(pay);
   IF i=1 THEN payload:=pay; END IF;
   INSERT INTO sigapro_private.caixa_pix_v260(guide_id,municipality_id,process_id,txid,payload,amount,issued_by,issued_at) VALUES(gp,t,pp,txp,pay,4,own,received-interval '1 minute');
   UPDATE public.payment_guides SET payment_provider='caixa_pix_chave',provider_environment='production',payment_method='pix',pix_code=pay,provider_issue_method='pix',provider_issue_reserved_at=received-interval '1 minute',collection_mode_snapshot='sigapro' WHERE id=gp;
   UPDATE public.payment_guides SET original_pdf_key='municipalities/'||t||'/processes/'||pp||'/dam-originals/'||gp||'/'||sha||'.pdf',original_pdf_sha256=sha,document_snapshot=jsonb_build_object('guia',jsonb_build_object('pixPayload',pay,'nonPayablePreview',false)) WHERE id=gp;
   INSERT INTO sigapro_private.pix_api_guide_bindings_v264(guide_id,municipality_id,connection_id,txid,bank_code,beneficiary_document,pix_key,amount) VALUES(gp,t,c,txp,'104',doc,key,4);
  END LOOP;
  result:=sigapro_private.settle_bank_pix_receipt_v264(t,g,c,'v1','104',doc,key,tx,e2e,4,received,clock_timestamp(),sha,sha);
  IF result->>'status'<>'bank_not_active' THEN RAISE EXCEPTION 'Inactive connection accepted: %',result; END IF;
  UPDATE sigapro_private.pix_api_connections_v264 SET status='active',verified_at=clock_timestamp() WHERE id=c;
  IF sigapro_private.get_bank_pix_guide_v264(t,g)->>'txid' IS DISTINCT FROM tx OR sigapro_private.get_bank_pix_guide_v264(t2,g) IS NOT NULL OR sigapro_private.get_bank_pix_connection_v264(t2,c) IS NOT NULL THEN RAISE EXCEPTION 'Scoped lookups failed'; END IF;
  IF sigapro_private.get_bank_pix_connection_v264(t,c)->>'credentialVersion' IS DISTINCT FROM 'v1' THEN RAISE EXCEPTION 'Connection version missing'; END IF;
  result:=sigapro_private.settle_bank_pix_receipt_v264(t2,g,c,'v1','104',doc,key,tx,e2e,4,received,clock_timestamp(),sha,sha);
  IF result->>'status'<>'bank_not_active' THEN RAISE EXCEPTION 'Foreign tenant accepted: %',result; END IF;
  result:=sigapro_private.settle_bank_pix_receipt_v264(t,g,c,'v1','104',doc,key,tx,e2e,5,received,clock_timestamp(),sha,sha);
  IF result->>'status'<>'guide_mismatch' THEN RAISE EXCEPTION 'Wrong amount accepted: %',result; END IF;
  result:=sigapro_private.settle_bank_pix_receipt_v264(t,g,c,'v1','104',doc,key,tx,e2e,4,received,clock_timestamp(),sha,repeat('b',64));
  IF result->>'status'<>'awaiting_original_pdf' THEN RAISE EXCEPTION 'Wrong PDF accepted: %',result; END IF;
  IF EXISTS(SELECT 1 FROM public.processes WHERE id=p AND officialized_at IS NOT NULL) THEN RAISE EXCEPTION 'Premature officialization'; END IF;
  result:=sigapro_private.settle_bank_pix_receipt_v264(t,g,c,'v1','104',doc,key,tx,e2e,4,received,clock_timestamp(),sha,sha);
  IF result->>'status'<>'settled' THEN RAISE EXCEPTION 'Expected settlement: %',result; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.payment_guides WHERE id=g AND paid AND status='compensada' AND original_pdf_sha256=sha AND pix_code=payload AND official_process_reference IS NOT NULL) THEN RAISE EXCEPTION 'Guide/PDF not preserved and settled'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.processes WHERE id=p AND officialized_at IS NOT NULL AND officialized_by_payment_guide_id=g AND status='distribuicao' AND current_department='Análise Urbanística' AND triage_status='concluido') THEN RAISE EXCEPTION 'Officialization/triage did not execute'; END IF;
  IF (SELECT count(*) FROM public.interdepartmental_dispatches WHERE process_id=p AND to_department='Análise Urbanística')<>1 THEN RAISE EXCEPTION 'No single analysis dispatch'; END IF;
  result:=sigapro_private.settle_bank_pix_receipt_v264(t,g,c,'v1','104',doc,key,tx,e2e,4,received,clock_timestamp(),sha,sha);
  IF result->>'status'<>'already_settled' THEN RAISE EXCEPTION 'Retry not idempotent: %',result; END IF;
  result:=sigapro_private.settle_bank_pix_receipt_v264(t,g2,c,'v1','104',doc,key,tx2,e2e,4,received,clock_timestamp(),sha,sha);
  IF result->>'status'<>'receipt_conflict' OR EXISTS(SELECT 1 FROM public.payment_guides WHERE id=g2 AND paid) THEN RAISE EXCEPTION 'Reused EndToEndId accepted: %',result; END IF;
  IF (SELECT count(*) FROM sigapro_private.pix_api_receipts_v264 WHERE guide_id IN (g,g2))<>1 THEN RAISE EXCEPTION 'Duplicate receipts'; END IF;
  result:=sigapro_private.settle_bank_pix_receipt_v264(t,g2,c,'v1','104',doc,key,tx2,'E'||upper(left(replace(gen_random_uuid()::text,'-',''),31)),4,received,clock_timestamp(),sha,sha);
  IF result->>'status'<>'settled' OR NOT EXISTS(SELECT 1 FROM public.processes WHERE id=p2 AND officialized_at IS NOT NULL AND status='pendencia_documental') THEN RAISE EXCEPTION 'Missing-document exception did not preserve credit and request correction'; END IF;
  RAISE EXCEPTION USING ERRCODE='PZ264' ,MESSAGE='rollback synthetic QA fixture';
 EXCEPTION WHEN SQLSTATE 'PZ264' THEN NULL;
 END;
END $qa$;
