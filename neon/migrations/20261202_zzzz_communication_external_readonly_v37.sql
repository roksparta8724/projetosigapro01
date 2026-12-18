BEGIN;
CREATE OR REPLACE FUNCTION public.municipal_communication_thread_v1(m uuid, a text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE p public.profiles%rowtype; d public.municipal_ti_documents%rowtype; ext boolean; writable boolean; result jsonb; link jsonb; off int; msg text; recipient_external boolean;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.role NOT IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial','profissional_externo') THEN RAISE EXCEPTION 'Identidade não autorizada.' USING ERRCODE='42501'; END IF;
 ext:=p.role='profissional_externo';
 -- A caixa externa é exclusivamente receptiva: protocolos, projetos e complementações utilizam o fluxo próprio.
 IF ext AND a NOT IN ('external_list','detail') THEN RAISE EXCEPTION 'Comunicação oficial somente para consulta. Utilize o protocolo e os documentos do processo para enviar projetos, complementações ou respostas técnicas.' USING ERRCODE='42501'; END IF;
 off:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));
 IF NOT ext AND p.municipality_id IS DISTINCT FROM m THEN RAISE EXCEPTION 'Município não autorizado.' USING ERRCODE='42501'; END IF;
 IF a='external_list' THEN
 IF NOT ext THEN RAISE EXCEPTION 'Caixa externa não autorizada.' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO result FROM (SELECT t.id,t.municipality_id,t.number,t.subject,t.status,t.author_name,t.created_at,t.kind,t.author_context FROM public.municipal_ti_documents t WHERE t.recipient_id=p.id AND t.status<>'draft' AND private.communication_professional_for_process_v1(t.municipality_id,t.process_id,p.id) AND public.has_process_access(t.process_id) ORDER BY t.created_at DESC,t.id LIMIT 30 OFFSET off) q;
 RETURN jsonb_build_object('rows',result);
 END IF;
 IF NOT ext AND p.role<>'prefeitura_admin' AND public.is_municipal_ti_department_v1(m,p.department_id) THEN
 IF NOT public.municipal_ti_support_v1(m,p.id) OR NOT EXISTS(SELECT 1 FROM public.municipal_ti_effective_grants_v1(m,p.id) g WHERE g.folder='comunicacoes') THEN RAISE EXCEPTION 'Pasta não autorizada.' USING ERRCODE='42501'; END IF;
 writable:=EXISTS(SELECT 1 FROM public.municipal_ti_effective_grants_v1(m,p.id) g WHERE g.folder='comunicacoes' AND g.can_edit);
 ELSE writable:=true; END IF;
 SELECT * INTO d FROM public.municipal_ti_documents t WHERE t.id=(payload->>'id')::uuid AND t.municipality_id=m AND (t.author_id=p.id OR (t.recipient_id=p.id AND t.status<>'draft') OR (NOT ext AND t.requested_signer_id=p.id AND (t.process_id IS NULL OR public.has_process_access(t.process_id))) OR (NOT ext AND a='detail' AND t.status<>'draft' AND (t.process_id IS NULL OR public.has_process_access(t.process_id)) AND private.communication_forwarded_to_v36(m,t.id,p.id)));
 IF d.id IS NULL THEN RAISE EXCEPTION 'Comunicação fora do escopo.' USING ERRCODE='42501'; END IF;
 IF ext AND (d.recipient_id IS DISTINCT FROM p.id OR NOT private.communication_professional_for_process_v1(m,d.process_id,p.id) OR NOT public.has_process_access(d.process_id)) THEN RAISE EXCEPTION 'Vínculo com o processo não autorizado.' USING ERRCODE='42501'; END IF;
 recipient_external:=coalesce(d.recipient_context->>'title'='Profissional externo',false);
 IF d.process_id IS NOT NULL AND public.has_process_access(d.process_id) THEN SELECT jsonb_build_object('id',pr.id,'protocol',pr.protocol_number,'title',pr.title) INTO link FROM public.processes pr WHERE pr.id=d.process_id AND pr.municipality_id=m; END IF;
 IF recipient_external AND NOT private.communication_professional_for_process_v1(m,d.process_id,d.recipient_id) THEN writable:=false; END IF;
 IF d.process_id IS NOT NULL AND link IS NULL THEN writable:=false; END IF;
 writable:=NOT ext AND writable AND d.status<>'draft' AND d.recipient_id IS NOT NULL AND (d.author_id=p.id OR d.recipient_id=p.id);
 IF a='reply' THEN
 IF NOT writable THEN RAISE EXCEPTION 'Resposta não autorizada.' USING ERRCODE='42501'; END IF;
 msg:=btrim(coalesce(payload->>'body',''));IF length(msg) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Mensagem inválida.'; END IF;
 INSERT INTO public.municipal_communication_replies(document_id,municipality_id,author_id,author_context,body) VALUES(d.id,m,p.id,CASE WHEN ext THEN jsonb_build_object('id',p.id,'name',p.full_name,'title','Profissional externo') ELSE private.municipal_communication_identity_v1(m,p.id) END,msg);
 RETURN jsonb_build_object('ok',true);
 END IF;
 IF a<>'detail' THEN RAISE EXCEPTION 'Operação inválida.' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at,q.id),'[]') INTO result FROM (SELECT r.id,r.author_id,r.author_context,r.body,r.created_at FROM public.municipal_communication_replies r WHERE r.document_id=d.id AND r.municipality_id=m ORDER BY r.created_at DESC,r.id DESC LIMIT 50 OFFSET off) q;
 RETURN jsonb_build_object('document',to_jsonb(d),'process',link,'messages',result,'canReply',writable);
