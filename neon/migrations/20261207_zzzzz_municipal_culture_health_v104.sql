BEGIN;
CREATE OR REPLACE FUNCTION private.ensure_culture_health_units_v104(m uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $units$
DECLARE spec record; existing public.departments%rowtype; parent_id uuid; ids jsonb:='{}'; created int:=0; matches int;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.municipalities WHERE id=m) THEN RAISE EXCEPTION 'Prefeitura inexistente.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('municipal-organogram:'||m::text,0));
 FOR spec IN SELECT * FROM (VALUES
 ('CULT','Cultura, Eventos e Turismo','secretaria',NULL::text,110,'Planejamento cultural, eventos, turismo e uso de espaços culturais.'),
 ('CULT-EVT','Eventos e Espaços Culturais','departamento','CULT',111,'Análise e acompanhamento de eventos e espaços, conforme competência municipal.'),
 ('SAU','Saúde','secretaria',NULL::text,120,'Secretaria responsável pela gestão municipal da saúde.'),
 ('VISA','Vigilância Sanitária','departamento','SAU',121,'Licenciamento, inspeções e controle de riscos sanitários conforme legislação e competência local.')
 ) v(code,name,kind,parent_code,ord,description) LOOP
  parent_id:=nullif(ids->>spec.parent_code,'')::uuid;
  SELECT count(*) INTO matches FROM public.departments x WHERE x.municipality_id=m AND (upper(btrim(x.code))=spec.code OR lower(btrim(x.name)) IN(lower(spec.name),lower('Secretaria de '||spec.name),lower('Departamento de '||spec.name)));
  IF matches>1 THEN RAISE EXCEPTION 'Unidades conflitantes para %. Revise o organograma.',spec.name;END IF;
  IF matches=1 THEN
   SELECT * INTO existing FROM public.departments x WHERE x.municipality_id=m AND (upper(btrim(x.code))=spec.code OR lower(btrim(x.name)) IN(lower(spec.name),lower('Secretaria de '||spec.name),lower('Departamento de '||spec.name)));
   IF NOT existing.is_active OR existing.unit_type<>spec.kind OR existing.parent_department_id IS DISTINCT FROM parent_id OR lower(btrim(existing.name)) NOT IN(lower(spec.name),lower('Secretaria de '||spec.name),lower('Departamento de '||spec.name)) THEN RAISE EXCEPTION 'Unidade existente incompatível: %. Revise o organograma sem duplicar ou mover unidades.',spec.name;END IF;
  ELSE
   INSERT INTO public.departments(municipality_id,code,name,unit_type,parent_department_id,sort_order,description,is_active) VALUES(m,spec.code,spec.name,spec.kind,parent_id,spec.ord,spec.description,true) RETURNING * INTO existing;
   created:=created+1;
  END IF;
  ids:=ids||jsonb_build_object(spec.code,existing.id);
 END LOOP;
 RETURN jsonb_build_object('ok',true,'created',created,'units',ids);
END $units$;
REVOKE ALL ON FUNCTION private.ensure_culture_health_units_v104(uuid) FROM PUBLIC,authenticated,anonymous;

