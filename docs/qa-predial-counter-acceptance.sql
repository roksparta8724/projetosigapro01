-- QA ONLY: isolated database, synthetic profiles, synthetic PDF metadata.
-- All writes are rolled back by the nested subtransaction, including the protocol counter.
-- Does not test login via browser, real PDF bytes, signatures or external integrations.
DO $qa$
DECLARE m uuid; actor uuid; a record; ext uuid; prot uuid; counter_staff uuid; fisc uuid; iptu uuid; adm uuid; key uuid:=gen_random_uuid(); rid uuid; prop uuid; x jsonb; y jsonb; docs text[]; cat text; pdf_id uuid; old_source text; num text; body jsonb; actions text[];
BEGIN
 BEGIN
 SELECT id INTO STRICT m FROM public.municipalities WHERE subdomain<>'sigapro-plataforma';
 FOR a IN SELECT * FROM (VALUES ('profissional_externo',NULL::text),('setor_intersetorial','PROT'),('setor_intersetorial','ADM'),('fiscal','FISC'),('financeiro','IPTU'),('prefeitura_admin',NULL::text)) x(role_code,dep_code) LOOP
 actor:=gen_random_uuid();
 INSERT INTO public.profiles(id,municipality_id,department_id,role,tipo,full_name,email,account_status) VALUES(actor,m,(SELECT id FROM public.departments WHERE municipality_id=m AND upper(code)=a.dep_code AND is_active LIMIT 1),a.role_code,CASE WHEN a.role_code='profissional_externo' THEN 'externo' ELSE 'interno' END,'QA TRANSACAO REVERTIDA',actor::text||'@example.invalid','active');
 INSERT INTO public.profile_auth_identities(profile_id,provider,provider_user_id,is_active) VALUES(actor,'neon',actor::text,true);
 INSERT INTO public.tenant_memberships(tenant_id,profile_id,role_id,is_active) VALUES(m,actor,(SELECT id FROM public.roles WHERE code::text=a.role_code),true);
 CASE a.role_code WHEN 'profissional_externo' THEN ext:=actor;WHEN 'setor_intersetorial' THEN IF a.dep_code='ADM' THEN counter_staff:=actor; ELSE prot:=actor; END IF;WHEN 'fiscal' THEN fisc:=actor;WHEN 'financeiro' THEN iptu:=actor;WHEN 'prefeitura_admin' THEN adm:=actor; END CASE;
 END LOOP;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ext::text)::text,true);
 x:=public.municipal_service_v1(m,'context','{}');IF x->>'mode' IS DISTINCT FROM 'externo' THEN RAISE EXCEPTION 'QA external mode';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',counter_staff::text)::text,true);
 x:=public.municipal_service_v1(m,'context','{}');IF x->>'mode' IS DISTINCT FROM 'protocolo' THEN RAISE EXCEPTION 'QA counter mode';END IF;
 docs:=ARRAY(SELECT jsonb_array_elements_text(x->'requiredKinds'));old_source:=x->>'policySource';
 body:=jsonb_build_object('kind','numeracao','applicant','QA Requerente ficticio','address','Rua Ficticia QA 123','inscription','','notes','Teste revertido','clientRequestKey',key);
 x:=public.municipal_service_v1(m,'create',body);rid:=(x#>>'{request,id}')::uuid;IF x#>>'{request,intake_channel}' IS DISTINCT FROM 'balcao' OR x#>>'{request,author_id}' IS DISTINCT FROM counter_staff::text THEN RAISE EXCEPTION 'QA counter provenance';END IF;y:=public.municipal_service_v1(m,'create',body);
 IF rid IS NULL OR (y#>>'{request,id}')::uuid IS DISTINCT FROM rid OR y->>'replayed' IS DISTINCT FROM 'true' OR (SELECT count(*) FROM public.municipal_service_requests WHERE municipality_id=m AND author_id=counter_staff AND client_request_key=key)<>1 THEN RAISE EXCEPTION 'QA duplicate';END IF;
 BEGIN
 PERFORM public.municipal_service_v1(m,'submit',jsonb_build_object('id',rid)); RAISE EXCEPTION 'QA allowed missing PDFs';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'Anexe a documentação%' THEN RAISE;END IF; END;
 FOREACH cat IN ARRAY docs LOOP
 pdf_id:=gen_random_uuid();x:=public.municipal_service_v1(m,'authorize_upload',jsonb_build_object('id',rid,'filename',cat||'.pdf','sizeBytes',20,'documentKind',cat));
 IF x->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'QA authorize upload';END IF;
 INSERT INTO public.municipal_service_pdfs(id,request_id,municipality_id,author_id,filename,object_key,sha256,size_bytes,document_kind) VALUES(pdf_id,rid,m,counter_staff,cat||'.pdf','municipalities/'||m||'/service-pdfs/'||rid||'/'||pdf_id||'.pdf',repeat('a',64),20,cat);
 END LOOP;
 x:=public.municipal_service_v1(m,'submit',jsonb_build_object('id',rid));num:=x#>>'{request,protocol_number}';
 IF x#>>'{request,status}' IS DISTINCT FROM 'triagem' OR num IS NULL THEN RAISE EXCEPTION 'QA submit';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',adm::text)::text,true);
 PERFORM public.municipal_service_v1(m,'set_predial_policy',jsonb_build_object('requiredKinds',jsonb_build_array('iptu'),'source','QA política temporária revertida'));
 IF NOT EXISTS(SELECT 1 FROM public.municipal_predial_policy_history WHERE municipality_id=m AND actor_id=adm AND source='QA política temporária revertida') THEN RAISE EXCEPTION 'QA history';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',counter_staff::text)::text,true);
 x:=public.municipal_service_v1(m,'detail',jsonb_build_object('id',rid));
 IF ARRAY(SELECT jsonb_array_elements_text(x->'requiredKinds')) IS DISTINCT FROM docs OR x->>'policySource' IS DISTINCT FROM old_source THEN RAISE EXCEPTION 'QA snapshot';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ext::text)::text,true);
 BEGIN
 PERFORM public.municipal_service_v1(m,'complete',jsonb_build_object('id',rid,'note','Tentativa indevida'));RAISE EXCEPTION 'QA allowed external completion';
 EXCEPTION WHEN insufficient_privilege THEN NULL;WHEN OTHERS THEN IF SQLERRM NOT LIKE 'Movimentação não autorizada%' AND SQLERRM NOT LIKE 'Requerimento fora do escopo%' THEN RAISE;END IF; END;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',prot::text)::text,true);
 x:=public.municipal_service_v1(m,'fiscal',jsonb_build_object('id',rid,'note','Encaminhamento fictício'));IF x#>>'{request,status}' IS DISTINCT FROM 'fiscalizacao' THEN RAISE EXCEPTION 'QA fiscal route';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',fisc::text)::text,true);
 x:=public.municipal_service_v1(m,'report',jsonb_build_object('id',rid,'note','Vistoria fictícia'));IF x#>>'{request,status}' IS DISTINCT FROM 'cadastro' THEN RAISE EXCEPTION 'QA fiscal report';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',iptu::text)::text,true);
 x:=public.municipal_service_v1(m,'register_property',jsonb_build_object('inscription','QA-'||key,'address','Rua Ficticia QA 123','source','Cadastro fictício revertido'));prop:=(x#>>'{property,id}')::uuid;
 x:=public.municipal_service_v1(m,'verify',jsonb_build_object('id',rid,'propertyId',prop,'number','123','note','Conferência cadastral fictícia'));IF x#>>'{request,status}' IS DISTINCT FROM 'retorno' THEN RAISE EXCEPTION 'QA registry report';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',prot::text)::text,true);
 x:=public.municipal_service_v1(m,'complete',jsonb_build_object('id',rid,'note','Conclusão fictícia'));IF x#>>'{request,status}' IS DISTINCT FROM 'concluido' OR x#>>'{request,protocol_number}' IS DISTINCT FROM num THEN RAISE EXCEPTION 'QA conclusion';END IF;
 SELECT array_agg(action ORDER BY action) INTO actions FROM public.municipal_service_events WHERE request_id=rid;
 IF actions IS DISTINCT FROM ARRAY['complete','fiscal','rascunho','report','submit','verify']::text[] THEN RAISE EXCEPTION 'QA audit actions: %',actions;END IF;
 RAISE EXCEPTION USING ERRCODE='PZ001',MESSAGE='QA passed; intentional rollback';
 EXCEPTION WHEN SQLSTATE 'PZ001' THEN NULL; END;
END $qa$;