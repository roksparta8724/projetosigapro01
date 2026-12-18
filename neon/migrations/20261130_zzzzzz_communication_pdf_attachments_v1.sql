CREATE TABLE public.municipal_communication_attachments (
 id uuid PRIMARY KEY, document_id uuid NOT NULL REFERENCES public.municipal_ti_documents(id), municipality_id uuid NOT NULL REFERENCES public.municipalities(id), author_id uuid NOT NULL REFERENCES public.profiles(id), filename text NOT NULL CHECK(length(filename) BETWEEN 1 AND 180), object_key text NOT NULL UNIQUE, sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'), size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 6 AND 3000000), created_at timestamptz NOT NULL DEFAULT clock_timestamp(), removed_at timestamptz
);
CREATE INDEX municipal_communication_attachment_doc_idx ON public.municipal_communication_attachments(document_id,created_at,id);
ALTER TABLE public.municipal_communication_attachments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.municipal_communication_attachments FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION public.municipal_communication_attachment_v1(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $f$
DECLARE p uuid; d public.municipal_ti_documents%rowtype; x public.municipal_communication_attachments%rowtype; info jsonb; aid uuid; sz int; nm text; h text; k text; used bigint;
BEGIN
 p:=public.current_profile_id();
 IF p IS NULL THEN RAISE EXCEPTION 'Autenticação necessária.' USING ERRCODE='42501'; END IF;
 info:=public.municipal_communication_thread_v1(m,'detail',jsonb_build_object('id',payload->>'documentId'));
 SELECT * INTO d FROM public.municipal_ti_documents WHERE id=(payload->>'documentId')::uuid AND municipality_id=m FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Documento fora do escopo.' USING ERRCODE='42501'; END IF;
 IF a='list' THEN RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'filename',filename,'sha256',sha256,'size_bytes',size_bytes,'created_at',created_at) ORDER BY created_at,id),'[]') FROM public.municipal_communication_attachments WHERE document_id=d.id AND removed_at IS NULL),'canEdit',d.author_id=p AND d.status='draft'); END IF;
 IF a='read' THEN
 SELECT * INTO x FROM public.municipal_communication_attachments WHERE id=(payload->>'attachmentId')::uuid AND document_id=d.id AND municipality_id=m AND removed_at IS NULL;
 IF x.id IS NULL THEN RAISE EXCEPTION 'Anexo indisponível.' USING ERRCODE='42501'; END IF;
 RETURN to_jsonb(x);
 END IF;
 IF d.status<>'draft' OR d.author_id<>p THEN RAISE EXCEPTION 'Somente o autor pode anexar PDFs ao rascunho.' USING ERRCODE='42501'; END IF;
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
 SELECT coalesce(sum(size_bytes),0) INTO used FROM public.municipal_communication_attachments WHERE municipality_id=m;
 PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',used+sz);
 IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true); END IF;
 IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado pelo servidor.' USING ERRCODE='42501'; END IF;
 aid:=(payload->>'attachmentId')::uuid; h:=payload->>'sha256'; k:=payload->>'objectKey';
 IF aid IS NULL OR h IS NULL OR h !~ '^[a-f0-9]{64}$' OR k IS DISTINCT FROM 'municipalities/'||m::text||'/communication-pdfs/'||d.id::text||'/'||aid::text||'.pdf' THEN RAISE EXCEPTION 'Referência do PDF inválida.'; END IF;
 INSERT INTO public.municipal_communication_attachments(id,document_id,municipality_id,author_id,filename,object_key,sha256,size_bytes) VALUES(aid,d.id,m,p,nm,k,h,sz);
 RETURN jsonb_build_object('ok',true,'id',aid);
