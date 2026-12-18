BEGIN;
CREATE TABLE IF NOT EXISTS private.citizen_fiscal_attachments_v53(
 id uuid PRIMARY KEY, case_id uuid NOT NULL REFERENCES private.citizen_fiscal_cases_v46(id),
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 author_id uuid NOT NULL REFERENCES public.profiles(id),
 filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 180),
 content_type text NOT NULL CHECK(content_type IN ('application/pdf','image/jpeg','image/png','image/webp')),
 size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 1 AND 3000000),
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'), object_key text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(case_id,sha256)
);
CREATE INDEX IF NOT EXISTS citizen_fiscal_attachments_case_v53 ON private.citizen_fiscal_attachments_v53(municipality_id,case_id,created_at);
ALTER TABLE private.citizen_fiscal_attachments_v53 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.citizen_fiscal_attachments_v53 FROM PUBLIC,authenticated;
ALTER TABLE private.citizen_fiscal_events_v46 DROP CONSTRAINT IF EXISTS citizen_fiscal_events_v46_action_check;
ALTER TABLE private.citizen_fiscal_events_v46 ADD CONSTRAINT citizen_fiscal_events_v46_action_check CHECK(action IN ('recebida','em_analise','respondida','concluida','complemento','anexo'));
CREATE OR REPLACE FUNCTION private.citizen_fiscal_notify_event_v52(eid uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $notify$
DECLARE e private.citizen_fiscal_events_v46%rowtype; c private.citizen_fiscal_cases_v46%rowtype; target uuid; protocol text;
BEGIN
 SELECT * INTO e FROM private.citizen_fiscal_events_v46 WHERE id=eid;
 IF e.id IS NULL THEN RETURN; END IF;
 SELECT * INTO c FROM private.citizen_fiscal_cases_v46 WHERE id=e.case_id;
 IF c.id IS NULL THEN RETURN; END IF;
 protocol:='FISC-'||lpad(c.number::text,greatest(6,length(c.number::text)),'0')||'/'||extract(year from c.created_at AT TIME ZONE 'America/Sao_Paulo')::int::text;
 IF e.action IN ('recebida','complemento') OR (e.action='anexo' AND e.actor_id=c.author_id) THEN
 FOR target IN SELECT p.id FROM public.profiles p JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=p.municipality_id WHERE p.municipality_id=c.municipality_id AND p.department_id=c.unit_id AND p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor') AND p.account_status='active' AND p.deleted_at IS NULL AND d.is_active AND upper(d.code)='FISC' LOOP
 PERFORM public.enqueue_notification_v1(target,CASE WHEN e.action='recebida' THEN 'Nova manifestação da Fiscalização' WHEN e.action='anexo' THEN 'Novo anexo do cidadão' ELSE 'Complemento do cidadão' END,protocol||' · Consulte a fila de atendimentos.','info',NULL,'/prefeitura/fiscalizacao/atendimentos?atendimento='||c.id::text,'sistema','normal',e.actor_id,'citizen-fiscal-v52:'||e.id::text,jsonb_build_object('caseId',c.id,'protocol',protocol));
 END LOOP;
 ELSE
 PERFORM public.enqueue_notification_v1(c.author_id,'Atualização da Fiscalização',protocol||' · Há uma nova movimentação no seu atendimento.','info',NULL,'/externo/fiscalizacao?atendimento='||c.id::text,'sistema','normal',e.actor_id,'citizen-fiscal-v52:'||e.id::text,jsonb_build_object('caseId',c.id,'protocol',protocol));
 END IF;
END $notify$;
REVOKE ALL ON FUNCTION private.citizen_fiscal_notify_event_v52(uuid) FROM PUBLIC,authenticated;

CREATE OR REPLACE FUNCTION public.citizen_fiscal_attachment_v53(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $fn$
DECLARE p public.profiles%rowtype; c private.citizen_fiscal_cases_v46%rowtype; f private.citizen_fiscal_attachments_v53%rowtype; external boolean; fiscal boolean; cid uuid; aid uuid; nm text; mime text; sz bigint; h text; k text; ext text; rows jsonb;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 external:=p.role IN ('profissional_externo','property_owner','proprietario_consulta');
 fiscal:=p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor') AND EXISTS(SELECT 1 FROM public.departments t WHERE t.id=p.department_id AND t.municipality_id=m AND t.is_active AND upper(t.code)='FISC');
 IF NOT(external OR fiscal) THEN RAISE EXCEPTION 'Acesso ao anexo não autorizado.' USING ERRCODE='42501'; END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN external THEN 'module:Acesso externo' ELSE 'module:Analise tecnica' END,0);
 cid:=(payload->>'caseId')::uuid;
 SELECT * INTO c FROM private.citizen_fiscal_cases_v46 WHERE id=cid AND municipality_id=m AND ((external AND author_id=p.id) OR (fiscal AND unit_id=p.department_id));
 IF c.id IS NULL THEN RAISE EXCEPTION 'Atendimento fora do escopo.' USING ERRCODE='42501'; END IF;
 IF a='list' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at,x.id),'[]'::jsonb) INTO rows FROM (SELECT t.id,t.filename,t.content_type,t.size_bytes,t.sha256,t.created_at,CASE WHEN t.author_id=c.author_id THEN 'Solicitante' ELSE 'Fiscalização' END AS actor FROM private.citizen_fiscal_attachments_v53 t WHERE t.case_id=cid AND t.municipality_id=m) x;
 RETURN jsonb_build_object('rows',rows,'canEdit',c.status<>'concluida'); END IF;
 IF a='read' THEN
 SELECT * INTO f FROM private.citizen_fiscal_attachments_v53 WHERE id=(payload->>'attachmentId')::uuid AND case_id=cid AND municipality_id=m;
 IF f.id IS NULL THEN RAISE EXCEPTION 'Anexo fora do escopo.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('id',f.id,'filename',f.filename,'content_type',f.content_type,'size_bytes',f.size_bytes,'sha256',f.sha256,'object_key',f.object_key); END IF;
 IF a NOT IN ('authorize_upload','register') THEN RAISE EXCEPTION 'Operação inválida.'; END IF;
 -- Serialize registration against completion, and enforce the limit under the lock.
 SELECT * INTO c FROM private.citizen_fiscal_cases_v46 WHERE id=cid AND municipality_id=m AND ((external AND author_id=p.id) OR (fiscal AND unit_id=p.department_id)) FOR UPDATE;
 IF c.id IS NULL OR c.status='concluida' THEN RAISE EXCEPTION 'Atendimento concluído ou indisponível.' USING ERRCODE='42501'; END IF;
 nm:=btrim(coalesce(payload->>'filename',''));mime:=payload->>'contentType';sz:=(payload->>'sizeBytes')::bigint;h:=payload->>'sha256';
 ext:=CASE mime WHEN 'application/pdf' THEN 'pdf' WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' WHEN 'image/webp' THEN 'webp' END;
 IF ext IS NULL OR length(nm) NOT BETWEEN 1 AND 180 OR nm ~ '[[:cntrl:]/]' OR position(chr(92) in nm)>0 OR sz IS NULL OR sz NOT BETWEEN 1 AND 3000000 OR h IS NULL OR h !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Arquivo inválido.'; END IF;
 SELECT * INTO f FROM private.citizen_fiscal_attachments_v53 WHERE case_id=cid AND municipality_id=m AND sha256=h;
 IF f.id IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'id',f.id,'replayed',true); END IF;
 IF (SELECT count(*) FROM private.citizen_fiscal_attachments_v53 WHERE case_id=cid)>=20 THEN RAISE EXCEPTION 'Limite de 20 anexos por protocolo.'; END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',sz);
 IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true); END IF;
 IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado pelo servidor.' USING ERRCODE='42501'; END IF;
 aid:=(payload->>'attachmentId')::uuid;k:=payload->>'objectKey';
 IF aid IS NULL OR k IS DISTINCT FROM 'municipalities/'||m::text||'/citizen-fiscal/'||cid::text||'/'||aid::text||'.'||ext THEN RAISE EXCEPTION 'Objeto fora do escopo.' USING ERRCODE='42501'; END IF;
 INSERT INTO private.citizen_fiscal_attachments_v53(id,case_id,municipality_id,author_id,filename,content_type,size_bytes,sha256,object_key) VALUES(aid,cid,m,p.id,nm,mime,sz,h,k);
 INSERT INTO private.citizen_fiscal_events_v46(case_id,actor_id,action,body) VALUES(cid,p.id,'anexo',nm);
 UPDATE private.citizen_fiscal_cases_v46 SET updated_at=clock_timestamp() WHERE id=cid;
 RETURN jsonb_build_object('ok',true,'id',aid);
END $fn$;
REVOKE ALL ON FUNCTION public.citizen_fiscal_attachment_v53(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.citizen_fiscal_attachment_v53(uuid,text,jsonb) TO authenticated;
COMMIT;
