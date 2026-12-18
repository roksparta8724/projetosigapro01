BEGIN;
CREATE OR REPLACE FUNCTION public.citizen_fiscal_channel_v46(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $fn$
DECLARE p public.profiles%rowtype; d private.citizen_fiscal_cases_v46%rowtype; external boolean; fiscal boolean; unit uuid; units int; subj text; addr text; msg text; v_request_key uuid; off int; rid uuid; rows jsonb; next_status text; counts jsonb; q text; filter_status text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 external:=p.role IN ('profissional_externo','property_owner','proprietario_consulta');
 fiscal:=p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor') AND EXISTS(SELECT 1 FROM public.departments t WHERE t.id=p.department_id AND t.municipality_id=m AND t.is_active AND upper(t.code)='FISC');
 IF NOT(external OR fiscal) THEN RAISE EXCEPTION 'Canal exclusivo da Fiscalização e do público externo.' USING ERRCODE='42501'; END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN external THEN 'module:Acesso externo' ELSE 'module:Analise tecnica' END,0);
 SELECT count(*),(array_agg(id ORDER BY id))[1] INTO units,unit FROM public.departments WHERE municipality_id=m AND is_active AND upper(code)='FISC';
 IF a='context' THEN RETURN jsonb_build_object('mode',CASE WHEN external THEN 'external' ELSE 'fiscal' END,'ready',units=1,'unit','Fiscalização'); END IF;
 IF a='summary' THEN
 SELECT jsonb_build_object('total',count(*),'recebida',count(*) FILTER(WHERE c.status='recebida'),'em_analise',count(*) FILTER(WHERE c.status='em_analise'),'respondida',count(*) FILTER(WHERE c.status='respondida'),'concluida',count(*) FILTER(WHERE c.status='concluida')) INTO counts FROM private.citizen_fiscal_cases_v46 c WHERE c.municipality_id=m AND ((external AND c.author_id=p.id) OR (fiscal AND c.unit_id=p.department_id));
 RETURN counts; END IF;
 IF a='list' THEN
 off:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));
 q:=left(btrim(coalesce(payload->>'query','')),160); filter_status:=coalesce(payload->>'status','');
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO rows FROM (SELECT c.id,c.number,c.subject,c.address,c.status,c.created_at,c.updated_at FROM private.citizen_fiscal_cases_v46 c WHERE c.municipality_id=m AND ((external AND c.author_id=p.id) OR (fiscal AND c.unit_id=p.department_id)) AND (filter_status='' OR c.status=filter_status) AND (q='' OR position(lower(q) in lower(c.subject||' '||c.address||' FISC-'||lpad(c.number::text,greatest(6,length(c.number::text)),'0')||'/'||extract(year from c.created_at AT TIME ZONE 'America/Sao_Paulo')::int::text))>0 OR c.number::text=q) ORDER BY c.updated_at DESC,c.id LIMIT 31 OFFSET off) x;
 RETURN jsonb_build_object('rows',rows); END IF;
 IF a='create' THEN
 IF NOT external OR units<>1 THEN RAISE EXCEPTION 'Fiscalização indisponível para novo atendimento.' USING ERRCODE='42501';END IF;
 subj:=btrim(coalesce(payload->>'subject',''));addr:=btrim(coalesce(payload->>'address',''));msg:=btrim(coalesce(payload->>'body',''));v_request_key:=(payload->>'requestKey')::uuid;
 IF v_request_key IS NULL OR length(subj) NOT BETWEEN 3 AND 160 OR length(addr) NOT BETWEEN 5 AND 500 OR length(msg) NOT BETWEEN 10 AND 10000 THEN RAISE EXCEPTION 'Confira assunto, local e descrição.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('citizen-fiscal:'||m::text||':'||p.id::text||':'||v_request_key::text,0));
 SELECT * INTO d FROM private.citizen_fiscal_cases_v46 c WHERE c.municipality_id=m AND c.author_id=p.id AND c.request_key=v_request_key;
 IF d.id IS NOT NULL THEN
 IF d.subject<>subj OR d.address<>addr OR d.body<>msg THEN RAISE EXCEPTION 'A solicitação já foi registrada com outros dados.';END IF;
 RETURN jsonb_build_object('id',d.id,'number',d.number,'created_at',d.created_at,'status',d.status);END IF;
 INSERT INTO private.citizen_fiscal_cases_v46(municipality_id,author_id,unit_id,request_key,subject,address,body) VALUES(m,p.id,unit,v_request_key,subj,addr,msg) RETURNING * INTO d;
 INSERT INTO private.citizen_fiscal_events_v46(case_id,actor_id,action) VALUES(d.id,p.id,'recebida');
 RETURN jsonb_build_object('id',d.id,'number',d.number,'created_at',d.created_at,'status',d.status);END IF;
 rid:=(payload->>'id')::uuid;
 SELECT * INTO d FROM private.citizen_fiscal_cases_v46 c WHERE c.id=rid AND c.municipality_id=m AND ((external AND c.author_id=p.id) OR (fiscal AND c.unit_id=p.department_id)) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Atendimento fora do escopo.' USING ERRCODE='42501';END IF;
 IF a='detail' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'action',e.action,'body',e.body,'created_at',e.created_at,'actor',CASE WHEN e.actor_id=d.author_id THEN 'Solicitante' ELSE 'Fiscalização' END) ORDER BY e.created_at,e.id),'[]'::jsonb) INTO rows FROM private.citizen_fiscal_events_v46 e WHERE e.case_id=d.id;
 RETURN jsonb_build_object('case',jsonb_build_object('id',d.id,'number',d.number,'subject',d.subject,'address',d.address,'body',d.body,'status',d.status,'created_at',d.created_at,'updated_at',d.updated_at,'unit','Fiscalização','author_name',(SELECT full_name FROM public.profiles WHERE id=d.author_id AND municipality_id=m)),'events',rows);END IF;
 IF d.status='concluida' THEN RAISE EXCEPTION 'Atendimento concluído.';END IF;
 msg:=btrim(coalesce(payload->>'body',''));
 IF a='complement' AND external AND length(msg) BETWEEN 3 AND 10000 THEN next_status:='complemento';
 ELSIF a='start' AND fiscal AND d.status='recebida' THEN next_status:='em_analise';
 ELSIF a='respond' AND fiscal AND length(msg) BETWEEN 3 AND 10000 THEN next_status:='respondida';
 ELSIF a='close' AND fiscal AND d.status='respondida' THEN next_status:='concluida';
 ELSE RAISE EXCEPTION 'Movimentação não autorizada ou inválida.' USING ERRCODE='42501';END IF;
 INSERT INTO private.citizen_fiscal_events_v46(case_id,actor_id,action,body) VALUES(d.id,p.id,next_status,msg);
 UPDATE private.citizen_fiscal_cases_v46 SET status=CASE WHEN next_status='complemento' THEN status ELSE next_status END,updated_at=clock_timestamp() WHERE id=d.id;
 RETURN jsonb_build_object('ok',true);