END $f$;
REVOKE ALL ON FUNCTION public.municipal_communication_attachment_v1(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_communication_attachment_v1(uuid,text,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.municipal_ti_workspace_v1(m uuid, a text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE p public.profiles%rowtype; d public.municipal_ti_documents%rowtype; admin boolean; support boolean; ti_member boolean; f text; can_read boolean; can_write boolean; target uuid; ext text; k text; snap jsonb; rows jsonb; off int; parent uuid; previous_grant jsonb; new_grant jsonb; linked_process uuid; recipient_info jsonb;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND deleted_at IS NULL AND account_status='active' AND role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial');
 IF p.id IS NULL THEN RAISE EXCEPTION 'Identidade municipal não autorizada.' USING ERRCODE='42501'; END IF;
 admin:=p.role='prefeitura_admin'; support:=public.municipal_ti_support_v1(m,p.id);
 ti_member:=coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false);
 support:=support AND ti_member;
 f:=coalesce(payload->>'folder',''); off:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));
 IF a='access' THEN RETURN jsonb_build_object('admin',admin,'support',support,'grants',(SELECT coalesce(jsonb_agg(jsonb_build_object('folder',g.folder,'can_edit',g.can_edit)),'[]') FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.profile_id=p.id AND g.active AND support)); END IF;
 IF a='grant_list' THEN
 IF NOT admin THEN RAISE EXCEPTION 'Somente administrador.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('team',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',q.full_name) ORDER BY q.full_name),'[]') FROM public.profiles q WHERE q.municipality_id=m AND public.municipal_ti_support_v1(m,q.id)), 'grants',(SELECT coalesce(jsonb_agg(to_jsonb(g)),'[]') FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.active));
 END IF;
 IF a='grant' THEN
 IF NOT admin OR f NOT IN ('servidores','organograma','historico','comunicacoes') THEN RAISE EXCEPTION 'Delegação inválida.' USING ERRCODE='42501'; END IF;
 target:=(payload->>'profileId')::uuid;
 IF NOT public.municipal_ti_support_v1(m,target) THEN RAISE EXCEPTION 'Servidor TI não autorizado.'; END IF;
 SELECT jsonb_build_object('active',g.active,'can_edit',g.can_edit) INTO previous_grant FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.profile_id=target AND g.folder=f;
 INSERT INTO public.municipal_ti_folder_grants VALUES(m,target,f,coalesce((payload->>'edit')::boolean,false) AND f<>'historico',coalesce((payload->>'active')::boolean,false),p.id,now()) ON CONFLICT(municipality_id,profile_id,folder) DO UPDATE SET can_edit=excluded.can_edit,active=excluded.active,granted_by=p.id,updated_at=now();
 SELECT jsonb_build_object('active',g.active,'can_edit',g.can_edit) INTO new_grant FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.profile_id=target AND g.folder=f;
 PERFORM public.municipal_ti_log_v1(m,'permissoes','delegacao',target::text,jsonb_build_object('folder',f,'antes',previous_grant,'depois',new_grant));RETURN jsonb_build_object('ok',true);
 END IF;
 SELECT admin OR (support AND coalesce(bool_or(g.active),false)),admin OR (support AND coalesce(bool_or(g.active AND g.can_edit),false)) INTO can_read,can_write FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.profile_id=p.id AND g.folder=f;
 IF a='list' THEN
 IF NOT can_read THEN RAISE EXCEPTION 'Pasta não autorizada.' USING ERRCODE='42501'; END IF;
 IF f='servidores' THEN SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT u.id,u.full_name,u.email,u.phone,u.role,u.department_id,u.account_status,dp.name AS department_name FROM public.profiles u LEFT JOIN public.departments dp ON dp.id=u.department_id AND dp.municipality_id=m WHERE u.municipality_id=m AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') AND u.deleted_at IS NULL ORDER BY u.full_name,u.id LIMIT 30 OFFSET off) q;
 ELSIF f='organograma' THEN SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT u.id,u.name,u.code,u.description,u.email,u.phone,u.parent_department_id,u.is_active,parent.name AS parent_name FROM public.departments u LEFT JOIN public.departments parent ON parent.id=u.parent_department_id AND parent.municipality_id=m WHERE u.municipality_id=m ORDER BY u.sort_order,u.name,u.id LIMIT 30 OFFSET off) q;
 ELSIF f='historico' THEN SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT id,actor_name,actor_id,actor_role,folder,action,record_id,changes,created_at FROM public.municipal_ti_history WHERE municipality_id=m ORDER BY id DESC LIMIT 30 OFFSET off) q;
 ELSE RAISE EXCEPTION 'Pasta inválida.'; END IF;
 RETURN jsonb_build_object('rows',rows,'canEdit',can_write);
 END IF;
 IF a IN ('update_contact','update_record') THEN
 IF NOT can_write OR f NOT IN ('servidores','organograma') THEN RAISE EXCEPTION 'Edição não autorizada.' USING ERRCODE='42501'; END IF;
 target:=(payload->>'id')::uuid; IF length(coalesce(payload->>'phone',''))>40 THEN RAISE EXCEPTION 'Telefone inválido.'; END IF;
 IF f='servidores' THEN
  IF a='update_record' AND (length(btrim(coalesce(payload->>'fullName',''))) NOT BETWEEN 5 AND 160) THEN RAISE EXCEPTION 'Nome completo inválido.'; END IF;
  UPDATE public.profiles SET phone=nullif(btrim(payload->>'phone'),''),full_name=CASE WHEN a='update_record' THEN btrim(payload->>'fullName') ELSE full_name END
  WHERE id=target AND municipality_id=m AND role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') AND deleted_at IS NULL AND (admin OR role NOT IN ('prefeitura_admin','prefeitura_supervisor','master_admin','master_ops','admin_master'));
 ELSE
  IF length(coalesce(payload->>'description',''))>2000 OR length(coalesce(payload->>'email',''))>254 OR (nullif(btrim(payload->>'email'),'') IS NOT NULL AND btrim(payload->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') THEN RAISE EXCEPTION 'Contato ou descrição da unidade inválidos.'; END IF;
  UPDATE public.departments SET phone=nullif(btrim(payload->>'phone'),''),description=CASE WHEN a='update_record' THEN nullif(btrim(payload->>'description'),'') ELSE description END,email=CASE WHEN a='update_record' THEN nullif(btrim(payload->>'email'),'') ELSE email END
  WHERE id=target AND municipality_id=m AND is_active;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Registro não autorizado ou inexistente.'; END IF;
 RETURN jsonb_build_object('ok',true);
 END IF;
 IF ti_member AND NOT admin AND a IN ('doc_list','doc_detail','recipients','doc_create','doc_sign','doc_receive','doc_deliver') AND (f<>'comunicacoes' OR NOT can_read) THEN RAISE EXCEPTION 'Pasta de comunicações não autorizada.' USING ERRCODE='42501'; END IF;
 IF ti_member AND NOT admin AND a IN ('recipients','doc_create','doc_sign','doc_receive','doc_deliver') AND NOT can_write THEN RAISE EXCEPTION 'Pasta de comunicações somente para consulta.' USING ERRCODE='42501'; END IF;
 IF a='doc_context' THEN
 IF ti_member AND NOT admin AND (f<>'comunicacoes' OR NOT can_write) THEN RAISE EXCEPTION 'Redação não autorizada.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('author',private.municipal_communication_identity_v1(m,p.id));
 END IF;
 IF a='doc_processes' THEN
 IF ti_member AND NOT admin AND (f<>'comunicacoes' OR NOT can_write) THEN RAISE EXCEPTION 'Redação não autorizada.' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT pr.id,pr.protocol_number AS protocol,pr.title FROM public.processes pr WHERE pr.municipality_id=m AND pr.officialized_at IS NOT NULL AND public.has_process_access(pr.id) AND position(lower(left(coalesce(payload->>'search',''),100)) IN lower(concat_ws(' ',pr.protocol_number,pr.title)))>0 ORDER BY pr.created_at DESC,pr.id LIMIT 30) q;
 RETURN jsonb_build_object('rows',rows);
 END IF;
 IF a='doc_professionals' THEN
 IF ti_member AND NOT admin AND (f<>'comunicacoes' OR NOT can_write) THEN RAISE EXCEPTION 'Redação não autorizada.' USING ERRCODE='42501'; END IF;
 linked_process:=nullif(payload->>'processId','')::uuid;
 IF linked_process IS NULL OR NOT public.has_process_access(linked_process) THEN RAISE EXCEPTION 'Processo não autorizado.' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT u.id,u.full_name,u.full_name AS name,'Profissional externo' AS title,'Responsável vinculado ao projeto' AS organogram FROM public.profiles u WHERE private.communication_professional_for_process_v1(m,linked_process,u.id) ORDER BY u.full_name,u.id LIMIT 50) q;
 RETURN jsonb_build_object('rows',rows);
 END IF;
 IF a='doc_list' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT id,number,kind,subject,status,author_name,author_id,recipient_id,external_recipient,created_at,author_context,recipient_context,process_id FROM public.municipal_ti_documents WHERE municipality_id=m AND (author_id=p.id OR (recipient_id=p.id AND status<>'draft')) ORDER BY created_at DESC,id LIMIT 30 OFFSET off) q;
 RETURN jsonb_build_object('rows',rows,'compose',NOT ti_member OR admin OR (f='comunicacoes' AND can_write));
 END IF;
 IF a='recipients' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT u.id,u.full_name,u.department_id,ctx->>'title' AS title,ctx->>'organogram' AS organogram,ctx->>'name' AS name FROM public.profiles u CROSS JOIN LATERAL (SELECT private.municipal_communication_identity_v1(m,u.id) AS ctx) s WHERE u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') AND u.id<>p.id AND position(translate(lower(left(coalesce(payload->>'search',''),100)),'áàâãéêíóôõúüç','aaaaeeiooouuc') IN translate(lower(concat_ws(' ',u.full_name,ctx->>'organogram',ctx->>'title')),'áàâãéêíóôõúüç','aaaaeeiooouuc'))>0 ORDER BY u.full_name,u.id LIMIT 30) q;
 RETURN jsonb_build_object('rows',rows);
 END IF;
 IF a='doc_create' THEN
 IF ti_member AND NOT admin AND (f<>'comunicacoes' OR NOT can_write) THEN RAISE EXCEPTION 'Redação não autorizada.' USING ERRCODE='42501'; END IF;
 k:=payload->>'kind';target:=nullif(payload->>'recipientId','')::uuid;ext:=nullif(btrim(payload->>'externalRecipient'),'');parent:=nullif(payload->>'parentId','')::uuid;linked_process:=nullif(payload->>'processId','')::uuid;
 IF linked_process IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.processes pr WHERE pr.id=linked_process AND pr.municipality_id=m AND pr.officialized_at IS NOT NULL AND public.has_process_access(pr.id)) THEN RAISE EXCEPTION 'Processo fora do escopo.' USING ERRCODE='42501'; END IF;
 IF (target IS NULL)=(ext IS NULL) OR length(coalesce(ext,''))>300 OR (ext IS NOT NULL AND k<>'oficio') THEN RAISE EXCEPTION 'Informe destinatário interno ou externo (ofício).'; END IF;
 IF target IS NOT NULL THEN
 IF EXISTS(SELECT 1 FROM public.profiles u WHERE u.id=target AND u.id<>p.id AND u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial')) THEN
 recipient_info:=private.municipal_communication_identity_v1(m,target);
 IF linked_process IS NOT NULL AND EXISTS(SELECT 1 FROM public.profiles u WHERE u.id=target AND u.role<>'prefeitura_admin' AND public.is_municipal_ti_department_v1(m,u.department_id)) THEN RAISE EXCEPTION 'Destinatário não possui acesso ao processo.' USING ERRCODE='42501'; END IF;
 ELSIF k='oficio' AND private.communication_professional_for_process_v1(m,linked_process,target) THEN
 SELECT jsonb_build_object('id',u.id,'name',u.full_name,'title','Profissional externo','organogram','Responsável vinculado ao projeto') INTO recipient_info FROM public.profiles u WHERE u.id=target;
 ELSE RAISE EXCEPTION 'Destinatário inválido ou não vinculado ao processo.' USING ERRCODE='42501'; END IF;
 END IF;
 IF parent IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.municipal_ti_documents WHERE id=parent AND municipality_id=m AND status<>'draft' AND (author_id=p.id OR recipient_id=p.id)) THEN RAISE EXCEPTION 'Documento de referência fora do escopo.'; END IF;
 INSERT INTO public.municipal_ti_documents(municipality_id,author_id,author_name,kind,subject,body,recipient_id,external_recipient,parent_id,author_context,recipient_context,process_id) VALUES(m,p.id,coalesce(p.full_name,''),k,btrim(payload->>'subject'),btrim(payload->>'body'),target,ext,parent,private.municipal_communication_identity_v1(m,p.id),recipient_info,linked_process) RETURNING * INTO d;
 PERFORM public.municipal_ti_log_v1(m,'comunicacoes','rascunho',d.id::text,jsonb_build_object('kind',k)); RETURN jsonb_build_object('document',to_jsonb(d));
 END IF;
 SELECT * INTO d FROM public.municipal_ti_documents WHERE id=(payload->>'id')::uuid AND municipality_id=m AND (author_id=p.id OR (recipient_id=p.id AND status<>'draft')) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Documento fora do escopo.' USING ERRCODE='42501'; END IF;
 IF a='doc_detail' THEN RETURN jsonb_build_object('document',to_jsonb(d),'events',(SELECT coalesce(jsonb_agg(jsonb_build_object('actor_name',h.actor_name,'action',h.action,'created_at',h.created_at) ORDER BY h.id),'[]') FROM public.municipal_ti_history h WHERE h.municipality_id=m AND h.folder='comunicacoes' AND h.record_id=d.id::text)); END IF;
 IF a='doc_sign' AND d.author_id=p.id AND d.status='draft' AND payload->>'consent'='true' THEN
 IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' OR coalesce(payload->>'reauthEpoch','') !~ '^[0-9]{10}$' THEN RAISE EXCEPTION 'Confirme sua senha pelo serviço seguro de assinatura.' USING ERRCODE='42501'; END IF;
 IF abs(extract(epoch FROM clock_timestamp())-(payload->>'reauthEpoch')::bigint)>120 OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject() THEN RAISE EXCEPTION 'Confirmação de identidade expirada ou divergente.' USING ERRCODE='42501'; END IF;
 IF ti_member AND NOT admin AND (f<>'comunicacoes' OR NOT can_write) THEN RAISE EXCEPTION 'Assinatura não autorizada.' USING ERRCODE='42501'; END IF;
 IF d.process_id IS NOT NULL AND NOT public.has_process_access(d.process_id) THEN RAISE EXCEPTION 'Acesso ao processo revogado.' USING ERRCODE='42501'; END IF;
 IF d.recipient_context->>'title'='Profissional externo' AND NOT private.communication_professional_for_process_v1(m,d.process_id,d.recipient_id) THEN RAISE EXCEPTION 'Vínculo do profissional revogado.' USING ERRCODE='42501'; END IF;
 snap:=jsonb_build_object('id',d.id,'number',d.number,'municipality',m,'kind',d.kind,'author',p.id,'authorName',d.author_name,'subject',d.subject,'body',d.body,'recipient',d.recipient_id,'externalRecipient',d.external_recipient,'parent',d.parent_id,'signedAt',clock_timestamp(),'authorContext',coalesce(d.author_context,private.municipal_communication_identity_v1(m,p.id)),'recipientContext',coalesce(d.recipient_context,private.municipal_communication_identity_v1(m,d.recipient_id)),'signerContext',private.municipal_communication_identity_v1(m,p.id),'authentication','password_reauth','processId',d.process_id,'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'filename',x.filename,'sha256',x.sha256,'sizeBytes',x.size_bytes) ORDER BY x.created_at,x.id),'[]') FROM public.municipal_communication_attachments x WHERE x.document_id=d.id AND x.removed_at IS NULL));
 UPDATE public.municipal_ti_documents SET status=CASE WHEN d.recipient_id IS NULL THEN 'issued' ELSE 'sent' END,author_context=coalesce(d.author_context,private.municipal_communication_identity_v1(m,p.id)),recipient_context=coalesce(d.recipient_context,private.municipal_communication_identity_v1(m,d.recipient_id)),signed_snapshot=snap,signed_at=(snap->>'signedAt')::timestamptz,signature_sha256=encode(sha256(convert_to(snap::text,'UTF8')),'hex') WHERE id=d.id RETURNING * INTO d;
 ELSIF a='doc_receive' AND d.recipient_id=p.id AND d.status='sent' THEN UPDATE public.municipal_ti_documents SET status='received' WHERE id=d.id RETURNING * INTO d;
 ELSIF a='doc_deliver' AND (admin OR NOT ti_member OR (f='comunicacoes' AND can_write)) AND d.author_id=p.id AND d.status='issued' AND length(btrim(coalesce(payload->>'reference',''))) BETWEEN 5 AND 500 THEN UPDATE public.municipal_ti_documents SET status='delivered',delivery_reference=btrim(payload->>'reference') WHERE id=d.id RETURNING * INTO d;
 ELSE RAISE EXCEPTION 'Ação documental não autorizada ou etapa inválida.' USING ERRCODE='42501'; END IF;
 PERFORM public.municipal_ti_log_v1(m,'comunicacoes',a,d.id::text,jsonb_build_object('status',d.status));RETURN jsonb_build_object('document',to_jsonb(d));
END $function$;
