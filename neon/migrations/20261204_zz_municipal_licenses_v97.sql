BEGIN;
-- Catálogo referencial: nenhum tipo fica habilitado sem ato/configuração municipal.
CREATE TABLE public.municipal_license_catalog_v97(
 id text PRIMARY KEY,title text NOT NULL,category text NOT NULL,description text NOT NULL,
 documents text[] NOT NULL,suggested text[] NOT NULL,period boolean NOT NULL
);
INSERT INTO public.municipal_license_catalog_v97
SELECT id,title,category,description,documents,suggested,period FROM jsonb_to_recordset('[{"id":"evento","title":"Eventos temporários","category":"Eventos e reuniões","description":"Shows, festas, festivais, congressos e eventos públicos.","documents":["identificacao","plano_evento","anuencia","layout","seguranca","bombeiros","art_rrt","transito","sanitario","limpeza","ruido","seguro","representacao","complementar"],"suggested":["identificacao","plano_evento","anuencia"],"period":true},{"id":"ambulante","title":"Comércio ambulante","category":"Comércio e funcionamento","description":"Venda e prestação de serviços em pontos ou vias autorizados.","documents":["identificacao","endereco","inscricao","layout","veiculo","sanitario","anuencia","representacao","complementar"],"suggested":["identificacao","endereco","layout"],"period":false},{"id":"comida_rua","title":"Comida de rua / food truck","category":"Comércio e funcionamento","description":"Alimentos em veículos, barracas ou equipamentos móveis.","documents":["identificacao","empresa","inscricao","layout","veiculo","sanitario","anuencia","limpeza","representacao","complementar"],"suggested":["identificacao","layout","sanitario"],"period":false},{"id":"comercio_eventual","title":"Comércio eventual","category":"Comércio e funcionamento","description":"Atividade comercial por período determinado.","documents":["identificacao","empresa","inscricao","anuencia","layout","sanitario","representacao","complementar"],"suggested":["identificacao","anuencia"],"period":true},{"id":"feira","title":"Feiras e exposições","category":"Eventos e reuniões","description":"Feiras livres, artesanais, gastronômicas e exposições.","documents":["identificacao","plano_evento","layout","anuencia","seguranca","sanitario","bombeiros","limpeza","transito","representacao","complementar"],"suggested":["identificacao","plano_evento","layout"],"period":true},{"id":"circo_parque","title":"Circos e parques de diversões","category":"Eventos e reuniões","description":"Instalação e funcionamento temporário de atrações.","documents":["identificacao","empresa","anuencia","layout","art_rrt","bombeiros","seguranca","seguro","sanitario","representacao","complementar"],"suggested":["identificacao","anuencia","layout","art_rrt"],"period":true},{"id":"local_reuniao","title":"Local de reunião de público","category":"Eventos e reuniões","description":"Casas de eventos, salões, teatros e espaços de reunião.","documents":["identificacao","empresa","viabilidade","projeto_habite","layout","bombeiros","art_rrt","seguranca","sanitario","representacao","complementar"],"suggested":["identificacao","viabilidade","layout"],"period":false},{"id":"funcionamento","title":"Funcionamento e localização","category":"Comércio e funcionamento","description":"Estabelecimento comercial, industrial ou de serviços.","documents":["identificacao","empresa","inscricao","viabilidade","projeto_habite","anuencia","bombeiros","sanitario","ambiental","representacao","complementar"],"suggested":["identificacao","empresa","viabilidade"],"period":false},{"id":"renovacao","title":"Renovação ou alteração de licença","category":"Comércio e funcionamento","description":"Renovação, alteração de endereço ou atividade licenciada.","documents":["identificacao","empresa","alvara_anterior","viabilidade","bombeiros","sanitario","ambiental","anuencia","representacao","complementar"],"suggested":["identificacao","alvara_anterior"],"period":false},{"id":"publicidade","title":"Anúncios, placas e publicidade","category":"Uso do espaço público","description":"Anúncios indicativos, faixas e publicidade autorizável.","documents":["identificacao","empresa","layout","anuencia","art_rrt","alvara_anterior","representacao","complementar"],"suggested":["identificacao","layout","anuencia"],"period":false},{"id":"area_publica","title":"Uso de área ou logradouro público","category":"Uso do espaço público","description":"Ocupação temporária de praça, calçada ou espaço público.","documents":["identificacao","layout","anuencia","plano_evento","transito","limpeza","seguranca","representacao","complementar"],"suggested":["identificacao","layout"],"period":true},{"id":"interdicao","title":"Interdição temporária de via","category":"Uso do espaço público","description":"Solicitação de bloqueio, desvio ou reserva temporária.","documents":["identificacao","layout","plano_evento","transito","seguranca","representacao","complementar"],"suggested":["identificacao","layout","plano_evento"],"period":true},{"id":"mesas_calcada","title":"Mesas, cadeiras e mobiliário","category":"Uso do espaço público","description":"Ocupação de passeio conforme acessibilidade e posturas.","documents":["identificacao","alvara_anterior","layout","anuencia","viabilidade","representacao","complementar"],"suggested":["identificacao","layout"],"period":false},{"id":"cacamba","title":"Caçamba e ocupação temporária","category":"Uso do espaço público","description":"Instalação de caçamba ou equipamento em via pública.","documents":["identificacao","empresa","layout","veiculo","transito","limpeza","representacao","complementar"],"suggested":["identificacao","layout"],"period":true},{"id":"sanitaria","title":"Licença sanitária","category":"Licenças especiais","description":"Atividades sujeitas à vigilância sanitária municipal.","documents":["identificacao","empresa","inscricao","viabilidade","layout","sanitario","art_rrt","bombeiros","representacao","complementar"],"suggested":["identificacao","empresa"],"period":false},{"id":"ambiental","title":"Licenciamento ambiental municipal","category":"Licenças especiais","description":"Atividades de impacto local, quando de competência municipal.","documents":["identificacao","empresa","viabilidade","layout","ambiental","art_rrt","anuencia","representacao","complementar"],"suggested":["identificacao","ambiental"],"period":false},{"id":"sonoro","title":"Autorização sonora","category":"Licenças especiais","description":"Som amplificado ou atividade sujeita ao controle de ruído.","documents":["identificacao","anuencia","layout","ruido","plano_evento","representacao","complementar"],"suggested":["identificacao","ruido"],"period":true},{"id":"horario","title":"Horário especial de funcionamento","category":"Licenças especiais","description":"Extensão de horário ou funcionamento excepcional.","documents":["identificacao","alvara_anterior","ruido","anuencia","seguranca","representacao","complementar"],"suggested":["identificacao","alvara_anterior"],"period":false},{"id":"transporte","title":"Transporte municipal especial","category":"Licenças especiais","description":"Táxi, escolar ou outra atividade de competência municipal.","documents":["identificacao","empresa","inscricao","veiculo","seguro","complementar","representacao"],"suggested":["identificacao","veiculo"],"period":false}]'::jsonb)
 AS c(id text,title text,category text,description text,documents text[],suggested text[],period boolean);
