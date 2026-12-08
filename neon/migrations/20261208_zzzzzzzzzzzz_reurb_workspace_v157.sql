BEGIN;
-- Dedicated fundiário ledger. No mutation of existing project or licensing workflows.
CREATE TABLE IF NOT EXISTS public.municipal_reurb_policy_v157(
 municipality_id uuid PRIMARY KEY REFERENCES public.municipalities(id),
 authority_id uuid NOT NULL REFERENCES public.profiles(id),
 charge_specific boolean NOT NULL DEFAULT false,
 legal_basis text NOT NULL CHECK(length(btrim(legal_basis)) BETWEEN 5 AND 2000),
 updated_by uuid NOT NULL REFERENCES public.profiles(id),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.municipal_reurb_cases_v157(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 author_id uuid NOT NULL REFERENCES public.profiles(id),client_key uuid NOT NULL,
 applicant text NOT NULL CHECK(length(btrim(applicant)) BETWEEN 3 AND 300),
 nucleus text NOT NULL CHECK(length(btrim(nucleus)) BETWEEN 3 AND 300),
 address text NOT NULL CHECK(length(btrim(address)) BETWEEN 3 AND 500),
 registry_ref text NOT NULL DEFAULT '',requested_modality text NOT NULL CHECK(requested_modality IN('S','E','a_classificar')),
 modality text CHECK(modality IN('S','E')),protocol_number text,
 phase text NOT NULL DEFAULT 'rascunho' CHECK(phase IN('rascunho','requerimento','processamento','projeto','saneamento','decisao','aprovado','crf','registrado','indeferido')),
 authority_id uuid REFERENCES public.profiles(id),classification_basis text,decision_basis text,
 fee_cents bigint CHECK(fee_cents BETWEEN 0 AND 10000000000),
 fee_state text NOT NULL DEFAULT 'unclassified' CHECK(fee_state IN('unclassified','not_due','awaiting_guide','awaiting_payment','documented_payment')),
 fee_basis text,guide_reference text,guide_attachment uuid,proof_attachment uuid,proof_sha256 text,fee_reviewer uuid REFERENCES public.profiles(id),
 registry_number text,registry_date date,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(municipality_id,author_id,client_key),UNIQUE(municipality_id,protocol_number),UNIQUE(id,municipality_id),
 CHECK(phase='rascunho' OR protocol_number IS NOT NULL),
 CHECK(fee_state<>'documented_payment' OR (fee_cents>0 AND guide_attachment IS NOT NULL AND proof_attachment IS NOT NULL AND proof_sha256 ~ '^[a-f0-9]{64}$' AND fee_reviewer IS NOT NULL)),
 CHECK(modality IS DISTINCT FROM 'S' OR fee_state='not_due')
);
CREATE TABLE IF NOT EXISTS public.municipal_reurb_documents_v157(
 id uuid PRIMARY KEY,case_id uuid NOT NULL,municipality_id uuid NOT NULL,author_id uuid NOT NULL REFERENCES public.profiles(id),
 document_kind text NOT NULL,filename text NOT NULL,object_key text NOT NULL UNIQUE,
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),size_bytes int NOT NULL CHECK(size_bytes BETWEEN 6 AND 3000000),
 created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(case_id,municipality_id) REFERENCES public.municipal_reurb_cases_v157(id,municipality_id),
 UNIQUE(case_id,document_kind,sha256)
);
CREATE TABLE IF NOT EXISTS public.municipal_reurb_events_v157(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,case_id uuid NOT NULL,municipality_id uuid NOT NULL,
 actor_id uuid NOT NULL REFERENCES public.profiles(id),actor_name text NOT NULL,action text NOT NULL,
 detail text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(case_id,municipality_id) REFERENCES public.municipal_reurb_cases_v157(id,municipality_id)
);
-- Legal checklists are chosen by the municipality and frozen at draft creation.
ALTER TABLE public.municipal_reurb_policy_v157 ADD COLUMN IF NOT EXISTS intake_extra text[] NOT NULL DEFAULT ARRAY[]::text[],ADD COLUMN IF NOT EXISTS require_committee boolean NOT NULL DEFAULT false;
ALTER TABLE public.municipal_reurb_cases_v157 ADD COLUMN IF NOT EXISTS intake_required text[] NOT NULL DEFAULT ARRAY['identificacao','requerimento'],ADD COLUMN IF NOT EXISTS classification_required text[] NOT NULL DEFAULT ARRAY['classificacao'],ADD COLUMN IF NOT EXISTS project_conditions jsonb,ADD COLUMN IF NOT EXISTS title_instrument text;
CREATE UNIQUE INDEX IF NOT EXISTS reurb_v157_guide_ref ON public.municipal_reurb_cases_v157(municipality_id,lower(guide_reference)) WHERE guide_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS reurb_v157_proof_once ON public.municipal_reurb_cases_v157(municipality_id,proof_sha256) WHERE proof_sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS reurb_v157_queue ON public.municipal_reurb_cases_v157(municipality_id,updated_at DESC,id);
ALTER TABLE public.municipal_reurb_policy_v157 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_reurb_cases_v157 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_reurb_documents_v157 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_reurb_events_v157 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.municipal_reurb_policy_v157,public.municipal_reurb_cases_v157,public.municipal_reurb_documents_v157,public.municipal_reurb_events_v157 FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE FUNCTION public.municipal_reurb_v157(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $reurb$
DECLARE p public.profiles%rowtype; c public.municipal_reurb_cases_v157%rowtype; pol public.municipal_reurb_policy_v157%rowtype; doc public.municipal_reurb_documents_v157%rowtype;
 dep text; mode text; rid uuid; key_id uuid; dk text; aid uuid; sz int; nm text; h text; obj text; note text; target_phase text; required_docs text[]; allowed_docs text[]; upload_kinds text[]; extra_intake text[]; conditions jsonb; items jsonb; prefix text; cents bigint; raw_amount numeric; is_author boolean; is_authority boolean; may_upload boolean; off int; term text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501';END IF;
 SELECT upper(code) INTO dep FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 mode:=CASE WHEN p.role='prefeitura_admin' THEN 'admin'
 WHEN p.role IN('profissional_externo','property_owner','proprietario_consulta') THEN 'externo'
 WHEN dep='HAB' AND p.role IN('prefeitura_supervisor','analista','setor_intersetorial','fiscal') THEN 'habitacao'
 WHEN dep='PROT' AND p.role IN('setor_intersetorial','prefeitura_supervisor') THEN 'protocolo'
 WHEN dep IN('FIN','TRIB') AND p.role IN('financeiro','setor_intersetorial','prefeitura_supervisor') THEN 'financeiro' ELSE 'none' END;
 IF mode='none' THEN RAISE EXCEPTION 'Unidade não habilitada para regularização fundiária.' USING ERRCODE='42501';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,'module:'||CASE mode WHEN 'admin' THEN 'Configurações' WHEN 'externo' THEN 'Acesso externo' WHEN 'financeiro' THEN 'Financeiro' WHEN 'habitacao' THEN 'Analise tecnica' ELSE 'Protocolo digital' END,0);
 SELECT * INTO pol FROM public.municipal_reurb_policy_v157 WHERE municipality_id=m;
 IF a='context' THEN
 RETURN jsonb_build_object('mode',mode,'configured',pol.municipality_id IS NOT NULL,'unitRegistered',EXISTS(SELECT 1 FROM public.departments d WHERE d.municipality_id=m AND upper(d.code)='HAB' AND d.is_active),'parents',CASE WHEN mode='admin' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'code',d.code) ORDER BY d.name),'[]'::jsonb) FROM public.departments d WHERE d.municipality_id=m AND d.is_active AND d.unit_type IN('secretaria','diretoria','departamento','coordenadoria','unidade') AND upper(coalesce(d.code,''))<>'HAB') ELSE '[]'::jsonb END,'policy',CASE WHEN mode='admin' THEN to_jsonb(pol) ELSE NULL END,'authorities',CASE WHEN mode='admin' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',q.full_name) ORDER BY q.full_name),'[]'::jsonb) FROM public.profiles q JOIN public.departments d ON d.id=q.department_id AND d.municipality_id=m AND d.is_active AND upper(d.code)='HAB' WHERE q.municipality_id=m AND q.role='prefeitura_supervisor' AND q.account_status='active' AND q.deleted_at IS NULL) ELSE '[]'::jsonb END);
 END IF;
 IF a='create_unit' THEN
 IF mode<>'admin' THEN RAISE EXCEPTION 'Cadastro institucional restrito.' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM public.departments d WHERE d.municipality_id=m AND (upper(btrim(d.code))='HAB' OR lower(btrim(d.name))='habitação e regularização fundiária')) THEN RAISE EXCEPTION 'Habitação já cadastrada. Confira a unidade no organograma.';END IF;
 aid:=nullif(payload->>'parentId','')::uuid;
 IF aid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.departments d WHERE d.id=aid AND d.municipality_id=m AND d.is_active AND d.unit_type IN('secretaria','diretoria','departamento','coordenadoria','unidade') AND NOT public.is_municipal_ti_department_v1(m,d.id)) THEN RAISE EXCEPTION 'Unidade superior inválida.';END IF;
 PERFORM public.upsert_municipal_department_v1(m,NULL,'Habitação e Regularização Fundiária','HAB','Política habitacional e regularização fundiária.',NULL,NULL,aid,'departamento',134,true);
 RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='save_policy' THEN
 IF mode<>'admin' THEN RAISE EXCEPTION 'Configuração restrita à administração.' USING ERRCODE='42501';END IF;
 aid:=(payload->>'authorityId')::uuid;note:=btrim(coalesce(payload->>'legalBasis',''));
 IF NOT EXISTS(SELECT 1 FROM public.profiles q JOIN public.departments d ON d.id=q.department_id AND d.municipality_id=m AND d.is_active AND upper(d.code)='HAB' WHERE q.id=aid AND q.municipality_id=m AND q.role='prefeitura_supervisor' AND q.account_status='active' AND q.deleted_at IS NULL) OR length(note) NOT BETWEEN 5 AND 2000 OR jsonb_typeof(payload->'chargeSpecific') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Informe autoridade de Habitação e fundamento legal.';END IF;
 IF jsonb_typeof(payload->'intakeExtra') IS DISTINCT FROM 'array' OR jsonb_typeof(payload->'requireCommittee') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Checklist municipal não confirmado.';END IF;
 SELECT coalesce(array_agg(DISTINCT k ORDER BY k),ARRAY[]::text[]) INTO extra_intake FROM jsonb_array_elements_text(payload->'intakeExtra') k;
 IF NOT (extra_intake <@ ARRAY['foto_aerea','lista_requerentes','matricula','representacao','iptu']::text[]) THEN RAISE EXCEPTION 'Categoria de protocolo não permitida.';END IF;
 INSERT INTO public.municipal_reurb_policy_v157(municipality_id,authority_id,charge_specific,legal_basis,updated_by,intake_extra,require_committee) VALUES(m,aid,(payload->>'chargeSpecific')::boolean,note,p.id,extra_intake,(payload->>'requireCommittee')::boolean) ON CONFLICT(municipality_id) DO UPDATE SET authority_id=excluded.authority_id,charge_specific=excluded.charge_specific,legal_basis=excluded.legal_basis,updated_by=p.id,updated_at=now(),intake_extra=excluded.intake_extra,require_committee=excluded.require_committee;
 RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='list' THEN
 off:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));term:=left(btrim(coalesce(payload->>'search','')),200);
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.updated_at DESC,q.id),'[]'::jsonb) INTO items FROM
 (SELECT id,nucleus,applicant,address,requested_modality,modality,phase,protocol_number,fee_state,updated_at FROM public.municipal_reurb_cases_v157 t WHERE t.municipality_id=m AND
 (t.author_id=p.id OR (mode IN('admin','habitacao','protocolo') AND t.phase<>'rascunho') OR (mode='financeiro' AND t.modality='E' AND t.fee_cents>0))
 AND (term='' OR t.nucleus ILIKE '%'||term||'%' OR t.protocol_number ILIKE '%'||term||'%') ORDER BY t.updated_at DESC,t.id LIMIT 31 OFFSET off) q;
 RETURN jsonb_build_object('rows',items);
 END IF;
 IF a='create' THEN
 IF mode NOT IN('externo','habitacao','protocolo') OR pol.municipality_id IS NULL THEN RAISE EXCEPTION 'Abertura indisponível: confirme a configuração municipal.';END IF;
 key_id:=(payload->>'clientKey')::uuid;
 IF key_id IS NULL THEN RAISE EXCEPTION 'Identificador de solicitação obrigatório.';END IF;
 INSERT INTO public.municipal_reurb_cases_v157(municipality_id,author_id,client_key,applicant,nucleus,address,registry_ref,requested_modality,intake_required,classification_required)
 VALUES(m,p.id,key_id,btrim(payload->>'applicant'),btrim(payload->>'nucleus'),btrim(payload->>'address'),left(coalesce(payload->>'registryRef',''),300),payload->>'requestedModality',ARRAY['identificacao','requerimento']||pol.intake_extra,CASE WHEN pol.require_committee THEN ARRAY['classificacao','parecer_comite'] ELSE ARRAY['classificacao'] END)
 ON CONFLICT(municipality_id,author_id,client_key) DO NOTHING RETURNING * INTO c;
 IF c.id IS NULL THEN SELECT * INTO c FROM public.municipal_reurb_cases_v157 WHERE municipality_id=m AND author_id=p.id AND client_key=key_id; RETURN jsonb_build_object('ok',true,'id',c.id);END IF;
 INSERT INTO public.municipal_reurb_events_v157(case_id,municipality_id,actor_id,actor_name,action,detail) VALUES(c.id,m,p.id,p.full_name,'create','Rascunho criado.');
 RETURN jsonb_build_object('ok',true,'id',c.id);
 END IF;
 rid:=(payload->>'id')::uuid;
 SELECT * INTO c FROM public.municipal_reurb_cases_v157 WHERE id=rid AND municipality_id=m FOR UPDATE;
 IF c.id IS NULL OR NOT (c.author_id=p.id OR (mode IN('admin','habitacao','protocolo') AND c.phase<>'rascunho') OR (mode='financeiro' AND c.modality='E' AND c.fee_cents>0)) THEN RAISE EXCEPTION 'Expediente não autorizado.' USING ERRCODE='42501';END IF;
 is_author:=c.author_id=p.id;is_authority:=mode='habitacao' AND p.role='prefeitura_supervisor' AND p.id=pol.authority_id AND (c.authority_id IS NULL OR c.authority_id=p.id);
 allowed_docs:=ARRAY['identificacao','requerimento','representacao','matricula','iptu','foto_aerea','lista_requerentes','parecer_comite','levantamento','art_rrt','projeto_urbanistico','memorial','diagnostico','estudo_risco','estudo_ambiental','cronograma','termo_compromisso','notificacoes','classificacao','parecer','decisao','crf','registro_cartorio','guia_protocolo','comprovante_protocolo','ocupantes','complementar'];
 dk:=coalesce(payload->>'documentKind','');
 SELECT coalesce(array_agg(kind),ARRAY[]::text[]) INTO upload_kinds FROM unnest(allowed_docs) kind WHERE c.phase NOT IN('registrado','indeferido') AND CASE
 WHEN kind='guia_protocolo' THEN mode='financeiro' AND NOT is_author AND c.fee_state='awaiting_guide'
 WHEN kind='comprovante_protocolo' THEN is_author AND c.fee_state='awaiting_payment'
 WHEN kind='classificacao' THEN is_authority AND c.phase='requerimento'
 WHEN kind='parecer_comite' THEN mode='habitacao' AND c.phase='requerimento'
 WHEN kind='decisao' THEN is_authority AND c.phase='decisao'
 WHEN kind='crf' THEN is_authority AND c.phase='aprovado'
 WHEN kind='registro_cartorio' THEN mode='habitacao' AND c.phase='crf'
 WHEN kind IN('ocupantes','termo_compromisso','cronograma') AND c.phase='aprovado' THEN mode='habitacao'
 WHEN kind IN('notificacoes','parecer') THEN mode='habitacao' AND c.phase IN('processamento','projeto','saneamento','decisao')
 ELSE (is_author OR mode='habitacao') AND c.phase IN('rascunho','requerimento','processamento','projeto','saneamento') END;
 IF a='detail' THEN
 RETURN jsonb_build_object('request',CASE WHEN mode='financeiro' THEN to_jsonb(c)-ARRAY['classification_basis','decision_basis','registry_ref','registry_number','registry_date'] ELSE to_jsonb(c) END,'allowedUploadKinds',upload_kinds,'canSubmit',is_author AND c.phase='rascunho','canReview',mode='habitacao','canDecide',is_authority AND NOT is_author,'canFinance',mode='financeiro' AND NOT is_author,'canUpload',c.phase NOT IN('registrado','indeferido') AND (is_author OR mode IN('habitacao','financeiro')),
 'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'filename',d.filename,'document_kind',d.document_kind,'size_bytes',d.size_bytes,'sha256',d.sha256) ORDER BY d.created_at),'[]'::jsonb) FROM public.municipal_reurb_documents_v157 d WHERE d.case_id=c.id AND d.municipality_id=m AND (mode<>'financeiro' OR d.document_kind IN('guia_protocolo','comprovante_protocolo'))),
 'events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id),'[]'::jsonb) FROM public.municipal_reurb_events_v157 e WHERE e.case_id=c.id AND e.municipality_id=m AND (mode<>'financeiro' OR e.action IN('guide','review_fee','classify'))));
 END IF;
 IF a='read' THEN
 SELECT * INTO doc FROM public.municipal_reurb_documents_v157 WHERE id=(payload->>'attachmentId')::uuid AND case_id=c.id AND municipality_id=m AND (mode<>'financeiro' OR document_kind IN('guia_protocolo','comprovante_protocolo'));
 IF doc.id IS NULL THEN RAISE EXCEPTION 'Anexo não autorizado.' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('object_key',doc.object_key,'sha256',doc.sha256,'size_bytes',doc.size_bytes,'filename',doc.filename);
 END IF;
 IF a IN('authorize_upload','register') THEN
 may_upload:=dk=ANY(upload_kinds);
 IF may_upload IS DISTINCT FROM true THEN RAISE EXCEPTION 'Anexo não autorizado nesta etapa.' USING ERRCODE='42501';END IF;
 nm:=btrim(coalesce(payload->>'filename',''));sz:=(payload->>'sizeBytes')::int;
 IF length(nm) NOT BETWEEN 1 AND 180 OR lower(nm) NOT LIKE '%.pdf' OR nm ~ E'[\\\\/\\r\\n]' OR sz IS NULL OR sz NOT BETWEEN 6 AND 3000000 THEN RAISE EXCEPTION 'PDF inválido.';END IF;
 IF (SELECT count(*) FROM public.municipal_reurb_documents_v157 WHERE case_id=c.id)>=20 THEN RAISE EXCEPTION 'Limite de 20 anexos por requerimento.';END IF;
 IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true);END IF;
 IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado.' USING ERRCODE='42501';END IF;
 aid:=(payload->>'attachmentId')::uuid;h:=payload->>'sha256';obj:=payload->>'objectKey';
 IF aid IS NULL OR h IS NULL OR h!~'^[a-f0-9]{64}$' OR obj IS DISTINCT FROM 'municipalities/'||m||'/service-pdfs/'||c.id||'/'||aid||'.pdf' THEN RAISE EXCEPTION 'Identidade do anexo inválida.';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',sz);
 INSERT INTO public.municipal_reurb_documents_v157(id,case_id,municipality_id,author_id,document_kind,filename,object_key,sha256,size_bytes) VALUES(aid,c.id,m,p.id,dk,nm,obj,h,sz) ON CONFLICT(case_id,document_kind,sha256) DO NOTHING RETURNING * INTO doc;
 IF doc.id IS NOT NULL THEN INSERT INTO public.municipal_reurb_events_v157(case_id,municipality_id,actor_id,actor_name,action,detail) VALUES(c.id,m,p.id,p.full_name,'attachment',dk||': '||nm); UPDATE public.municipal_reurb_cases_v157 SET updated_at=now() WHERE id=c.id; END IF;
 RETURN jsonb_build_object('ok',true);
 END IF;
 note:=btrim(coalesce(payload->>'note',''));IF length(note)>3000 THEN RAISE EXCEPTION 'Observação excede o limite.';END IF;
 required_docs:=ARRAY[]::text[];
 IF a='submit' AND is_author AND c.phase='rascunho' THEN
 required_docs:=c.intake_required;target_phase:='requerimento';
 ELSIF a='classify' AND is_authority AND NOT is_author AND c.phase='requerimento' THEN
 IF coalesce(payload->>'modality','') NOT IN('S','E') OR length(note)<5 THEN RAISE EXCEPTION 'Classificação e fundamento obrigatórios.';END IF;
 required_docs:=c.classification_required;target_phase:='processamento';
 ELSIF a='guide' AND mode='financeiro' AND NOT is_author AND c.fee_state='awaiting_guide' THEN
 aid:=(payload->>'attachmentId')::uuid;
 SELECT * INTO doc FROM public.municipal_reurb_documents_v157 WHERE id=aid AND case_id=c.id AND document_kind='guia_protocolo';
 IF doc.id IS NULL OR length(btrim(coalesce(payload->>'reference',''))) NOT BETWEEN 3 AND 150 OR (payload->>'amountCents')::bigint IS DISTINCT FROM c.fee_cents THEN RAISE EXCEPTION 'Vincule guia original com valor exato.';END IF;
 IF EXISTS(SELECT 1 FROM public.municipal_protocol_fee_v141 f WHERE f.municipality_id=m AND lower(f.guide_reference)=lower(btrim(payload->>'reference'))) THEN RAISE EXCEPTION 'Referência já utilizada.';END IF;
 UPDATE public.municipal_reurb_cases_v157 SET guide_attachment=aid,guide_reference=btrim(payload->>'reference'),fee_state='awaiting_payment',updated_at=now() WHERE id=c.id;
 ELSIF a='review_fee' AND mode='financeiro' AND NOT is_author AND c.fee_state='awaiting_payment' THEN
 aid:=(payload->>'attachmentId')::uuid;
 SELECT * INTO doc FROM public.municipal_reurb_documents_v157 WHERE id=aid AND case_id=c.id AND document_kind='comprovante_protocolo';
 IF doc.id IS NULL OR (payload->>'amountCents')::bigint IS DISTINCT FROM c.fee_cents OR length(note)<5 THEN RAISE EXCEPTION 'Conferência documental e valor exato obrigatórios.';END IF;
 IF EXISTS(SELECT 1 FROM public.municipal_protocol_fee_v141 f WHERE f.municipality_id=m AND f.proof_sha256=doc.sha256) THEN RAISE EXCEPTION 'Comprovante já utilizado.';END IF;
 UPDATE public.municipal_reurb_cases_v157 SET proof_attachment=aid,proof_sha256=doc.sha256,fee_reviewer=p.id,fee_state='documented_payment',updated_at=now() WHERE id=c.id;
 ELSIF a='advance' AND mode='habitacao' AND length(note)>=5 THEN
 CASE c.phase
 WHEN 'processamento' THEN IF c.fee_state NOT IN('not_due','documented_payment') THEN RAISE EXCEPTION 'Taxa de protocolo pendente.';END IF;required_docs:=ARRAY['notificacoes'];target_phase:='projeto';
 WHEN 'projeto' THEN
 conditions:=payload->'projectConditions';
 IF jsonb_typeof(conditions) IS DISTINCT FROM 'object' OR jsonb_typeof(conditions->'risk') IS DISTINCT FROM 'boolean' OR jsonb_typeof(conditions->'environment') IS DISTINCT FROM 'boolean' OR jsonb_typeof(conditions->'infrastructure') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Confirme a aplicabilidade de risco, ambiente e infraestrutura.';END IF;
 required_docs:=ARRAY['levantamento','art_rrt','projeto_urbanistico','memorial','diagnostico']
 ||CASE WHEN (conditions->>'risk')::boolean THEN ARRAY['estudo_risco'] ELSE ARRAY[]::text[] END
 ||CASE WHEN (conditions->>'environment')::boolean THEN ARRAY['estudo_ambiental'] ELSE ARRAY[]::text[] END
 ||CASE WHEN (conditions->>'infrastructure')::boolean THEN ARRAY['cronograma','termo_compromisso'] ELSE ARRAY[]::text[] END;
 target_phase:='saneamento';
 WHEN 'saneamento' THEN required_docs:=ARRAY['parecer'];target_phase:='decisao';
 ELSE RAISE EXCEPTION 'Etapa não permite avanço técnico.';END CASE;
 ELSIF a='approve' AND is_authority AND NOT is_author AND c.phase='decisao' AND length(note)>=5 THEN
 IF coalesce(payload->>'titleInstrument','') NOT IN('legitimacao_fundiaria','legitimacao_posse','outro') THEN RAISE EXCEPTION 'Informe o instrumento de titulação.';END IF;
 required_docs:=ARRAY['decisao'];target_phase:='aprovado';
 ELSIF a='reject' AND is_authority AND NOT is_author AND c.phase='decisao' AND length(note)>=5 THEN required_docs:=ARRAY['decisao'];target_phase:='indeferido';
 ELSIF a='issue_crf' AND is_authority AND NOT is_author AND c.phase='aprovado' AND length(note)>=5 THEN
 PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);required_docs:=ARRAY['crf']||CASE WHEN c.title_instrument IN('legitimacao_fundiaria','legitimacao_posse') THEN ARRAY['ocupantes'] ELSE ARRAY[]::text[] END;target_phase:='crf';
 ELSIF a='register_cartorio' AND mode='habitacao' AND c.phase='crf' AND length(note)>=5 THEN
 IF length(btrim(coalesce(payload->>'registryNumber',''))) NOT BETWEEN 3 AND 200 OR (payload->>'registryDate')::date IS NULL OR (payload->>'registryDate')::date>current_date THEN RAISE EXCEPTION 'Informe registro cartorial válido.';END IF;
 required_docs:=ARRAY['registro_cartorio'];target_phase:='registrado';
 ELSE RAISE EXCEPTION 'Operação não autorizada nesta etapa.' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM unnest(required_docs) k WHERE NOT EXISTS(SELECT 1 FROM public.municipal_reurb_documents_v157 d WHERE d.case_id=c.id AND d.document_kind=k)) THEN RAISE EXCEPTION 'Documentação da etapa incompleta.';END IF;
 IF a='submit' THEN
 PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);PERFORM public.assert_municipality_entitlement_v1(m,'processes',1);
 SELECT nullif(btrim(ms.protocol_prefix),'') INTO prefix FROM public.municipality_settings ms WHERE ms.municipality_id=m LIMIT 1;
 UPDATE public.municipal_reurb_cases_v157 SET protocol_number=public.next_tenant_protocol_number(m,coalesce(prefix,'PM'),extract(year from current_date)::int),phase=target_phase,updated_at=now() WHERE id=c.id;
 ELSIF a='classify' THEN
 cents:=0;
 IF payload->>'modality'='E' AND pol.charge_specific THEN
 SELECT taxa_protocolo INTO raw_amount FROM public.tenant_settings WHERE tenant_id=m;
 IF raw_amount IS NULL OR raw_amount<=0 OR raw_amount>100000000 OR raw_amount<>round(raw_amount,2) THEN RAISE EXCEPTION 'Valor geral da taxa não configurado.';END IF;
 cents:=(raw_amount*100)::bigint;
 END IF;
 UPDATE public.municipal_reurb_cases_v157 SET modality=payload->>'modality',authority_id=p.id,classification_basis=note,fee_basis=pol.legal_basis,fee_cents=cents,fee_state=CASE WHEN cents>0 THEN 'awaiting_guide' ELSE 'not_due' END,phase=target_phase,updated_at=now() WHERE id=c.id;
 ELSIF a='register_cartorio' THEN UPDATE public.municipal_reurb_cases_v157 SET phase=target_phase,registry_number=btrim(payload->>'registryNumber'),registry_date=(payload->>'registryDate')::date,updated_at=now() WHERE id=c.id;
 ELSIF target_phase IS NOT NULL THEN UPDATE public.municipal_reurb_cases_v157 SET phase=target_phase,decision_basis=CASE WHEN a IN('approve','reject') THEN note ELSE decision_basis END,project_conditions=CASE WHEN a='advance' AND c.phase='projeto' THEN jsonb_build_object('risk',(conditions->>'risk')::boolean,'environment',(conditions->>'environment')::boolean,'infrastructure',(conditions->>'infrastructure')::boolean) ELSE project_conditions END,title_instrument=CASE WHEN a='approve' THEN payload->>'titleInstrument' ELSE title_instrument END,updated_at=now() WHERE id=c.id;END IF;
 INSERT INTO public.municipal_reurb_events_v157(case_id,municipality_id,actor_id,actor_name,action,detail) VALUES(c.id,m,p.id,p.full_name,a,coalesce(nullif(note,''),CASE a WHEN 'guide' THEN 'Guia original vinculada; pagamento pendente.' WHEN 'submit' THEN 'Requerimento protocolado.' ELSE 'Operação registrada.' END));
 RETURN jsonb_build_object('ok',true);