END $fn$;
REVOKE ALL ON FUNCTION public.citizen_fiscal_channel_v46(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.citizen_fiscal_channel_v46(uuid,text,jsonb) TO authenticated;

-- Deliver only to currently authorized recipients; notifications contain no complaint content.
CREATE OR REPLACE FUNCTION private.citizen_fiscal_notify_event_v52(eid uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $notify$
DECLARE e private.citizen_fiscal_events_v46%rowtype; c private.citizen_fiscal_cases_v46%rowtype; target uuid; protocol text;
BEGIN
 SELECT * INTO e FROM private.citizen_fiscal_events_v46 WHERE id=eid;
 IF e.id IS NULL THEN RETURN; END IF;
 SELECT * INTO c FROM private.citizen_fiscal_cases_v46 WHERE id=e.case_id;
 IF c.id IS NULL THEN RETURN; END IF;
 protocol:='FISC-'||lpad(c.number::text,greatest(6,length(c.number::text)),'0')||'/'||extract(year from c.created_at AT TIME ZONE 'America/Sao_Paulo')::int::text;
 IF e.action IN ('recebida','complemento') THEN
 FOR target IN SELECT p.id FROM public.profiles p JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=p.municipality_id WHERE p.municipality_id=c.municipality_id AND p.department_id=c.unit_id AND p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor') AND p.account_status='active' AND p.deleted_at IS NULL AND d.is_active AND upper(d.code)='FISC' LOOP
 PERFORM public.enqueue_notification_v1(target,CASE WHEN e.action='recebida' THEN 'Nova manifestação da Fiscalização' ELSE 'Complemento do cidadão' END,protocol||' · Consulte a fila de atendimentos.','info',NULL,'/prefeitura/fiscalizacao/atendimentos?atendimento='||c.id::text,'sistema','normal',e.actor_id,'citizen-fiscal-v52:'||e.id::text,jsonb_build_object('caseId',c.id,'protocol',protocol));
 END LOOP;
 ELSE
 PERFORM public.enqueue_notification_v1(c.author_id,'Atualização da Fiscalização',protocol||' · Há uma nova movimentação no seu atendimento.','info',NULL,'/externo/fiscalizacao?atendimento='||c.id::text,'sistema','normal',e.actor_id,'citizen-fiscal-v52:'||e.id::text,jsonb_build_object('caseId',c.id,'protocol',protocol));
 END IF;
END $notify$;
REVOKE ALL ON FUNCTION private.citizen_fiscal_notify_event_v52(uuid) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.citizen_fiscal_notify_trigger_v52() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $trigger$
BEGIN PERFORM private.citizen_fiscal_notify_event_v52(NEW.id); RETURN NEW; END $trigger$;
REVOKE ALL ON FUNCTION private.citizen_fiscal_notify_trigger_v52() FROM PUBLIC,authenticated;
DROP TRIGGER IF EXISTS citizen_fiscal_notify_v52 ON private.citizen_fiscal_events_v46;
CREATE TRIGGER citizen_fiscal_notify_v52 AFTER INSERT ON private.citizen_fiscal_events_v46 FOR EACH ROW EXECUTE FUNCTION private.citizen_fiscal_notify_trigger_v52();
-- Restore delivery of open existing complaints without creating another case or event.
DO $backfill$ DECLARE event_id uuid; BEGIN
 FOR event_id IN SELECT e.id FROM private.citizen_fiscal_events_v46 e JOIN private.citizen_fiscal_cases_v46 c ON c.id=e.case_id WHERE c.status<>'concluida' AND e.action IN ('recebida','complemento') LOOP
 PERFORM private.citizen_fiscal_notify_event_v52(event_id);
 END LOOP;
END $backfill$;
COMMIT;
