BEGIN;
ALTER TABLE private.municipal_communication_forwards_v36 ADD COLUMN IF NOT EXISTS delivery_kind text NOT NULL DEFAULT 'to' CHECK(delivery_kind IN ('to','cc'));
ALTER TABLE private.municipal_communication_forwards_v36 ADD COLUMN IF NOT EXISTS due_on date;
CREATE TABLE IF NOT EXISTS private.municipal_communication_unit_archive_v39(municipality_id uuid NOT NULL REFERENCES public.municipalities(id),document_id uuid NOT NULL REFERENCES public.municipal_ti_documents(id),department_id uuid NOT NULL REFERENCES public.departments(id),actor_id uuid NOT NULL REFERENCES public.profiles(id),archived_at timestamptz,PRIMARY KEY(municipality_id,document_id,department_id));
ALTER TABLE private.municipal_communication_unit_archive_v39 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.municipal_communication_unit_archive_v39 FROM PUBLIC;
CREATE OR REPLACE FUNCTION private.communication_forward_operational_v39(m uuid,d uuid,p uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog','private' AS $$ SELECT EXISTS(SELECT 1 FROM private.municipal_communication_forwards_v36 f WHERE f.municipality_id=m AND f.document_id=d AND f.recipient_id=p AND f.delivery_kind='to') $$;
REVOKE ALL ON FUNCTION private.communication_forward_operational_v39(uuid,uuid,uuid) FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.municipal_ti_workspace_v1(m uuid, a text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE p public.profiles%rowtype; d public.municipal_ti_documents%rowtype; admin boolean; support boolean; ti_member boolean; f text; can_read boolean; can_write boolean; target uuid; ext text; k text; snap jsonb; rows jsonb; off int; parent uuid; previous_grant jsonb; new_grant jsonb; linked_process uuid; recipient_info jsonb; client_key uuid; query_text text; total_rows bigint; cfg jsonb; previous_cfg jsonb; model_code text; incident public.municipal_ti_incidents%rowtype; incident_key uuid; incident_status text; incident_priority text; incident_kind text; incident_title text; incident_note text; optional_payment_events jsonb:='[]'::jsonb; unit_id uuid; unit_name text; cc_id uuid; cc_ids jsonb; due_date date; delivery_mode text; forward_result jsonb; sent_count int; forward_replayed boolean;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND deleted_at IS NULL AND account_status='active' AND role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial');
 IF p.id IS NULL THEN RAISE EXCEPTION 'Identidade municipal não autorizada.' USING ERRCODE='42501'; END IF;
 SELECT u.id,u.name INTO unit_id,unit_name FROM public.departments u WHERE u.id=p.department_id AND u.municipality_id=m AND u.is_active;
 admin:=p.role='prefeitura_admin'; support:=public.municipal_ti_support_v1(m,p.id);
 ti_member:=coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false);
 support:=support AND ti_member;
 f:=coalesce(payload->>'folder',''); off:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));
 IF a='access' THEN RETURN jsonb_build_object('admin',admin,'support',support,'sectorCode',public.municipal_ti_active_sector_v1(m,p.id),'grants',(SELECT coalesce(jsonb_agg(jsonb_build_object('folder',g.folder,'can_edit',g.can_edit)),'[]') FROM public.municipal_ti_effective_grants_v1(m,p.id) g WHERE support)); END IF;
 IF a='grant_list' THEN
 IF NOT admin THEN RAISE EXCEPTION 'Somente administrador.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('team',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',q.full_name) ORDER BY q.full_name),'[]') FROM public.profiles q WHERE q.municipality_id=m AND public.municipal_ti_support_v1(m,q.id)), 'grants',(SELECT coalesce(jsonb_agg(to_jsonb(g)),'[]') FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.active));
 END IF;
 IF a='grant_preset' THEN
 IF NOT admin THEN RAISE EXCEPTION 'Somente administrador.' USING ERRCODE='42501'; END IF;
 target:=(payload->>'profileId')::uuid;model_code:=payload->>'model';
 IF model_code NOT IN ('TI-INF','TI-SIS','TI-ACE','TI') OR model_code IS NULL OR NOT public.municipal_ti_support_v1(m,target) THEN RAISE EXCEPTION 'Modelo ou servidor inválido.' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.municipal_it_delegations WHERE municipality_id=m AND profile_id=target AND active FOR UPDATE;
 FOR f IN SELECT unnest(ARRAY['servidores','organograma','historico','comunicacoes','diagnostico_integracoes','contatos_institucionais','identidade_visual','incidentes_tecnicos']) LOOP
 SELECT jsonb_build_object('active',g.active,'can_edit',g.can_edit) INTO previous_grant FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.profile_id=target AND g.folder=f;
 SELECT true,v.can_edit INTO can_read,can_write FROM public.municipal_ti_sector_defaults_v1(model_code) v WHERE v.folder=f;
 INSERT INTO public.municipal_ti_folder_grants VALUES(m,target,f,coalesce(can_write,false),coalesce(can_read,false),p.id,now()) ON CONFLICT(municipality_id,profile_id,folder) DO UPDATE SET can_edit=excluded.can_edit,active=excluded.active,granted_by=p.id,updated_at=now();
 new_grant:=jsonb_build_object('active',coalesce(can_read,false),'can_edit',coalesce(can_write,false));
 IF previous_grant IS DISTINCT FROM new_grant THEN PERFORM public.municipal_ti_log_v1(m,'permissoes','delegacao',target::text,jsonb_build_object('folder',f,'antes',previous_grant,'depois',new_grant)); END IF;
 END LOOP;
 RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='grant' THEN
 IF NOT admin OR f NOT IN ('servidores','organograma','historico','comunicacoes','diagnostico_integracoes','contatos_institucionais','identidade_visual','incidentes_tecnicos') THEN RAISE EXCEPTION 'Delegação inválida.' USING ERRCODE='42501'; END IF;
 target:=(payload->>'profileId')::uuid;
 IF NOT public.municipal_ti_support_v1(m,target) THEN RAISE EXCEPTION 'Servidor TI não autorizado.'; END IF;
 SELECT jsonb_build_object('active',g.active,'can_edit',g.can_edit) INTO previous_grant FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.profile_id=target AND g.folder=f;
 INSERT INTO public.municipal_ti_folder_grants VALUES(m,target,f,coalesce((payload->>'edit')::boolean,false) AND f NOT IN ('historico','diagnostico_integracoes'),coalesce((payload->>'active')::boolean,false),p.id,now()) ON CONFLICT(municipality_id,profile_id,folder) DO UPDATE SET can_edit=excluded.can_edit,active=excluded.active,granted_by=p.id,updated_at=now();
 SELECT jsonb_build_object('active',g.active,'can_edit',g.can_edit) INTO new_grant FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.profile_id=target AND g.folder=f;
 PERFORM public.municipal_ti_log_v1(m,'permissoes','delegacao',target::text,jsonb_build_object('folder',f,'antes',previous_grant,'depois',new_grant));RETURN jsonb_build_object('ok',true);
 END IF;
 SELECT admin OR (support AND count(*)>0),admin OR (support AND coalesce(bool_or(g.can_edit),false)) INTO can_read,can_write FROM public.municipal_ti_effective_grants_v1(m,p.id) g WHERE g.folder=f;
 IF a='infra_snapshot' THEN
 IF f<>'diagnostico_integracoes' OR NOT can_read THEN RAISE EXCEPTION 'Diagnóstico não autorizado.' USING ERRCODE='42501'; END IF;
 IF to_regclass('public.mp_webhook_order_events_v1') IS NOT NULL THEN
 EXECUTE $optional$SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.status),'[]'::jsonb) FROM (SELECT 'payment'::text source,coalesce(reconciliation_status,'unknown') status,count(*) count,max(last_received_at) latest_at FROM public.mp_webhook_order_events_v1 WHERE municipality_id=$1 AND last_received_at>=now()-interval '7 days' GROUP BY reconciliation_status) q$optional$ INTO optional_payment_events USING m;
 END IF;
 RETURN jsonb_build_object('observedAt',clock_timestamp(),
 'storage',(SELECT coalesce(jsonb_agg(jsonb_build_object('provider',provider,'status',status,'last_test_status',last_test_status,'last_tested_at',last_tested_at,'updated_at',updated_at)),'[]'::jsonb) FROM public.municipal_storage_connections WHERE municipality_id=m),
 'payments',(SELECT coalesce(jsonb_agg(jsonb_build_object('provider',provider,'environment',environment,'status',status,'last_test_status',last_test_status,'last_tested_at',last_tested_at,'updated_at',updated_at)),'[]'::jsonb) FROM public.municipal_payment_provider_connections WHERE municipality_id=m),
 'documents',(SELECT jsonb_build_object('count',count(*),'knownBytes',coalesce(sum(file_size_bytes) FILTER(WHERE file_size_bytes>=0),0),'unknownSize',count(*) FILTER(WHERE file_size_bytes IS NULL OR file_size_bytes<0),'recentCount',count(*) FILTER(WHERE created_at>=now()-interval '7 days'),'latestAt',max(created_at)) FROM public.process_documents WHERE municipality_id=m),
 'events',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.source,q.status),'[]'::jsonb) FROM (
 SELECT 'collection'::text source,coalesce(processing_status,'unknown') status,count(*) count,max(received_at) latest_at FROM public.municipal_collection_webhook_events WHERE municipality_id=m AND received_at>=now()-interval '7 days' GROUP BY processing_status

 UNION ALL SELECT 'sync',coalesce(status,'unknown'),count(*),max(created_at) FROM public.integration_sync_runs WHERE tenant_id=m AND created_at>=now()-interval '7 days' GROUP BY status
 ) q)||optional_payment_events,'paymentEventSourceAvailable',to_regclass('public.mp_webhook_order_events_v1') IS NOT NULL);
 END IF;
 IF a IN ('incident_list','incident_create','incident_transition') THEN
 IF f<>'incidentes_tecnicos' OR NOT can_read THEN RAISE EXCEPTION 'Incidentes não autorizados.' USING ERRCODE='42501'; END IF;
 IF a='incident_list' THEN
 RETURN jsonb_build_object('canEdit',can_write,'total',(SELECT count(*) FROM public.municipal_ti_incidents WHERE municipality_id=m),'counts',(SELECT jsonb_build_object('open',count(*) FILTER(WHERE status='open'),'in_progress',count(*) FILTER(WHERE status='in_progress'),'resolved',count(*) FILTER(WHERE status='resolved')) FROM public.municipal_ti_incidents WHERE municipality_id=m),
 'rows',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]'::jsonb) FROM (SELECT i.id,i.title,i.category,i.priority,i.description,i.status,i.resolution,i.revision,i.created_at,i.updated_at,i.resolved_at,creator.full_name AS creator,assignee.full_name AS assignee FROM public.municipal_ti_incidents i JOIN public.profiles creator ON creator.id=i.created_by AND creator.municipality_id=m LEFT JOIN public.profiles assignee ON assignee.id=i.assigned_to AND assignee.municipality_id=m WHERE i.municipality_id=m ORDER BY i.created_at DESC,i.id LIMIT 30 OFFSET off)q));
 END IF;
 IF NOT can_write THEN RAISE EXCEPTION 'Incidentes somente para consulta.' USING ERRCODE='42501'; END IF;
 incident_key:=(payload->>'id')::uuid;
 IF incident_key IS NULL THEN RAISE EXCEPTION 'Identificador obrigatório.'; END IF;
 IF a='incident_create' THEN
 incident_title:=btrim(coalesce(payload->>'title',''));incident_note:=btrim(coalesce(payload->>'description',''));incident_priority:=payload->>'priority';incident_kind:=payload->>'category';
 IF char_length(incident_title) NOT BETWEEN 5 AND 140 OR char_length(incident_note) NOT BETWEEN 10 AND 2000 OR incident_priority IS NULL OR incident_priority NOT IN ('low','normal','high','critical') OR incident_kind IS NULL OR incident_kind NOT IN ('integration','storage','network','security','other') THEN RAISE EXCEPTION 'Preencha título, descrição, categoria e prioridade válidos.'; END IF;
 INSERT INTO public.municipal_ti_incidents(id,municipality_id,created_by,title,category,priority,description) VALUES(incident_key,m,p.id,incident_title,incident_kind,incident_priority,incident_note) ON CONFLICT(id) DO NOTHING RETURNING * INTO incident;
 IF NOT FOUND THEN
 SELECT * INTO incident FROM public.municipal_ti_incidents WHERE id=incident_key AND municipality_id=m AND created_by=p.id AND title=incident_title AND category=incident_kind AND priority=incident_priority AND description=incident_note;
 IF NOT FOUND THEN RAISE EXCEPTION 'Solicitação não confirmada.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('ok',true,'id',incident.id);
 END IF;
 PERFORM public.municipal_ti_log_v1(m,f,'incident_created',incident.id::text,jsonb_build_object('title',incident.title,'priority',incident.priority,'status',incident.status));
 ELSE
 SELECT * INTO incident FROM public.municipal_ti_incidents WHERE id=incident_key AND municipality_id=m FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Incidente não localizado.' USING ERRCODE='42501'; END IF;
 IF (payload->>'revision')::integer IS DISTINCT FROM incident.revision THEN RAISE EXCEPTION 'O incidente foi atualizado. Recarregue antes de continuar.'; END IF;
 incident_status:=payload->>'status';incident_note:=btrim(coalesce(payload->>'resolution',''));
 IF NOT coalesce((incident.status='open' AND incident_status='in_progress') OR (incident.status='in_progress' AND incident_status='resolved') OR (incident.status='resolved' AND incident_status='open'),false) THEN RAISE EXCEPTION 'Transição inválida.'; END IF;
 IF incident_status='resolved' AND char_length(incident_note) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'Descreva a solução com pelo menos 10 caracteres.'; END IF;
 UPDATE public.municipal_ti_incidents SET status=incident_status,assigned_to=CASE WHEN incident_status='in_progress' THEN p.id WHEN incident_status='open' THEN NULL ELSE assigned_to END,resolution=CASE WHEN incident_status='resolved' THEN incident_note ELSE NULL END,resolved_at=CASE WHEN incident_status='resolved' THEN clock_timestamp() ELSE NULL END,revision=revision+1,updated_at=clock_timestamp() WHERE id=incident_key AND municipality_id=m;
 PERFORM public.municipal_ti_log_v1(m,f,'incident_transition',incident.id::text,jsonb_build_object('title',incident.title,'antes',incident.status,'depois',incident_status));
 END IF;
 RETURN jsonb_build_object('ok',true,'id',incident_key);
 END IF;
 IF a IN ('config_read','config_write') THEN
 IF NOT can_read OR f NOT IN ('diagnostico_integracoes','contatos_institucionais','identidade_visual') THEN RAISE EXCEPTION 'Configuração não autorizada.' USING ERRCODE='42501'; END IF;
 IF a='config_write' AND (NOT can_write OR f='diagnostico_integracoes') THEN RAISE EXCEPTION 'Configuração somente para consulta.' USING ERRCODE='42501'; END IF;
 IF f='diagnostico_integracoes' THEN
 RETURN jsonb_build_object('canEdit',false,'storage',(SELECT coalesce(jsonb_agg(jsonb_build_object('provider',provider,'status',status,'last_test_status',last_test_status,'updated_at',updated_at)),'[]') FROM public.municipal_storage_connections WHERE municipality_id=m),'payments',(SELECT coalesce(jsonb_agg(jsonb_build_object('provider',provider,'environment',environment,'status',status,'last_test_status',last_test_status,'updated_at',updated_at)),'[]') FROM public.municipal_payment_provider_connections WHERE municipality_id=m));
 ELSIF f='contatos_institucionais' THEN
 IF a='config_write' THEN
 cfg:=payload->'values';IF jsonb_typeof(cfg) IS DISTINCT FROM 'object' OR (cfg-ARRAY['email','phone','site'])<>'{}'::jsonb OR NOT (cfg ?& ARRAY['email','phone','site']) OR length(coalesce(cfg->>'email',''))>254 OR length(coalesce(cfg->>'phone',''))>40 OR length(coalesce(cfg->>'site',''))>254 OR (coalesce(cfg->>'email','')<>'' AND cfg->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') OR (coalesce(cfg->>'site','')<>'' AND cfg->>'site' !~ '^https?://[^[:space:]]+$') THEN RAISE EXCEPTION 'Campos de contato inválidos.'; END IF;
 PERFORM 1 FROM public.municipalities WHERE id=m FOR UPDATE;
 PERFORM 1 FROM public.municipality_settings WHERE municipality_id=m FOR UPDATE;
 SELECT jsonb_build_object('email',u.email,'phone',u.phone,'site',s.general_settings->>'site') INTO previous_cfg FROM public.municipalities u LEFT JOIN public.municipality_settings s ON s.municipality_id=u.id WHERE u.id=m;
 UPDATE public.municipalities SET email=nullif(btrim(cfg->>'email'),''),phone=nullif(btrim(cfg->>'phone'),''),contact_email=nullif(btrim(cfg->>'email'),''),contact_phone=nullif(btrim(cfg->>'phone'),''),updated_at=now() WHERE id=m;
 UPDATE public.municipality_settings SET general_settings=coalesce(general_settings,'{}'::jsonb)||jsonb_build_object('site',nullif(btrim(cfg->>'site'),'')),updated_at=now() WHERE municipality_id=m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Cadastro municipal de configurações inexistente.'; END IF;
 END IF;
 SELECT jsonb_build_object('email',u.email,'phone',u.phone,'site',s.general_settings->>'site') INTO cfg FROM public.municipalities u LEFT JOIN public.municipality_settings s ON s.municipality_id=u.id WHERE u.id=m;
 ELSE
 IF a='config_write' THEN
 cfg:=payload->'values';IF jsonb_typeof(cfg) IS DISTINCT FROM 'object' OR (cfg-ARRAY['primary_color','secondary_color','accent_color'])<>'{}'::jsonb OR NOT (cfg ?& ARRAY['primary_color','secondary_color','accent_color']) OR EXISTS(SELECT 1 FROM jsonb_each_text(cfg) e WHERE e.value IS NULL OR e.value !~ '^#[0-9A-Fa-f]{6}$') THEN RAISE EXCEPTION 'Paleta inválida.'; END IF;
 SELECT jsonb_build_object('primary_color',primary_color,'secondary_color',secondary_color,'accent_color',accent_color) INTO previous_cfg FROM public.municipality_branding WHERE municipality_id=m FOR UPDATE;
 UPDATE public.municipality_branding SET primary_color=cfg->>'primary_color',secondary_color=cfg->>'secondary_color',accent_color=cfg->>'accent_color',updated_at=now() WHERE municipality_id=m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Identidade institucional ainda não configurada pelo administrador.'; END IF;
 END IF;
 SELECT jsonb_build_object('primary_color',primary_color,'secondary_color',secondary_color,'accent_color',accent_color) INTO cfg FROM public.municipality_branding WHERE municipality_id=m;
 END IF;
 IF cfg IS NULL THEN RAISE EXCEPTION 'Cadastro oficial não localizado.'; END IF;
 IF a='config_write' AND previous_cfg IS DISTINCT FROM cfg THEN PERFORM public.municipal_ti_log_v1(m,f,'config_update',m::text,jsonb_build_object('antes',previous_cfg,'depois',cfg)); END IF;
 RETURN jsonb_build_object('canEdit',can_write,'values',cfg);
 END IF;
IF a='list' THEN
 query_text:=lower(left(btrim(coalesce(payload->>'search','')),120));
 IF NOT can_read THEN RAISE EXCEPTION 'Pasta não autorizada.' USING ERRCODE='42501'; END IF;
 IF f='servidores' THEN
 SELECT count(*) INTO total_rows FROM public.profiles u LEFT JOIN public.departments dp ON dp.id=u.department_id AND dp.municipality_id=m WHERE u.municipality_id=m AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') AND u.deleted_at IS NULL AND (query_text='' OR position(query_text IN lower(concat_ws(' ',u.full_name,u.email,dp.name)))>0);
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT u.id,u.full_name,u.email,u.phone,u.role,u.department_id,u.account_status,dp.name AS department_name FROM public.profiles u LEFT JOIN public.departments dp ON dp.id=u.department_id AND dp.municipality_id=m WHERE u.municipality_id=m AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') AND u.deleted_at IS NULL AND (query_text='' OR position(query_text IN lower(concat_ws(' ',u.full_name,u.email,dp.name)))>0) ORDER BY u.full_name,u.id LIMIT 30 OFFSET off) q;
 ELSIF f='organograma' THEN
 SELECT count(*) INTO total_rows FROM public.departments u WHERE u.municipality_id=m AND (query_text='' OR position(query_text IN lower(concat_ws(' ',u.name,u.code,u.description)))>0);
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT u.id,u.name,u.code,u.description,u.email,u.phone,u.parent_department_id,u.is_active,parent.name AS parent_name FROM public.departments u LEFT JOIN public.departments parent ON parent.id=u.parent_department_id AND parent.municipality_id=m WHERE u.municipality_id=m AND (query_text='' OR position(query_text IN lower(concat_ws(' ',u.name,u.code,u.description)))>0) ORDER BY u.sort_order,u.name,u.id LIMIT 30 OFFSET off) q;
 ELSIF f='historico' THEN SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT id,actor_name,actor_id,actor_role,folder,action,record_id,changes,created_at FROM public.municipal_ti_history WHERE municipality_id=m ORDER BY id DESC LIMIT 30 OFFSET off) q;
 ELSE RAISE EXCEPTION 'Pasta inválida.'; END IF;
 RETURN jsonb_build_object('rows',rows,'canEdit',can_write,'total',total_rows);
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
 IF ti_member AND NOT admin AND a IN ('doc_list','doc_detail','recipients','doc_create','doc_forward','doc_forward_batch','doc_ack_forward','doc_archive','doc_unarchive','doc_sign','doc_receive','doc_deliver','doc_request_signature','doc_cancel_signature') AND (f<>'comunicacoes' OR NOT can_read) THEN RAISE EXCEPTION 'Pasta de comunicações não autorizada.' USING ERRCODE='42501'; END IF;
 IF ti_member AND NOT admin AND a IN ('recipients','doc_create','doc_forward','doc_forward_batch','doc_ack_forward','doc_archive','doc_unarchive','doc_sign','doc_receive','doc_deliver','doc_request_signature','doc_cancel_signature') AND NOT can_write THEN RAISE EXCEPTION 'Pasta de comunicações somente para consulta.' USING ERRCODE='42501'; END IF;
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
 IF coalesce(payload->>'box','legacy') NOT IN ('legacy','all','in','out','draft','sign','archive') THEN RAISE EXCEPTION 'Caixa inválida.'; END IF;
 WITH eligible AS (
 SELECT t.id,t.number,t.kind,t.subject,t.status,t.author_name,t.author_id,t.recipient_id,t.external_recipient,t.created_at,t.author_context,t.recipient_context,t.process_id,t.requested_signer_id,t.requested_signer_context,t.signature_requested_at,t.parent_id,
 (t.status<>'draft' AND private.communication_forwarded_to_v36(m,t.id,p.id)) AS forwarded_to_me,
 (t.status<>'draft' AND EXISTS(SELECT 1 FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=t.id AND x.sender_id=p.id)) AS forwarded_by_me,
 (SELECT x.received_at FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=t.id AND x.recipient_id=p.id) AS forward_received_at,
 (SELECT x.delivery_kind FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=t.id AND x.recipient_id=p.id) AS forward_kind,
 (SELECT x.due_on FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=t.id AND x.recipient_id=p.id) AS forward_due_on,
 EXISTS(SELECT 1 FROM private.municipal_communication_unit_archive_v39 ar WHERE ar.municipality_id=m AND ar.document_id=t.id AND ar.department_id=unit_id AND ar.archived_at IS NOT NULL) AS unit_archived,
 (SELECT count(*) FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=t.id AND x.sender_id=p.id AND x.received_at IS NULL) AS pending_receipts,
 (SELECT count(*) FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=t.id AND x.sender_id=p.id AND x.received_at IS NULL AND x.due_on<(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date) AS overdue_receipts
 FROM public.municipal_ti_documents t WHERE t.municipality_id=m AND (t.process_id IS NULL OR public.has_process_access(t.process_id))
 AND (t.author_id=p.id OR (t.recipient_id=p.id AND t.status<>'draft') OR t.requested_signer_id=p.id OR (t.status<>'draft' AND (private.communication_forwarded_to_v36(m,t.id,p.id) OR EXISTS(SELECT 1 FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=t.id AND x.sender_id=p.id))))
 ), filtered AS (
 SELECT * FROM eligible e WHERE (CASE coalesce(payload->>'box','legacy')
 WHEN 'legacy' THEN true WHEN 'all' THEN e.status<>'draft'
 WHEN 'in' THEN e.status<>'draft' AND (e.recipient_id=p.id OR e.forwarded_to_me)
 WHEN 'out' THEN e.status<>'draft' AND (e.author_id=p.id OR e.forwarded_by_me)
 WHEN 'draft' THEN e.status='draft' AND e.author_id=p.id AND e.requested_signer_id IS NULL
 WHEN 'sign' THEN e.status='draft' AND e.requested_signer_id IS NOT NULL WHEN 'archive' THEN e.status<>'draft' AND e.unit_archived ELSE false END)
 AND (coalesce(payload->>'box','legacy') IN ('legacy','archive','draft','sign') OR NOT e.unit_archived)
 AND position(lower(left(btrim(coalesce(payload->>'search','')),200)) IN lower(concat_ws(' ',e.subject,e.number::text,e.author_name,e.author_context->>'organogram',e.recipient_context->>'name',e.recipient_context->>'organogram')))>0
 ), page AS (SELECT * FROM filtered ORDER BY created_at DESC,id LIMIT 30 OFFSET off)
 SELECT (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]') FROM page q),(SELECT count(*) FROM filtered) INTO rows,total_rows;
 RETURN jsonb_build_object('rows',rows,'total',total_rows,'unit_name',unit_name,'compose',NOT ti_member OR admin OR (f='comunicacoes' AND can_write));
 END IF;
 IF a='recipients' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO rows FROM (SELECT u.id,u.full_name,u.department_id,ctx->>'title' AS title,ctx->>'organogram' AS organogram,ctx->>'name' AS name,ctx->>'code' AS code,ctx->>'organogramSource' AS "organogramSource" FROM public.profiles u CROSS JOIN LATERAL (SELECT private.municipal_communication_identity_v1(m,u.id) AS ctx) s WHERE u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') AND u.id<>p.id AND position(translate(lower(left(coalesce(payload->>'search',''),100)),'áàâãéêíóôõúüç','aaaaeeiooouuc') IN translate(lower(concat_ws(' ',u.full_name,ctx->>'organogram',ctx->>'title',ctx->>'code')),'áàâãéêíóôõúüç','aaaaeeiooouuc'))>0 ORDER BY u.full_name,u.id LIMIT 30) q;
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
 IF parent IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.municipal_ti_documents WHERE id=parent AND municipality_id=m AND status<>'draft' AND (author_id=p.id OR recipient_id=p.id OR (status<>'draft' AND (process_id IS NULL OR public.has_process_access(process_id)) AND private.communication_forward_operational_v39(m,municipal_ti_documents.id,p.id)))) THEN RAISE EXCEPTION 'Documento de referência fora do escopo.'; END IF;
 IF parent IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.municipal_ti_documents t WHERE t.id=parent AND t.municipality_id=m AND t.subject=btrim(payload->>'subject') AND t.process_id IS NOT DISTINCT FROM linked_process) THEN RAISE EXCEPTION 'A manifestação deve preservar o assunto e processo do expediente original.'; END IF;
 client_key:=nullif(payload->>'clientRequestKey','')::uuid;
 IF client_key IS NOT NULL THEN
 PERFORM pg_advisory_xact_lock(hashtextextended('communication-create:'||m::text||':'||p.id::text||':'||client_key::text,0));
 SELECT * INTO d FROM public.municipal_ti_documents t WHERE t.municipality_id=m AND t.author_id=p.id AND t.client_request_key=client_key;
 IF d.id IS NOT NULL THEN
 IF d.kind IS DISTINCT FROM k OR d.subject IS DISTINCT FROM btrim(payload->>'subject') OR d.body IS DISTINCT FROM btrim(payload->>'body') OR d.recipient_id IS DISTINCT FROM target OR d.external_recipient IS DISTINCT FROM ext OR d.parent_id IS DISTINCT FROM parent OR d.process_id IS DISTINCT FROM linked_process THEN RAISE EXCEPTION 'Expediente já registrado com outros dados. Consulte a caixa de comunicações.';END IF;
 RETURN jsonb_build_object('document',to_jsonb(d),'replayed',true);END IF;
 END IF;
 INSERT INTO public.municipal_ti_documents(municipality_id,author_id,author_name,kind,subject,body,recipient_id,external_recipient,parent_id,author_context,recipient_context,process_id,client_request_key) VALUES(m,p.id,coalesce(p.full_name,''),k,btrim(payload->>'subject'),btrim(payload->>'body'),target,ext,parent,private.municipal_communication_identity_v1(m,p.id),recipient_info,linked_process,client_key) RETURNING * INTO d;
 PERFORM public.municipal_ti_log_v1(m,'comunicacoes','rascunho',d.id::text,jsonb_build_object('kind',k)); RETURN jsonb_build_object('document',to_jsonb(d));
 END IF;
 SELECT * INTO d FROM public.municipal_ti_documents WHERE id=(payload->>'id')::uuid AND municipality_id=m AND (author_id=p.id OR (recipient_id=p.id AND status<>'draft') OR (requested_signer_id=p.id AND (process_id IS NULL OR public.has_process_access(process_id))) OR (a IN ('doc_detail','doc_forward','doc_forward_batch','doc_ack_forward','doc_archive','doc_unarchive') AND (status<>'draft' AND (process_id IS NULL OR public.has_process_access(process_id)) AND private.communication_forwarded_to_v36(m,municipal_ti_documents.id,p.id)))) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Documento fora do escopo.' USING ERRCODE='42501'; END IF;
 IF d.process_id IS NOT NULL AND NOT public.has_process_access(d.process_id) THEN RAISE EXCEPTION 'Processo fora do escopo.' USING ERRCODE='42501'; END IF;
 IF a IN ('doc_archive','doc_unarchive') THEN
 IF d.status='draft' OR unit_id IS NULL OR NOT (d.author_id=p.id OR coalesce(d.recipient_id=p.id,false) OR private.communication_forward_operational_v39(m,d.id,p.id)) THEN RAISE EXCEPTION 'Arquivamento não autorizado ou lotação não definida.' USING ERRCODE='42501'; END IF;
 IF a='doc_archive' THEN
 INSERT INTO private.municipal_communication_unit_archive_v39(municipality_id,document_id,department_id,archived_at,actor_id) VALUES(m,d.id,unit_id,clock_timestamp(),p.id) ON CONFLICT(municipality_id,document_id,department_id) DO UPDATE SET archived_at=excluded.archived_at,actor_id=excluded.actor_id WHERE municipal_communication_unit_archive_v39.archived_at IS NULL;
 ELSE UPDATE private.municipal_communication_unit_archive_v39 SET archived_at=NULL,actor_id=p.id WHERE municipality_id=m AND document_id=d.id AND department_id=unit_id AND archived_at IS NOT NULL;
 END IF;
 IF FOUND THEN PERFORM public.municipal_ti_log_v1(m,'comunicacoes',a,d.id::text,jsonb_build_object('unit',unit_name)); RETURN jsonb_build_object('ok',true,'replayed',false); END IF;
 RETURN jsonb_build_object('ok',true,'replayed',true);
 END IF;
 IF a='doc_forward_batch' THEN
 cc_ids:=coalesce(payload->'ccIds','[]'::jsonb);
 IF jsonb_typeof(cc_ids)<>'array' OR jsonb_array_length(cc_ids)>10 THEN RAISE EXCEPTION 'Informe até 10 destinatários em cópia.'; END IF;
 target:=nullif(payload->>'recipientId','')::uuid;
 IF target IS NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(cc_ids) x(value) WHERE x.value::uuid=target) OR (SELECT count(DISTINCT x.value::uuid) FROM jsonb_array_elements_text(cc_ids) x(value))<>jsonb_array_length(cc_ids) THEN RAISE EXCEPTION 'Destinatários repetidos ou inválidos.'; END IF;
 forward_result:=public.municipal_ti_workspace_v1(m,'doc_forward',jsonb_build_object('folder','comunicacoes','id',d.id,'recipientId',target,'dueOn',payload->>'dueOn'));
 sent_count:=CASE WHEN forward_result->>'replayed'='true' THEN 0 ELSE 1 END;
 FOR cc_id IN SELECT x.value::uuid FROM jsonb_array_elements_text(cc_ids) x(value) ORDER BY 1 LOOP
 forward_result:=public.municipal_ti_workspace_v1(m,'doc_forward',jsonb_build_object('folder','comunicacoes','id',d.id,'recipientId',cc_id,'deliveryKind','cc'));
 IF forward_result->>'replayed'='false' THEN sent_count:=sent_count+1; END IF;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'replayed',sent_count=0,'sent',sent_count);
 END IF;
 IF a='doc_ack_forward' THEN
 IF d.status='draft' OR NOT private.communication_forwarded_to_v36(m,d.id,p.id) OR (d.process_id IS NOT NULL AND NOT public.has_process_access(d.process_id)) THEN RAISE EXCEPTION 'Ciência não autorizada.' USING ERRCODE='42501'; END IF;
 UPDATE private.municipal_communication_forwards_v36 SET received_at=clock_timestamp() WHERE municipality_id=m AND document_id=d.id AND recipient_id=p.id AND received_at IS NULL;
 IF FOUND THEN PERFORM public.municipal_ti_log_v1(m,'comunicacoes','doc_ack_forward',d.id::text,'{}'); RETURN jsonb_build_object('ok',true,'replayed',false); END IF;
 RETURN jsonb_build_object('ok',true,'replayed',true);
 END IF;
 IF a='doc_forward' THEN
 IF d.status='draft' OR (d.process_id IS NOT NULL AND NOT public.has_process_access(d.process_id)) OR NOT (d.author_id=p.id OR coalesce(d.recipient_id=p.id,false) OR private.communication_forward_operational_v39(m,d.id,p.id)) THEN RAISE EXCEPTION 'Encaminhamento não autorizado.' USING ERRCODE='42501'; END IF;
 target:=nullif(payload->>'recipientId','')::uuid;
 IF target IS NULL OR target=p.id OR target=d.author_id OR target IS NOT DISTINCT FROM d.recipient_id OR NOT EXISTS(SELECT 1 FROM public.profiles u WHERE u.id=target AND u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') AND (u.role='prefeitura_admin' OR NOT coalesce(public.is_municipal_ti_department_v1(m,u.department_id),false) OR (d.process_id IS NULL AND public.municipal_ti_support_v1(m,u.id) AND EXISTS(SELECT 1 FROM public.municipal_ti_effective_grants_v1(m,u.id) g WHERE g.folder='comunicacoes')))) THEN RAISE EXCEPTION 'Destinatário inválido, já participante ou sem acesso autorizado.' USING ERRCODE='42501'; END IF;
 delivery_mode:=coalesce(payload->>'deliveryKind','to');
 IF delivery_mode NOT IN ('to','cc') THEN RAISE EXCEPTION 'Modalidade inválida.'; END IF;
 due_date:=nullif(payload->>'dueOn','')::date;
 IF due_date IS NOT NULL AND (delivery_mode='cc' OR due_date<(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date OR due_date>(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date+3650) THEN RAISE EXCEPTION 'Prazo inválido.'; END IF;
 INSERT INTO private.municipal_communication_forwards_v36(municipality_id,document_id,sender_id,recipient_id,delivery_kind,due_on) VALUES(m,d.id,p.id,target,delivery_mode,due_date) ON CONFLICT(municipality_id,document_id,recipient_id) DO NOTHING;
 IF NOT FOUND AND EXISTS(SELECT 1 FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=d.id AND x.recipient_id=target AND (x.delivery_kind IS DISTINCT FROM delivery_mode OR x.due_on IS DISTINCT FROM due_date)) THEN RAISE EXCEPTION 'Destinatário já possui encaminhamento com outra modalidade ou prazo.'; END IF;
 IF FOUND THEN PERFORM public.municipal_ti_log_v1(m,'comunicacoes','doc_forward',d.id::text,jsonb_build_object('recipient',private.municipal_communication_identity_v1(m,target),'deliveryKind',delivery_mode,'dueOn',due_date)); RETURN jsonb_build_object('ok',true,'replayed',false); END IF;
 RETURN jsonb_build_object('ok',true,'replayed',true);
 END IF;
 IF a='doc_detail' THEN RETURN jsonb_build_object('document',to_jsonb(d)||jsonb_build_object('forwarded_to_me',private.communication_forwarded_to_v36(m,d.id,p.id),'forward_received_at',(SELECT x.received_at FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=d.id AND x.recipient_id=p.id),'forward_kind',(SELECT x.delivery_kind FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=d.id AND x.recipient_id=p.id),'forward_due_on',(SELECT x.due_on FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=d.id AND x.recipient_id=p.id),'unit_archived',EXISTS(SELECT 1 FROM private.municipal_communication_unit_archive_v39 ar WHERE ar.municipality_id=m AND ar.document_id=d.id AND ar.department_id=unit_id AND ar.archived_at IS NOT NULL)),'forwardTracking',(SELECT coalesce(jsonb_agg(jsonb_build_object('recipientId',x.recipient_id,'recipientName',coalesce(u.full_name,'Servidor cadastrado'),'kind',x.delivery_kind,'sentAt',x.created_at,'dueOn',x.due_on,'receivedAt',x.received_at) ORDER BY x.created_at,x.recipient_id),'[]'::jsonb) FROM private.municipal_communication_forwards_v36 x LEFT JOIN public.profiles u ON u.id=x.recipient_id AND u.municipality_id=m WHERE x.municipality_id=m AND x.document_id=d.id AND x.sender_id=p.id),'related',(WITH RECURSIVE eligible AS NOT MATERIALIZED (
 SELECT t.id,t.parent_id,t.number,t.kind,t.subject,t.status,t.author_name,t.created_at FROM public.municipal_ti_documents t
 WHERE t.municipality_id=m AND (t.author_id=p.id OR (t.recipient_id=p.id AND t.status<>'draft') OR t.requested_signer_id=p.id OR (t.status<>'draft' AND private.communication_forwarded_to_v36(m,t.id,p.id)))
 AND (t.process_id IS NULL OR public.has_process_access(t.process_id))
 ), ancestors AS (
 SELECT e.*,ARRAY[e.id] AS visited,0 AS depth FROM eligible e WHERE e.id=d.id
 UNION ALL SELECT e.*,a.visited||e.id,a.depth+1 FROM ancestors a JOIN eligible e ON e.id=a.parent_id WHERE a.depth<24 AND NOT e.id=ANY(a.visited)
 ), root AS (SELECT * FROM ancestors ORDER BY depth DESC LIMIT 1),
 descendants AS (
 SELECT e.*,ARRAY[e.id] AS visited,0 AS depth FROM eligible e JOIN root r ON r.id=e.id
 UNION ALL SELECT e.*,z.visited||e.id,z.depth+1 FROM descendants z JOIN eligible e ON e.parent_id=z.id WHERE z.depth<24 AND NOT e.id=ANY(z.visited)
 ) SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at,q.id),'[]'::jsonb) FROM (SELECT id,number,kind,subject,status,author_name,created_at FROM descendants WHERE id<>d.id ORDER BY created_at DESC,id LIMIT 100) q),'canSign',d.status='draft' AND coalesce(d.requested_signer_id,d.author_id)=p.id AND (NOT ti_member OR admin OR can_write) AND (d.process_id IS NULL OR public.has_process_access(d.process_id)),'events',(SELECT coalesce(jsonb_agg(jsonb_build_object('actor_name',CASE WHEN h.action='doc_forward' THEN concat_ws(' → ',h.actor_name,concat_ws(' · ',h.changes->'recipient'->>'name',CASE WHEN h.changes->>'deliveryKind'='cc' THEN 'Cópia (CC)' ELSE NULL END,CASE WHEN h.changes->>'dueOn' IS NOT NULL THEN 'Prazo: '||(h.changes->>'dueOn') ELSE NULL END)) ELSE h.actor_name END,'action',h.action,'created_at',h.created_at) ORDER BY h.id),'[]') FROM public.municipal_ti_history h WHERE h.municipality_id=m AND h.folder='comunicacoes' AND h.record_id=d.id::text)); END IF;
 IF a='doc_request_signature' AND d.author_id=p.id AND d.status='draft' THEN
 target:=nullif(payload->>'signerId','')::uuid;
 IF target IS NULL OR target=p.id OR NOT EXISTS(SELECT 1 FROM public.profiles u WHERE u.id=target AND u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') AND (u.role='prefeitura_admin' OR NOT coalesce(public.is_municipal_ti_department_v1(m,u.department_id),false) OR EXISTS(SELECT 1 FROM public.municipal_ti_effective_grants_v1(m,u.id) g WHERE g.folder='comunicacoes' AND g.can_edit))) THEN RAISE EXCEPTION 'Signatário não autorizado.' USING ERRCODE='42501'; END IF;
 IF d.process_id IS NOT NULL AND NOT public.has_process_access(d.process_id) THEN RAISE EXCEPTION 'Processo fora do escopo.' USING ERRCODE='42501'; END IF;
 IF d.requested_signer_id=target THEN RETURN jsonb_build_object('document',to_jsonb(d),'replayed',true); END IF;
 IF d.requested_signer_id IS NOT NULL THEN RAISE EXCEPTION 'Cancele a solicitação anterior antes de indicar outro servidor.'; END IF;
 UPDATE public.municipal_ti_documents SET requested_signer_id=target,requested_signer_context=private.municipal_communication_identity_v1(m,target),signature_requested_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 PERFORM public.municipal_ti_log_v1(m,'comunicacoes',a,d.id::text,jsonb_build_object('signer',d.requested_signer_context->>'name'));
 RETURN jsonb_build_object('document',to_jsonb(d));
 ELSIF a='doc_cancel_signature' AND d.author_id=p.id AND d.status='draft' AND d.requested_signer_id IS NOT NULL THEN
 PERFORM public.municipal_ti_log_v1(m,'comunicacoes',a,d.id::text,jsonb_build_object('signer',d.requested_signer_context->>'name'));
 UPDATE public.municipal_ti_documents SET requested_signer_id=NULL,requested_signer_context=NULL,signature_requested_at=NULL WHERE id=d.id RETURNING * INTO d;
 RETURN jsonb_build_object('document',to_jsonb(d));
 END IF;
 IF a='doc_sign' AND coalesce(d.requested_signer_id,d.author_id)=p.id AND d.status='draft' AND payload->>'consent'='true' THEN
 IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' OR coalesce(payload->>'reauthEpoch','') !~ '^[0-9]{10}$' THEN RAISE EXCEPTION 'Confirme sua senha pelo serviço seguro de assinatura.' USING ERRCODE='42501'; END IF;
 IF abs(extract(epoch FROM clock_timestamp())-(payload->>'reauthEpoch')::bigint)>120 OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject() THEN RAISE EXCEPTION 'Confirmação de identidade expirada ou divergente.' USING ERRCODE='42501'; END IF;
 IF ti_member AND NOT admin AND (f<>'comunicacoes' OR NOT can_write) THEN RAISE EXCEPTION 'Assinatura não autorizada.' USING ERRCODE='42501'; END IF;
 IF d.process_id IS NOT NULL AND NOT public.has_process_access(d.process_id) THEN RAISE EXCEPTION 'Acesso ao processo revogado.' USING ERRCODE='42501'; END IF;
 IF d.recipient_context->>'title'='Profissional externo' AND NOT private.communication_professional_for_process_v1(m,d.process_id,d.recipient_id) THEN RAISE EXCEPTION 'Vínculo do profissional revogado.' USING ERRCODE='42501'; END IF;
 snap:=jsonb_build_object('id',d.id,'number',d.number,'municipality',m,'kind',d.kind,'author',d.author_id,'authorName',d.author_name,'subject',d.subject,'body',d.body,'recipient',d.recipient_id,'externalRecipient',d.external_recipient,'parent',d.parent_id,'signedAt',clock_timestamp(),'authorContext',coalesce(d.author_context,private.municipal_communication_identity_v1(m,d.author_id)),'recipientContext',coalesce(d.recipient_context,private.municipal_communication_identity_v1(m,d.recipient_id)),'signerContext',private.municipal_communication_identity_v1(m,p.id),'signerId',p.id,'authentication','password_reauth','processId',d.process_id,'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'filename',x.filename,'sha256',x.sha256,'sizeBytes',x.size_bytes) ORDER BY x.created_at,x.id),'[]') FROM public.municipal_communication_attachments x WHERE x.document_id=d.id AND x.removed_at IS NULL));
 UPDATE public.municipal_ti_documents SET status=CASE WHEN d.recipient_id IS NULL THEN 'issued' ELSE 'sent' END,author_context=coalesce(d.author_context,private.municipal_communication_identity_v1(m,d.author_id)),recipient_context=coalesce(d.recipient_context,private.municipal_communication_identity_v1(m,d.recipient_id)),signed_snapshot=snap,signed_at=(snap->>'signedAt')::timestamptz,signature_sha256=encode(sha256(convert_to(snap::text,'UTF8')),'hex') WHERE id=d.id RETURNING * INTO d;
 ELSIF a='doc_receive' AND d.recipient_id=p.id AND d.status='sent' THEN UPDATE public.municipal_ti_documents SET status='received' WHERE id=d.id RETURNING * INTO d;
 ELSIF a='doc_deliver' AND (admin OR NOT ti_member OR (f='comunicacoes' AND can_write)) AND d.author_id=p.id AND d.status='issued' AND length(btrim(coalesce(payload->>'reference',''))) BETWEEN 5 AND 500 THEN UPDATE public.municipal_ti_documents SET status='delivered',delivery_reference=btrim(payload->>'reference') WHERE id=d.id RETURNING * INTO d;
 ELSE RAISE EXCEPTION 'Ação documental não autorizada ou etapa inválida.' USING ERRCODE='42501'; END IF;
 PERFORM public.municipal_ti_log_v1(m,'comunicacoes',a,d.id::text,jsonb_build_object('status',d.status));RETURN jsonb_build_object('document',to_jsonb(d));
END $function$;
COMMIT;