END $reurb$;
REVOKE ALL ON FUNCTION public.municipal_reurb_v157(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_reurb_v157(uuid,text,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.municipal_ti_login_context_v1(m uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE p public.profiles%rowtype; is_ti boolean; allowed boolean; service_mode text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL THEN RAISE EXCEPTION 'Vínculo municipal não confirmado.' USING ERRCODE='42501'; END IF;
 is_ti:=coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false);
 allowed:=NOT is_ti OR p.role='prefeitura_admin' OR public.municipal_ti_support_v1(m,p.id);
 SELECT CASE WHEN upper(d.code)='FISC' AND p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor') THEN 'fiscal' WHEN upper(d.code)='IPTU' AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor','fiscal') THEN 'cadastro' ELSE NULL END INTO service_mode FROM public.departments d WHERE d.id=p.department_id AND d.municipality_id=m AND d.is_active;
 RETURN jsonb_build_object('isTi',is_ti,'allowed',allowed,'serviceMode',service_mode,'housing',EXISTS(SELECT 1 FROM public.departments d WHERE d.id=p.department_id AND d.municipality_id=m AND d.is_active AND upper(d.code)='HAB' AND p.role IN('prefeitura_supervisor','analista','setor_intersetorial','fiscal')));
END $function$;
COMMIT;