CREATE OR REPLACE FUNCTION public.municipal_license_v97(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE p public.profiles%rowtype; d public.municipal_license_requests_v97%rowtype; c public.municipal_license_catalog_v97%rowtype; pol public.municipal_license_policy_v97%rowtype; att public.municipal_license_pdfs_v97%rowtype;
 dep text; mode text; target_dept uuid; target_authority uuid; q text; off int; lim int; rows jsonb; req text[]; k text; note text; nm text; sz int; aid uuid; h text; obj text; key_id uuid; st text; prefix text; official text; expires date; start_on date; end_on date; audience int; can_edit boolean; can_triage boolean; can_review boolean; can_decide boolean; can_issue boolean; rules jsonb; config jsonb; cond record; fee_cents bigint; checklist jsonb; prior uuid; lifecycle text; can_finance boolean; finance_status text; paid_cents bigint; ref text; signed_hash text; signed_snapshot jsonb; can_proof boolean; guide_method text; guide_due date;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 SELECT upper(code) INTO dep FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 mode:=CASE WHEN p.role='prefeitura_admin' THEN 'admin' WHEN p.role IN('profissional_externo','property_owner','proprietario_consulta') THEN 'externo' WHEN dep='PROT' AND p.role IN('setor_intersetorial','prefeitura_supervisor') THEN 'protocolo' WHEN dep IN('FIN','TRIB') AND p.role IN('financeiro','setor_intersetorial','prefeitura_supervisor') THEN 'finance' WHEN p.role IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 q WHERE q.municipality_id=m AND q.active AND(q.review_department_id=p.department_id OR q.authority_id=p.id)) OR EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 q WHERE q.municipality_id=m AND(q.review_department_id=p.department_id OR q.authority_id=p.id OR q.reviewer_id=p.id))) THEN 'fiscal' ELSE 'none' END;
 IF mode='none' AND p.role IN('prefeitura_supervisor','setor_intersetorial','fiscal','analista','financeiro') THEN mode:='consulta';END IF;
 IF mode='none' OR (mode='consulta' AND a<>'context') THEN RAISE EXCEPTION 'Sua unidade ainda não possui atribuição operacional de licenciamento.' USING ERRCODE='42501'; END IF;
 IF a='initialize_culture_health' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Somente o administrador municipal pode criar unidades.' USING ERRCODE='42501';END IF;
  RETURN private.ensure_culture_health_units_v104(m);
 END IF;
 IF mode='externo' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Acesso externo',0); END IF;
 IF mode='protocolo' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0); END IF;
 IF mode='fiscal' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Analise tecnica',0); END IF;
 IF mode='finance' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0); END IF;
 IF a='context' THEN RETURN jsonb_build_object('mode',mode,'catalog',(SELECT jsonb_agg(to_jsonb(ca)||jsonb_build_object('active',coalesce(po.active,false),'requiredKinds',coalesce(po.required_kinds,ca.suggested),'source',po.source,'taxRequired',coalesce(po.tax_required,false),'options',coalesce(po.options_v99,'{}'::jsonb),'reviewDepartmentId',CASE WHEN mode='admin' THEN po.review_department_id END,'authorityId',CASE WHEN mode='admin' THEN po.authority_id END) ORDER BY ca.category,ca.title) FROM public.municipal_license_catalog_v97 ca LEFT JOIN public.municipal_license_policy_v97 po ON po.municipality_id=m AND po.kind=ca.id),'departments',CASE WHEN mode='admin' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',z.id,'name',z.name) ORDER BY z.name),'[]') FROM public.departments z WHERE z.municipality_id=m AND z.is_active AND upper(z.code)<>'PROT') ELSE '[]'::jsonb END,'authorities',CASE WHEN mode='admin' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',z.id,'name',z.full_name) ORDER BY z.full_name),'[]') FROM public.profiles z WHERE z.municipality_id=m AND z.deleted_at IS NULL AND z.account_status='active' AND z.role IN('prefeitura_admin','prefeitura_supervisor')) ELSE '[]'::jsonb END); END IF;
 IF a='policy_save' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Configuração restrita ao administrador municipal.' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=payload->>'kind';
  IF c.id IS NULL OR jsonb_typeof(payload->'requiredKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Tipo ou checklist inválido.';END IF;
  SELECT array_agg(DISTINCT value ORDER BY value) INTO req FROM jsonb_array_elements_text(payload->'requiredKinds');
  note:=btrim(coalesce(payload->>'source',''));
  IF req IS NULL OR NOT(req<@c.documents) OR NOT('identificacao'=ANY(req)) OR length(note) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe a norma local e selecione os documentos, incluindo identificação.'; END IF;
  target_dept:=nullif(payload->>'reviewDepartmentId','')::uuid;target_authority:=nullif(payload->>'authorityId','')::uuid;
  IF coalesce((payload->>'active')::boolean,false) AND (target_dept IS NULL OR target_authority IS NULL OR NOT EXISTS(SELECT 1 FROM public.departments z WHERE z.id=target_dept AND z.municipality_id=m AND z.is_active AND upper(z.code)<>'PROT') OR NOT EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=target_authority AND z.municipality_id=m AND z.deleted_at IS NULL AND z.account_status='active' AND z.role IN('prefeitura_admin','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Selecione a unidade técnica e a autoridade legalmente designada.';END IF;
  config:=coalesce(payload->'options','{}'::jsonb);
  IF jsonb_typeof(config)<>'object' OR octet_length(config::text)>20000 THEN RAISE EXCEPTION 'Configuração complementar inválida.';END IF;
  rules:=coalesce(config->'conditional','{}'::jsonb);
  IF jsonb_typeof(rules)<>'object' THEN RAISE EXCEPTION 'Regras condicionais inválidas.';END IF;
  FOR cond IN SELECT * FROM jsonb_each(rules) LOOP
   IF cond.key NOT IN('publicArea','food','structures','sound') OR jsonb_typeof(cond.value)<>'array' THEN RAISE EXCEPTION 'Condição inválida.';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(cond.value) v WHERE NOT(v=ANY(c.documents))) THEN RAISE EXCEPTION 'Documento condicional fora da modalidade.';END IF;
  END LOOP;
  fee_cents:=nullif(config->>'feeCents','')::bigint;
  IF coalesce((payload->>'active')::boolean,false) AND coalesce((payload->>'taxRequired')::boolean,false) AND NOT EXISTS(SELECT 1 FROM public.profiles u JOIN public.departments z ON z.id=u.department_id AND z.municipality_id=m AND z.is_active AND upper(z.code) IN('FIN','TRIB') WHERE u.municipality_id=m AND u.account_status='active' AND u.deleted_at IS NULL AND u.role IN('financeiro','setor_intersetorial','prefeitura_supervisor') AND u.id IS DISTINCT FROM target_authority AND u.department_id IS DISTINCT FROM target_dept) THEN RAISE EXCEPTION 'Cadastre um responsável financeiro ativo e distinto da autoridade para habilitar esta modalidade com taxa.';END IF;
  IF fee_cents IS NOT NULL AND fee_cents NOT BETWEEN 0 AND 10000000000 THEN RAISE EXCEPTION 'Valor de referência inválido.';END IF;
  IF length(coalesce(config->>'exemptions',''))>2000 OR length(coalesce(config->>'templateTitle',''))>150 OR length(coalesce(config->>'templateText',''))>4000 THEN RAISE EXCEPTION 'Texto de configuração muito longo.';END IF;
  checklist:=coalesce(config->'inspection','[]'::jsonb);
  IF jsonb_typeof(checklist)<>'array' THEN RAISE EXCEPTION 'Checklist de vistoria inválido.';END IF;
  IF jsonb_array_length(checklist)>30 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(checklist) v WHERE length(btrim(v)) NOT BETWEEN 3 AND 200) OR (SELECT count(DISTINCT v) FROM jsonb_array_elements_text(checklist) v)<>jsonb_array_length(checklist) THEN RAISE EXCEPTION 'Revise os itens de vistoria.';END IF;
  INSERT INTO public.municipal_license_policy_v97(municipality_id,kind,active,required_kinds,source,tax_required,updated_by,review_department_id,authority_id,options_v99) VALUES(m,c.id,coalesce((payload->>'active')::boolean,false),req,note,coalesce((payload->>'taxRequired')::boolean,false),p.id,target_dept,target_authority,config)
  ON CONFLICT(municipality_id,kind) DO UPDATE SET active=excluded.active,required_kinds=excluded.required_kinds,source=excluded.source,tax_required=excluded.tax_required,review_department_id=excluded.review_department_id,authority_id=excluded.authority_id,options_v99=excluded.options_v99,updated_by=excluded.updated_by,updated_at=clock_timestamp();
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='list' THEN
  q:=left(btrim(coalesce(payload->>'search','')),120);off:=greatest(0,least(1000000,coalesce((payload->>'offset')::int,0)));lim:=greatest(1,least(50,coalesce((payload->>'limit')::int,25)));
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.updated_at DESC,x.id),'[]') INTO rows FROM (
   SELECT r.id,r.kind,r.protocol_number,r.status,r.title,r.applicant,r.address,r.updated_at,r.valid_until,r.lifecycle_v99,r.fee_review_v100->>'status' AS fee_review_status FROM public.municipal_license_requests_v97 r
   WHERE r.municipality_id=m AND (mode='admin' OR (mode='finance' AND r.tax_required AND r.status IN('retorno','deferido','emitido','indeferido')) OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode IN('fiscal','finance') AND ((r.review_department_id=p.department_id AND r.status IN('fiscalizacao','retorno','deferido','emitido','indeferido')) OR r.reviewer_id=p.id OR (r.authority_id=p.id AND r.status IN('retorno','deferido','emitido','indeferido')))))
   AND (coalesce(payload->>'kind','')='' OR r.kind=payload->>'kind') AND (coalesce(payload->>'status','')='' OR (CASE WHEN r.status='emitido' AND r.lifecycle_v99='revoked' THEN 'cassado' WHEN r.status='emitido' AND r.lifecycle_v99='suspended' THEN 'suspenso' WHEN r.status='emitido' AND r.valid_until<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'vencido' ELSE r.status END)=payload->>'status')
   AND (q='' OR position(lower(q) IN lower(concat_ws(' ',r.protocol_number,r.title,r.applicant,r.address)))>0)
   ORDER BY r.updated_at DESC,r.id LIMIT lim+1 OFFSET off
  ) x;
  RETURN jsonb_build_object('rows',CASE WHEN jsonb_array_length(rows)>lim THEN rows-lim ELSE rows END,'hasMore',jsonb_array_length(rows)>lim);
 END IF;
 IF a='create' THEN
  IF mode NOT IN('externo','protocolo') THEN RAISE EXCEPTION 'Abertura restrita ao requerente ou Protocolo.' USING ERRCODE='42501';END IF;
  key_id:=(payload->>'clientKey')::uuid;
  IF key_id IS NULL THEN RAISE EXCEPTION 'Identificador de criação necessário.';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(m::text||':'||p.id::text||':'||key_id::text,97));
  SELECT * INTO d FROM public.municipal_license_requests_v97 WHERE municipality_id=m AND author_id=p.id AND client_key=key_id;
  IF d.id IS NOT NULL THEN RETURN jsonb_build_object('request',to_jsonb(d));END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=payload->>'kind';
  SELECT * INTO pol FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=c.id AND active;
  IF pol.kind IS NULL OR pol.review_department_id IS NULL OR pol.authority_id IS NULL THEN RAISE EXCEPTION 'Tipo ainda não habilitado pela Prefeitura.';END IF;
 ELSIF a='update_draft' THEN
  SELECT * INTO d FROM public.municipal_license_requests_v97 WHERE id=(payload->>'id')::uuid AND municipality_id=m AND author_id=p.id AND status IN('rascunho','pendencia') FOR UPDATE;
  IF d.id IS NULL OR mode NOT IN('externo','protocolo') THEN RAISE EXCEPTION 'Rascunho não autorizado.' USING ERRCODE='42501';END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=d.kind;
 END IF;
 IF a IN('create','update_draft') THEN
  IF length(btrim(coalesce(payload->>'applicant',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'title',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 OR length(btrim(coalesce(payload->>'activity',''))) NOT BETWEEN 5 AND 4000 THEN RAISE EXCEPTION 'Confira requerente, atividade, local e descrição.';END IF;
  start_on:=nullif(payload->>'startDate','')::date;end_on:=nullif(payload->>'endDate','')::date;audience:=nullif(payload->>'publicEstimate','')::int;
  IF (c.period AND (start_on IS NULL OR end_on IS NULL)) OR (end_on IS NOT NULL AND (start_on IS NULL OR end_on<start_on)) OR (audience IS NOT NULL AND audience NOT BETWEEN 0 AND 10000000) THEN RAISE EXCEPTION 'Confira as datas e o público estimado.';END IF;
  IF a='create' THEN
   prior:=nullif(payload->>'renewalOf','')::uuid;
   IF prior IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 z WHERE z.id=prior AND z.municipality_id=m AND z.author_id=p.id AND z.kind=c.id AND z.status='emitido' AND z.lifecycle_v99='active') THEN RAISE EXCEPTION 'Licença anterior não autorizada para renovação.' USING ERRCODE='42501';END IF;
   INSERT INTO public.municipal_license_requests_v97(municipality_id,author_id,kind,client_key,applicant,title,address,activity,start_date,end_date,public_estimate,public_area,food,structures,sound,required_kinds,policy_source,tax_required,review_department_id,authority_id,options_v99,base_required_v99,renewal_of_v99)
   VALUES(m,p.id,c.id,key_id,btrim(payload->>'applicant'),btrim(payload->>'title'),btrim(payload->>'address'),btrim(payload->>'activity'),start_on,end_on,audience,coalesce((payload->>'publicArea')::boolean,false),coalesce((payload->>'food')::boolean,false),coalesce((payload->>'structures')::boolean,false),coalesce((payload->>'sound')::boolean,false),pol.required_kinds,pol.source,pol.tax_required,pol.review_department_id,pol.authority_id,pol.options_v99,pol.required_kinds,prior) RETURNING * INTO d;
  ELSE
   UPDATE public.municipal_license_requests_v97 SET applicant=btrim(payload->>'applicant'),title=btrim(payload->>'title'),address=btrim(payload->>'address'),activity=btrim(payload->>'activity'),start_date=start_on,end_date=end_on,public_estimate=audience,public_area=coalesce((payload->>'publicArea')::boolean,false),food=coalesce((payload->>'food')::boolean,false),structures=coalesce((payload->>'structures')::boolean,false),sound=coalesce((payload->>'sound')::boolean,false),updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
  END IF;
  req:=coalesce(d.base_required_v99,d.required_kinds);
  FOR cond IN SELECT * FROM jsonb_each(coalesce(d.options_v99->'conditional','{}'::jsonb)) LOOP
   IF (CASE cond.key WHEN 'publicArea' THEN d.public_area WHEN 'food' THEN d.food WHEN 'structures' THEN d.structures WHEN 'sound' THEN d.sound ELSE false END) THEN req:=req||ARRAY(SELECT jsonb_array_elements_text(cond.value));END IF;
  END LOOP;
  UPDATE public.municipal_license_requests_v97 SET required_kinds=ARRAY(SELECT DISTINCT unnest(req) ORDER BY 1) WHERE id=d.id RETURNING * INTO d;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,CASE WHEN a='create' THEN 'Solicitação criada.' ELSE 'Dados retificados.' END);
  RETURN jsonb_build_object('request',to_jsonb(d));
 END IF;
 SELECT * INTO d FROM public.municipal_license_requests_v97 r WHERE r.id=(payload->>'id')::uuid AND r.municipality_id=m AND (mode='admin' OR (mode='finance' AND r.tax_required AND r.status IN('retorno','deferido','emitido','indeferido')) OR(mode='externo' AND r.author_id=p.id) OR(mode='protocolo' AND(r.status<>'rascunho' OR r.author_id=p.id)) OR(mode IN('fiscal','finance') AND ((r.review_department_id=p.department_id AND r.status IN('fiscalizacao','retorno','deferido','emitido','indeferido')) OR r.reviewer_id=p.id OR (r.authority_id=p.id AND r.status IN('retorno','deferido','emitido','indeferido'))))) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Solicitação fora do escopo.' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=d.kind;
 can_edit:=d.author_id=p.id AND mode IN('externo','protocolo') AND d.status IN('rascunho','pendencia');
 can_triage:=mode='protocolo' AND d.status='triagem';
 can_review:=mode IN('fiscal','finance') AND d.review_department_id=p.department_id AND d.authority_id IS DISTINCT FROM p.id AND d.status='fiscalizacao';
 can_decide:=d.authority_id=p.id AND p.role IN('prefeitura_admin','prefeitura_supervisor') AND d.status='retorno' AND d.reviewer_id IS DISTINCT FROM p.id;
 can_finance:=mode='finance' AND d.tax_required AND d.status='retorno' AND d.authority_id IS DISTINCT FROM p.id AND d.author_id IS DISTINCT FROM p.id AND d.reviewer_id IS DISTINCT FROM p.id AND d.review_department_id IS DISTINCT FROM p.department_id;
 can_proof:=d.author_id=p.id AND mode IN('externo','protocolo') AND d.tax_required AND d.status='retorno' AND d.fee_guide_v102 IS NOT NULL AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt');
 can_issue:=d.authority_id=p.id AND p.role IN('prefeitura_admin','prefeitura_supervisor') AND d.status='deferido' AND d.approved_by=p.id;
 IF a='fee_guide_register' AND can_finance THEN
  IF d.fee_guide_v102 IS NOT NULL OR coalesce(d.fee_review_v100->>'status','') IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Guia já registrada ou taxa encerrada. Não emita outra cobrança.';END IF;
  ref:=btrim(coalesce(payload->>'feeReference',''));guide_method:=payload->>'guideMethod';paid_cents:=nullif(payload->>'paidCents','')::bigint;guide_due:=nullif(payload->>'guideDue','')::date;
  IF length(ref) NOT BETWEEN 5 AND 120 OR guide_method IS NULL OR guide_method NOT IN('pix','boleto','both') OR paid_cents IS NULL OR paid_cents NOT BETWEEN 1 AND 10000000000 OR guide_due IS NULL OR guide_due<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Confira referência, modalidade, valor e vencimento da guia oficial.';END IF;
  IF nullif(d.options_v99->>'feeCents','') IS NOT NULL AND paid_cents IS DISTINCT FROM (d.options_v99->>'feeCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da taxa configurada.';END IF;
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=(payload->>'attachmentId')::uuid AND x.request_id=d.id AND x.municipality_id=m AND x.document_kind='guia_taxa' AND x.author_id=p.id;
  IF att.id IS NULL THEN RAISE EXCEPTION 'Anexe a guia original emitida no sistema de arrecadação da Prefeitura.';END IF;
  UPDATE public.municipal_license_requests_v97 SET fee_guide_v102=jsonb_build_object('reference',ref,'method',guide_method,'amountCents',paid_cents,'dueDate',guide_due,'attachmentId',att.id,'documentHash',att.sha256,'registeredBy',p.id,'registeredAt',clock_timestamp(),'source','municipal_original'),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Guia original de arrecadação vinculada. Não representa pagamento.');
  PERFORM public.enqueue_notification_v1(d.author_id,'Guia de licença disponível','Consulte a guia original e seu vencimento no SIGAPRO.','info',NULL,CASE WHEN EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=d.author_id AND z.role IN('profissional_externo','property_owner','proprietario_consulta')) THEN '/externo/alvaras' ELSE '/prefeitura/alvaras' END||'?secao=detalhe&id='||d.id::text,'licenciamento','normal',p.id,'license-guide:'||d.id::text,jsonb_build_object('license_id',d.id));
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='finance_review' AND can_finance THEN
  finance_status:=payload->>'feeStatus';note:=btrim(coalesce(payload->>'note',''));ref:=btrim(coalesce(payload->>'feeReference',''));paid_cents:=nullif(payload->>'paidCents','')::bigint;
  IF finance_status IS NULL OR finance_status NOT IN('documented_payment','exempt','rejected') OR length(note) NOT BETWEEN 5 AND 5000 OR length(ref) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe situação, referência documental e fundamento da conferência.';END IF;
  IF finance_status='documented_payment' AND (paid_cents IS NULL OR paid_cents NOT BETWEEN 1 AND 10000000000) THEN RAISE EXCEPTION 'Informe o valor documentalmente conferido.';END IF;
  IF finance_status='documented_payment' AND nullif(d.options_v99->>'feeCents','') IS NOT NULL AND paid_cents IS DISTINCT FROM (d.options_v99->>'feeCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da taxa configurada. Revise a cobrança conforme a legislação.';END IF;
  IF finance_status='documented_payment' AND d.fee_guide_v102 IS NOT NULL AND paid_cents IS DISTINCT FROM (d.fee_guide_v102->>'amountCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da guia registrada.';END IF;
  IF finance_status='documented_payment' AND NOT EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 x WHERE x.request_id=d.id AND x.municipality_id=m AND x.document_kind='comprovante_taxa') THEN RAISE EXCEPTION 'Anexe o comprovante da taxa antes de concluir a conferência.';END IF;
  UPDATE public.municipal_license_requests_v97 SET fee_review_v100=jsonb_build_object('status',finance_status,'reference',ref,'note',note,'paidCents',CASE WHEN finance_status='documented_payment' THEN paid_cents END,'reviewerId',p.id,'reviewerName',p.full_name,'at',clock_timestamp(),'method','documentary'),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Conferência financeira documental: '||finance_status);
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='inspection_save' AND can_review THEN
  checklist:=coalesce(d.options_v99->'inspection','[]'::jsonb);config:=payload->'inspectionResults';note:=btrim(coalesce(payload->>'note',''));
  IF jsonb_typeof(config) IS DISTINCT FROM 'object' OR length(note) NOT BETWEEN 5 AND 5000 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(checklist) v WHERE coalesce(config->>v,'') NOT IN('conforme','nao_conforme','nao_aplicavel')) OR EXISTS(SELECT 1 FROM jsonb_object_keys(config) v WHERE NOT(checklist ? v)) THEN RAISE EXCEPTION 'Preencha todos os itens da vistoria e o parecer.';END IF;
  UPDATE public.municipal_license_requests_v97 SET inspection_v99=jsonb_build_object('results',config,'note',note,'at',clock_timestamp(),'by',p.full_name),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Vistoria registrada.');RETURN jsonb_build_object('ok',true);
 END IF;
 IF a IN('suspend','restore','revoke') THEN
  IF d.authority_id IS DISTINCT FROM p.id OR p.role NOT IN('prefeitura_admin','prefeitura_supervisor') OR d.status<>'emitido' THEN RAISE EXCEPTION 'Alteração de vigência não autorizada.' USING ERRCODE='42501';END IF;
  note:=btrim(coalesce(payload->>'note',''));IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Fundamente a decisão.';END IF;
  lifecycle:=CASE WHEN a='suspend' AND d.lifecycle_v99='active' THEN 'suspended' WHEN a='restore' AND d.lifecycle_v99='suspended' AND d.valid_until>=current_date THEN 'active' WHEN a='revoke' AND d.lifecycle_v99 IN('active','suspended') THEN 'revoked' ELSE NULL END;
  IF lifecycle IS NULL THEN RAISE EXCEPTION 'Transição de vigência inválida.';END IF;
  UPDATE public.municipal_license_requests_v97 SET lifecycle_v99=lifecycle,updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d),'canEdit',can_edit,'canTriage',can_triage,'canReview',can_review,'canDecide',can_decide,'canIssue',can_issue,'canFinance',can_finance,'canSubmitPaymentProof',can_proof,'canManageValidity',d.authority_id=p.id AND p.role IN('prefeitura_admin','prefeitura_supervisor') AND d.status='emitido','canRenew',d.author_id=p.id AND mode IN('externo','protocolo') AND d.status='emitido' AND d.lifecycle_v99='active','events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id),'[]') FROM public.municipal_license_events_v97 e WHERE e.request_id=d.id AND e.municipality_id=m),'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'filename',x.filename,'size_bytes',x.size_bytes,'sha256',x.sha256,'document_kind',x.document_kind) ORDER BY x.created_at,x.id),'[]') FROM public.municipal_license_pdfs_v97 x WHERE x.request_id=d.id AND x.municipality_id=m AND(x.document_kind<>'licenca_assinada' OR mode<>'externo' OR d.status='emitido') AND (x.document_kind<>'guia_taxa' OR mode<>'externo' OR (d.fee_guide_v102->>'attachmentId')=x.id::text)));END IF;
 IF a='read' THEN
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=(payload->>'attachmentId')::uuid AND x.request_id=d.id AND x.municipality_id=m AND(x.document_kind<>'licenca_assinada' OR mode<>'externo' OR d.status='emitido') AND (x.document_kind<>'guia_taxa' OR mode<>'externo' OR (d.fee_guide_v102->>'attachmentId')=x.id::text);
  IF att.id IS NULL THEN RAISE EXCEPTION 'Anexo fora do escopo.' USING ERRCODE='42501';END IF;
  RETURN to_jsonb(att);
 END IF;
 IF a IN('authorize_upload','register') THEN
  k:=coalesce(payload->>'documentKind','');nm:=btrim(coalesce(payload->>'filename',''));sz:=(payload->>'sizeBytes')::int;
  IF NOT((can_edit AND k=ANY(c.documents)) OR(can_review AND k='complementar') OR(can_finance AND k='comprovante_taxa' AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt')) OR(can_finance AND k='guia_taxa' AND d.fee_guide_v102 IS NULL AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt')) OR(can_proof AND k='comprovante_taxa') OR(can_issue AND k='licenca_assinada')) THEN RAISE EXCEPTION 'Anexo não autorizado nesta etapa.' USING ERRCODE='42501';END IF;
  IF sz IS NULL OR sz NOT BETWEEN 6 AND 3000000 OR length(nm) NOT BETWEEN 1 AND 180 OR nm !~* '[.]pdf$' OR nm~'[[:cntrl:]/]' OR position(chr(92) in nm)>0 THEN RAISE EXCEPTION 'PDF inválido.';END IF;
  IF (SELECT count(*) FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND document_kind<>'licenca_assinada')>=20 AND k<>'licenca_assinada' THEN RAISE EXCEPTION 'Limite de 20 PDFs.';END IF;
  IF k='licenca_assinada' AND EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND document_kind=k) THEN RAISE EXCEPTION 'Já existe um documento final vinculado.';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(m::text,7132026));
  PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',(SELECT coalesce(sum(size_bytes),0) FROM public.municipal_license_pdfs_v97 WHERE municipality_id=m)+sz);
  IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true);END IF;
  IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado.' USING ERRCODE='42501';END IF;
  aid:=(payload->>'attachmentId')::uuid;h:=payload->>'sha256';obj:=payload->>'objectKey';
  IF aid IS NULL OR coalesce(h,'')!~'^[a-f0-9]{64}$' OR obj IS DISTINCT FROM 'municipalities/'||m::text||'/service-pdfs/'||d.id::text||'/'||aid::text||'.pdf' THEN RAISE EXCEPTION 'Referência inválida.';END IF;
  INSERT INTO public.municipal_license_pdfs_v97(id,request_id,municipality_id,author_id,document_kind,filename,object_key,sha256,size_bytes) VALUES(aid,d.id,m,p.id,k,nm,obj,h,sz);
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'anexo',k||': '||nm);
  RETURN jsonb_build_object('ok',true,'id',aid);
 END IF;
 note:=btrim(coalesce(payload->>'note',''));
 IF a='submit' AND can_edit THEN
  IF NOT EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=d.kind AND active) THEN RAISE EXCEPTION 'Tipo desabilitado; procure o Protocolo.';END IF;
  IF EXISTS(SELECT 1 FROM unnest(d.required_kinds) x WHERE NOT EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 f WHERE f.request_id=d.id AND f.municipality_id=m AND f.document_kind=x)) THEN RAISE EXCEPTION 'Checklist documental incompleto.';END IF;
  IF d.protocol_number IS NULL THEN
   SELECT nullif(btrim(ms.protocol_prefix),'') INTO prefix FROM public.municipality_settings ms WHERE ms.municipality_id=m LIMIT 1;
   d.year:=extract(year from current_date)::int;official:=public.next_tenant_protocol_number(m,coalesce(prefix,'PM'),d.year);
   IF EXISTS(SELECT 1 FROM public.processes x WHERE x.tenant_id=m AND x.protocol_number=official) OR EXISTS(SELECT 1 FROM public.municipal_service_requests x WHERE x.municipality_id=m AND x.protocol_number=official) OR EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 x WHERE x.municipality_id=m AND x.protocol_number=official) THEN RAISE EXCEPTION 'Sequência oficial já utilizada.';END IF;
   d.protocol_number:=official;
  END IF;
  st:='triagem';note:='Solicitação protocolada.';
 ELSIF a='forward' AND can_triage THEN
  IF NOT EXISTS(SELECT 1 FROM public.departments z JOIN public.profiles u ON u.department_id=z.id AND u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND u.role IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND u.id<>d.authority_id WHERE z.id=d.review_department_id AND z.municipality_id=m AND z.is_active) THEN RAISE EXCEPTION 'Unidade técnica sem servidor habilitado e distinto da autoridade.';END IF;
  st:='fiscalizacao';
 ELSIF a='pending' AND (can_triage OR can_review) THEN st:='pendencia';d.inspection_v99:=NULL;d.fee_review_v100:=NULL;
 ELSIF a='report' AND can_review THEN IF jsonb_array_length(coalesce(d.options_v99->'inspection','[]'::jsonb))>0 AND d.inspection_v99 IS NULL THEN RAISE EXCEPTION 'Registre a vistoria antes do parecer.';END IF;st:='retorno';d.fiscal_report:=note;d.reviewer_id:=p.id;
 ELSIF a IN('approve','reject') AND can_decide THEN
  IF d.fiscal_report IS NULL THEN RAISE EXCEPTION 'Parecer obrigatório ausente.';END IF;
  IF a='approve' AND d.tax_required AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Aguarde a conferência documental do Financeiro ou da dispensa legal.';END IF;
  d.fee_evidence:=CASE WHEN a='approve' AND d.tax_required THEN d.fee_review_v100->>'reference' ELSE NULL END;
  d.decision:=note;d.approved_by:=p.id;IF a='approve' THEN d.verification_v99:=coalesce(d.verification_v99,gen_random_uuid());END IF;st:=CASE WHEN a='approve' THEN 'deferido' ELSE 'indeferido' END;
 ELSIF a='issue' AND can_issue THEN
  IF payload->>'consent' IS DISTINCT FROM 'true' OR public.current_auth_subject() IS NULL OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject() OR coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' OR coalesce(payload->>'reauthEpoch','')!~'^[0-9]{10,11}$' THEN RAISE EXCEPTION 'Confirmação institucional de identidade obrigatória.' USING ERRCODE='42501';END IF;
  IF abs(extract(epoch from clock_timestamp())-(payload->>'reauthEpoch')::bigint)>120 THEN RAISE EXCEPTION 'Confirmação de identidade expirada.' USING ERRCODE='42501';END IF;
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND municipality_id=m AND document_kind='licenca_assinada' AND author_id=p.id;
  IF att.id IS NULL OR att.sha256 IS DISTINCT FROM payload->>'documentHash' THEN RAISE EXCEPTION 'Confira o PDF final antes de confirmar a emissão.';END IF;
  IF d.tax_required AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Conferência financeira pendente.';END IF;
  expires:=nullif(payload->>'validUntil','')::date;
  IF expires IS NULL OR expires<current_date OR(d.end_date IS NOT NULL AND expires>d.end_date) THEN RAISE EXCEPTION 'Informe a validade autorizada, respeitando o período da solicitação.';END IF;
  d.verification_v99:=coalesce(d.verification_v99,gen_random_uuid());d.valid_until:=expires;d.issued_at:=clock_timestamp();d.issued_by:=p.id;st:='emitido';
  signed_snapshot:=jsonb_build_object('requestId',d.id,'municipalityId',m,'protocol',d.protocol_number,'verification',d.verification_v99,'documentHash',att.sha256,'attachmentId',att.id,'validUntil',expires,'issuedAt',d.issued_at,'authorityId',p.id,'authorityName',p.full_name,'decision',d.decision,'note',note,'method','password_reauthenticated_publication');
  signed_hash:=encode(sha256(convert_to(signed_snapshot::text,'UTF8')),'hex');d.publication_v100:=jsonb_build_object('snapshot',signed_snapshot,'sha256',signed_hash);
 ELSE RAISE EXCEPTION 'Movimentação não autorizada para esta etapa.' USING ERRCODE='42501';END IF;
 IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa ou parecer.';END IF;
 UPDATE public.municipal_license_requests_v97 SET status=st,publication_v100=d.publication_v100,fee_review_v100=d.fee_review_v100,verification_v99=d.verification_v99,inspection_v99=d.inspection_v99,protocol_number=d.protocol_number,year=d.year,fiscal_report=d.fiscal_report,reviewer_id=d.reviewer_id,decision=d.decision,approved_by=d.approved_by,fee_evidence=d.fee_evidence,valid_until=d.valid_until,issued_at=d.issued_at,issued_by=d.issued_by,updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);
 RETURN jsonb_build_object('request',to_jsonb(d));
END $f$;
NOTIFY pgrst,'reload schema';
COMMIT;