CREATE TABLE public.municipal_license_policy_v97(
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),kind text NOT NULL REFERENCES public.municipal_license_catalog_v97(id),
 active boolean NOT NULL DEFAULT false,required_kinds text[] NOT NULL,source text NOT NULL,tax_required boolean NOT NULL DEFAULT false,
 updated_by uuid NOT NULL REFERENCES public.profiles(id),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(municipality_id,kind)
);
CREATE TABLE public.municipal_license_requests_v97(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 author_id uuid NOT NULL REFERENCES public.profiles(id),kind text NOT NULL REFERENCES public.municipal_license_catalog_v97(id),
 client_key uuid NOT NULL,protocol_number text,year int,applicant text NOT NULL,title text NOT NULL,address text NOT NULL,
 activity text NOT NULL,start_date date,end_date date,public_estimate int,public_area boolean NOT NULL DEFAULT false,
 food boolean NOT NULL DEFAULT false,structures boolean NOT NULL DEFAULT false,sound boolean NOT NULL DEFAULT false,
 required_kinds text[] NOT NULL,policy_source text NOT NULL,tax_required boolean NOT NULL, status text NOT NULL DEFAULT 'rascunho'
 CHECK(status IN('rascunho','triagem','pendencia','fiscalizacao','retorno','deferido','emitido','indeferido')),
 fiscal_report text,reviewer_id uuid REFERENCES public.profiles(id),decision text,approved_by uuid REFERENCES public.profiles(id),
 fee_evidence text,valid_until date,issued_at timestamptz,issued_by uuid REFERENCES public.profiles(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(municipality_id,author_id,client_key),UNIQUE(municipality_id,protocol_number),
 CHECK(end_date IS NULL OR start_date IS NOT NULL AND end_date>=start_date)
);
CREATE INDEX municipal_license_queue_v97 ON public.municipal_license_requests_v97(municipality_id,status,updated_at DESC,id);
CREATE INDEX municipal_license_owner_v97 ON public.municipal_license_requests_v97(municipality_id,author_id,updated_at DESC,id);
CREATE TABLE public.municipal_license_events_v97(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id uuid NOT NULL REFERENCES public.municipal_license_requests_v97(id),municipality_id uuid NOT NULL REFERENCES public.municipalities(id),actor_id uuid NOT NULL REFERENCES public.profiles(id),actor_name text NOT NULL,action text NOT NULL,detail text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX municipal_license_events_idx_v97 ON public.municipal_license_events_v97(request_id,created_at,id);
CREATE TABLE public.municipal_license_pdfs_v97(id uuid PRIMARY KEY,request_id uuid NOT NULL REFERENCES public.municipal_license_requests_v97(id),municipality_id uuid NOT NULL REFERENCES public.municipalities(id),author_id uuid NOT NULL REFERENCES public.profiles(id),document_kind text NOT NULL,filename text NOT NULL,object_key text NOT NULL UNIQUE,sha256 text NOT NULL CHECK(sha256~'^[a-f0-9]{64}$'),size_bytes int NOT NULL CHECK(size_bytes BETWEEN 6 AND 3000000),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(request_id,document_kind,sha256));
CREATE INDEX municipal_license_pdfs_request_v97 ON public.municipal_license_pdfs_v97(request_id,document_kind);
ALTER TABLE public.municipal_license_catalog_v97 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_license_policy_v97 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_license_requests_v97 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_license_events_v97 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_license_pdfs_v97 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.municipal_license_catalog_v97,public.municipal_license_policy_v97,public.municipal_license_requests_v97,public.municipal_license_events_v97,public.municipal_license_pdfs_v97 FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION public.municipal_license_v97(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE p public.profiles%rowtype; d public.municipal_license_requests_v97%rowtype; c public.municipal_license_catalog_v97%rowtype; pol public.municipal_license_policy_v97%rowtype; att public.municipal_license_pdfs_v97%rowtype;
 dep text; mode text; q text; off int; lim int; rows jsonb; req text[]; k text; note text; nm text; sz int; aid uuid; h text; obj text; key_id uuid; st text; prefix text; official text; expires date; start_on date; end_on date; audience int; can_edit boolean; can_triage boolean; can_review boolean; can_decide boolean; can_issue boolean;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 SELECT upper(code) INTO dep FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 mode:=CASE WHEN p.role='prefeitura_admin' THEN 'admin' WHEN p.role IN('profissional_externo','property_owner','proprietario_consulta') THEN 'externo' WHEN dep='PROT' AND p.role IN('setor_intersetorial','prefeitura_supervisor') THEN 'protocolo' WHEN dep='FISC' AND p.role IN('fiscal','setor_intersetorial','prefeitura_supervisor') THEN 'fiscal' ELSE 'none' END;
 IF mode='none' THEN RAISE EXCEPTION 'Unidade não habilitada para licenciamento.' USING ERRCODE='42501'; END IF;
 IF mode='externo' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Acesso externo',0); END IF;
 IF mode='protocolo' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0); END IF;
 IF mode='fiscal' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Analise tecnica',0); END IF;
 IF a='context' THEN RETURN jsonb_build_object('mode',mode,'catalog',(SELECT jsonb_agg(to_jsonb(ca)||jsonb_build_object('active',coalesce(po.active,false),'requiredKinds',coalesce(po.required_kinds,ca.suggested),'source',po.source,'taxRequired',coalesce(po.tax_required,false)) ORDER BY ca.category,ca.title) FROM public.municipal_license_catalog_v97 ca LEFT JOIN public.municipal_license_policy_v97 po ON po.municipality_id=m AND po.kind=ca.id)); END IF;
 IF a='policy_save' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Configuração restrita ao administrador municipal.' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=payload->>'kind';
  IF c.id IS NULL OR jsonb_typeof(payload->'requiredKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Tipo ou checklist inválido.';END IF;
  SELECT array_agg(DISTINCT value ORDER BY value) INTO req FROM jsonb_array_elements_text(payload->'requiredKinds');
  note:=btrim(coalesce(payload->>'source',''));
  IF req IS NULL OR NOT(req<@c.documents) OR NOT('identificacao'=ANY(req)) OR length(note) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe a norma local e selecione os documentos, incluindo identificação.'; END IF;
  INSERT INTO public.municipal_license_policy_v97(municipality_id,kind,active,required_kinds,source,tax_required,updated_by) VALUES(m,c.id,coalesce((payload->>'active')::boolean,false),req,note,coalesce((payload->>'taxRequired')::boolean,false),p.id)
  ON CONFLICT(municipality_id,kind) DO UPDATE SET active=excluded.active,required_kinds=excluded.required_kinds,source=excluded.source,tax_required=excluded.tax_required,updated_by=excluded.updated_by,updated_at=clock_timestamp();
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='list' THEN
  q:=left(btrim(coalesce(payload->>'search','')),120);off:=greatest(0,least(1000000,coalesce((payload->>'offset')::int,0)));lim:=greatest(1,least(50,coalesce((payload->>'limit')::int,25)));
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.updated_at DESC,x.id),'[]') INTO rows FROM (
   SELECT r.id,r.kind,r.protocol_number,r.status,r.title,r.applicant,r.address,r.updated_at,r.valid_until FROM public.municipal_license_requests_v97 r
   WHERE r.municipality_id=m AND (mode='admin' OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode='fiscal' AND (r.status='fiscalizacao' OR r.reviewer_id IS NOT NULL)))
   AND (coalesce(payload->>'kind','')='' OR r.kind=payload->>'kind') AND (coalesce(payload->>'status','')='' OR r.status=payload->>'status')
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
  IF pol.kind IS NULL THEN RAISE EXCEPTION 'Tipo ainda não habilitado pela Prefeitura.';END IF;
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
   INSERT INTO public.municipal_license_requests_v97(municipality_id,author_id,kind,client_key,applicant,title,address,activity,start_date,end_date,public_estimate,public_area,food,structures,sound,required_kinds,policy_source,tax_required)
   VALUES(m,p.id,c.id,key_id,btrim(payload->>'applicant'),btrim(payload->>'title'),btrim(payload->>'address'),btrim(payload->>'activity'),start_on,end_on,audience,coalesce((payload->>'publicArea')::boolean,false),coalesce((payload->>'food')::boolean,false),coalesce((payload->>'structures')::boolean,false),coalesce((payload->>'sound')::boolean,false),pol.required_kinds,pol.source,pol.tax_required) RETURNING * INTO d;
  ELSE
   UPDATE public.municipal_license_requests_v97 SET applicant=btrim(payload->>'applicant'),title=btrim(payload->>'title'),address=btrim(payload->>'address'),activity=btrim(payload->>'activity'),start_date=start_on,end_date=end_on,public_estimate=audience,public_area=coalesce((payload->>'publicArea')::boolean,false),food=coalesce((payload->>'food')::boolean,false),structures=coalesce((payload->>'structures')::boolean,false),sound=coalesce((payload->>'sound')::boolean,false),updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
  END IF;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,CASE WHEN a='create' THEN 'Solicitação criada.' ELSE 'Dados retificados.' END);
  RETURN jsonb_build_object('request',to_jsonb(d));
 END IF;
 SELECT * INTO d FROM public.municipal_license_requests_v97 r WHERE r.id=(payload->>'id')::uuid AND r.municipality_id=m AND (mode='admin' OR(mode='externo' AND r.author_id=p.id) OR(mode='protocolo' AND(r.status<>'rascunho' OR r.author_id=p.id)) OR(mode='fiscal' AND(r.status='fiscalizacao' OR r.reviewer_id IS NOT NULL))) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Solicitação fora do escopo.' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=d.kind;
 can_edit:=d.author_id=p.id AND mode IN('externo','protocolo') AND d.status IN('rascunho','pendencia');
 can_triage:=mode='protocolo' AND d.status='triagem';
 can_review:=mode='fiscal' AND d.status='fiscalizacao';
 can_decide:=(mode='admin' OR(mode='fiscal' AND p.role='prefeitura_supervisor')) AND d.status='retorno' AND d.reviewer_id IS DISTINCT FROM p.id;
 can_issue:=(mode='admin' OR(mode='fiscal' AND p.role='prefeitura_supervisor')) AND d.status='deferido' AND d.approved_by=p.id;
 IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d),'canEdit',can_edit,'canTriage',can_triage,'canReview',can_review,'canDecide',can_decide,'canIssue',can_issue,'events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id),'[]') FROM public.municipal_license_events_v97 e WHERE e.request_id=d.id AND e.municipality_id=m),'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'filename',x.filename,'size_bytes',x.size_bytes,'sha256',x.sha256,'document_kind',x.document_kind) ORDER BY x.created_at,x.id),'[]') FROM public.municipal_license_pdfs_v97 x WHERE x.request_id=d.id AND x.municipality_id=m AND(x.document_kind<>'licenca_assinada' OR mode<>'externo' OR d.status='emitido')));END IF;
 IF a='read' THEN
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=(payload->>'attachmentId')::uuid AND x.request_id=d.id AND x.municipality_id=m AND(x.document_kind<>'licenca_assinada' OR mode<>'externo' OR d.status='emitido');
  IF att.id IS NULL THEN RAISE EXCEPTION 'Anexo fora do escopo.' USING ERRCODE='42501';END IF;
  RETURN to_jsonb(att);
 END IF;
 IF a IN('authorize_upload','register') THEN
  k:=coalesce(payload->>'documentKind','');nm:=btrim(coalesce(payload->>'filename',''));sz:=(payload->>'sizeBytes')::int;
  IF NOT((can_edit AND k=ANY(c.documents)) OR(can_review AND k='complementar') OR(can_issue AND k='licenca_assinada')) THEN RAISE EXCEPTION 'Anexo não autorizado nesta etapa.' USING ERRCODE='42501';END IF;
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
  IF NOT private.municipal_service_unit_ready_v2(m,'FISC') THEN RAISE EXCEPTION 'Fiscalização sem servidor habilitado.';END IF;
  st:='fiscalizacao';
 ELSIF a='pending' AND (can_triage OR can_review) THEN st:='pendencia';
 ELSIF a='report' AND can_review THEN st:='retorno';d.fiscal_report:=note;d.reviewer_id:=p.id;
 ELSIF a IN('approve','reject') AND can_decide THEN
  IF d.fiscal_report IS NULL THEN RAISE EXCEPTION 'Parecer obrigatório ausente.';END IF;
  IF a='approve' AND d.tax_required AND length(btrim(coalesce(payload->>'feeEvidence',''))) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Registre comprovação da taxa ou fundamento da dispensa.';END IF;
  d.fee_evidence:=CASE WHEN a='approve' AND d.tax_required THEN btrim(payload->>'feeEvidence') ELSE NULL END;
  d.decision:=note;d.approved_by:=p.id;st:=CASE WHEN a='approve' THEN 'deferido' ELSE 'indeferido' END;
 ELSIF a='issue' AND can_issue THEN
  IF NOT EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND municipality_id=m AND document_kind='licenca_assinada' AND author_id=p.id) THEN RAISE EXCEPTION 'Anexe a licença assinada pela autoridade competente.';END IF;
  expires:=nullif(payload->>'validUntil','')::date;
  IF expires IS NULL OR expires<current_date OR(d.end_date IS NOT NULL AND expires>d.end_date) THEN RAISE EXCEPTION 'Informe a validade autorizada, respeitando o período da solicitação.';END IF;
  d.valid_until:=expires;d.issued_at:=clock_timestamp();d.issued_by:=p.id;st:='emitido';
 ELSE RAISE EXCEPTION 'Movimentação não autorizada para esta etapa.' USING ERRCODE='42501';END IF;
 IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa ou parecer.';END IF;
 UPDATE public.municipal_license_requests_v97 SET status=st,protocol_number=d.protocol_number,year=d.year,fiscal_report=d.fiscal_report,reviewer_id=d.reviewer_id,decision=d.decision,approved_by=d.approved_by,fee_evidence=d.fee_evidence,valid_until=d.valid_until,issued_at=d.issued_at,issued_by=d.issued_by,updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);
 RETURN jsonb_build_object('request',to_jsonb(d));
END $f$;
REVOKE ALL ON FUNCTION public.municipal_license_v97(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_license_v97(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