END $function$;
CREATE OR REPLACE FUNCTION public.municipal_communication_attachment_v1(m uuid, a text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE p uuid; d public.municipal_ti_documents%rowtype; x public.municipal_communication_attachments%rowtype; info jsonb; aid uuid; sz int; nm text; h text; k text; used bigint;
BEGIN
 p:=public.current_profile_id();
 IF p IS NULL THEN RAISE EXCEPTION 'Autenticação necessária.' USING ERRCODE='42501'; END IF;
 IF a NOT IN ('list','read') AND EXISTS(SELECT 1 FROM public.profiles u WHERE u.id=p AND u.role='profissional_externo') THEN RAISE EXCEPTION 'Anexos de projetos e documentos técnicos devem ser enviados pelo processo próprio.' USING ERRCODE='42501'; END IF;
 info:=public.municipal_communication_thread_v1(m,'detail',jsonb_build_object('id',payload->>'documentId'));
 SELECT * INTO d FROM public.municipal_ti_documents WHERE id=(payload->>'documentId')::uuid AND municipality_id=m FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Documento fora do escopo.' USING ERRCODE='42501'; END IF;
 IF a='list' THEN RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'filename',filename,'sha256',sha256,'size_bytes',size_bytes,'created_at',created_at) ORDER BY created_at,id),'[]') FROM public.municipal_communication_attachments WHERE document_id=d.id AND removed_at IS NULL),'canEdit',d.author_id=p AND d.status='draft' AND d.requested_signer_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.profiles u WHERE u.id=p AND u.role='profissional_externo')); END IF;
 IF a='read' THEN
 SELECT * INTO x FROM public.municipal_communication_attachments WHERE id=(payload->>'attachmentId')::uuid AND document_id=d.id AND municipality_id=m AND removed_at IS NULL;
 IF x.id IS NULL THEN RAISE EXCEPTION 'Anexo indisponível.' USING ERRCODE='42501'; END IF;
 RETURN to_jsonb(x);
 END IF;
 IF d.status<>'draft' OR d.author_id<>p OR d.requested_signer_id IS NOT NULL THEN RAISE EXCEPTION 'Somente o autor pode anexar PDFs ao rascunho.' USING ERRCODE='42501'; END IF;
 PERFORM public.municipal_ti_workspace_v1(m,'doc_context','{"folder":"comunicacoes"}');
 IF a='remove' THEN
 UPDATE public.municipal_communication_attachments SET removed_at=clock_timestamp() WHERE id=(payload->>'attachmentId')::uuid AND document_id=d.id AND municipality_id=m AND removed_at IS NULL;
 RETURN jsonb_build_object('ok',FOUND);
 END IF;
 IF a NOT IN ('authorize_upload','register') THEN RAISE EXCEPTION 'Operação inválida.'; END IF;
 sz:=(payload->>'sizeBytes')::int; nm:=btrim(coalesce(payload->>'filename',''));
 IF sz IS NULL OR sz NOT BETWEEN 6 AND 3000000 OR length(nm) NOT BETWEEN 1 AND 180 OR nm !~* '\.pdf$' OR nm ~ '[[:cntrl:]/\\]' THEN RAISE EXCEPTION 'PDF inválido: máximo de 3 MB por arquivo.'; END IF;
 IF (SELECT count(*) FROM public.municipal_communication_attachments WHERE document_id=d.id AND removed_at IS NULL)>=10 THEN RAISE EXCEPTION 'Limite de 10 anexos por comunicação.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(m::text,7132026));
 PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',sz);
 IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true); END IF;
 IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado pelo servidor.' USING ERRCODE='42501'; END IF;
 aid:=(payload->>'attachmentId')::uuid; h:=payload->>'sha256'; k:=payload->>'objectKey';
 IF aid IS NULL OR h IS NULL OR h !~ '^[a-f0-9]{64}$' OR k IS DISTINCT FROM 'municipalities/'||m::text||'/communication-pdfs/'||d.id::text||'/'||aid::text||'.pdf' THEN RAISE EXCEPTION 'Referência do PDF inválida.'; END IF;
 INSERT INTO public.municipal_communication_attachments(id,document_id,municipality_id,author_id,filename,object_key,sha256,size_bytes) VALUES(aid,d.id,m,p,nm,k,h,sz);
 RETURN jsonb_build_object('ok',true,'id',aid);
END $function$;
COMMIT;
