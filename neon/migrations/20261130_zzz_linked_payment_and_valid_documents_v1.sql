-- Enforce consistent settlement state for modern linked guides; preserve unrelated legacy rows.
BEGIN;
ALTER TABLE public.payment_guides ADD CONSTRAINT payment_guides_linked_settlement_consistent_v1 CHECK (process_id IS NULL OR coalesce(paid,false) = (lower(btrim(coalesce(status,''))) IN ('compensada','confirmed','paid','pago','confirmado'))) NOT VALID;
ALTER TABLE public.payment_guides VALIDATE CONSTRAINT payment_guides_linked_settlement_consistent_v1;
CREATE OR REPLACE FUNCTION public.evaluate_automatic_protocol_triage_v1(_process_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
 _p public.processes%rowtype;
 _property public.properties%rowtype;
 _missing text[] := ARRAY[]::text[];
 _type text;
 _count int;
 _required_missing int;
 _detail text;
 _department text;
 _previous public.process_status;
 _target uuid;
 _guide_paid boolean;
 _is_approval boolean;
 _is_habite boolean;
 _note text;
 _doc_count integer;
BEGIN
 SELECT * INTO _p FROM public.processes WHERE id=_process_id FOR UPDATE;
 IF _p.id IS NULL THEN RETURN jsonb_build_object('status','not_found'); END IF;
 -- Never touch drafts, settled workflows, existing dispatches, or unconfirmed payments.
 IF _p.officialized_at IS NULL OR _p.status NOT IN
    ('triagem'::public.process_status,'pendencia_documental'::public.process_status)
    OR _p.triage_status='concluido' THEN
   RETURN jsonb_build_object('status','not_eligible');
 END IF;
 SELECT EXISTS (
   SELECT 1 FROM public.payment_guides g
   WHERE g.process_id=_p.id AND g.guide_kind='protocolo'
     AND (g.paid IS TRUE OR lower(coalesce(g.status,'')) IN ('compensada','confirmed','paid','pago','confirmado'))
 ) INTO _guide_paid;
 IF NOT _guide_paid THEN RETURN jsonb_build_object('status','awaiting_payment'); END IF;
 IF EXISTS (SELECT 1 FROM public.interdepartmental_dispatches d
            WHERE d.process_id=_p.id AND public.operational_area_from_label(d.to_department)='analise') THEN
    RETURN jsonb_build_object('status','already_dispatched');
 END IF;
 _type:=lower(coalesce(_p.process_type,''));
 _is_habite:=_type ~ '(habite[- ]?se|ocupac[aã]o)';
 _is_approval:=NOT _is_habite AND _type ~ '(aprov|licenciament|arquitet|projeto)';
 SELECT * INTO _property FROM public.properties WHERE id=_p.property_id;
 IF nullif(btrim(coalesce(_p.title,'')),'') IS NULL OR lower(btrim(coalesce(_p.title,''))) IN ('não informado','nao informado') THEN
   _missing:=array_append(_missing,'Informe o título da solicitação.');
 END IF;
 IF _is_approval OR _is_habite THEN
   IF nullif(btrim(coalesce(_property.address,'')),'') IS NULL
      OR lower(btrim(coalesce(_property.address,''))) IN ('nao informado','não informado','endereço não informado') THEN
     _missing:=array_append(_missing,'Informe o endereço completo do imóvel.');
   END IF;
   IF coalesce(_property.area_m2,0)<=0 THEN _missing:=array_append(_missing,'Informe a área do imóvel/obra em m².'); END IF;
   IF NOT EXISTS (SELECT 1 FROM public.process_parties pp
                  WHERE pp.process_id=_p.id AND pp.party_type='proprietario'
                    AND nullif(btrim(coalesce(pp.display_name,'')),'') IS NOT NULL
                    AND lower(btrim(pp.display_name)) NOT IN ('não informado','nao informado')) THEN
     _missing:=array_append(_missing,'Informe o proprietário do imóvel.');
   END IF;
   IF NOT EXISTS (SELECT 1 FROM public.process_parties pp
                  WHERE pp.process_id=_p.id AND pp.party_type='profissional_externo'
                    AND nullif(btrim(coalesce(pp.display_name,'')),'') IS NOT NULL
                    AND lower(btrim(pp.display_name)) NOT IN ('não informado','nao informado')) THEN
     _missing:=array_append(_missing,'Informe o responsável técnico do projeto.');
   END IF;
 END IF;
 SELECT count(*) INTO _doc_count FROM public.process_documents d
 WHERE d.process_id=_p.id AND d.is_valid IS TRUE AND d.invalidated_at IS NULL
   AND nullif(btrim(coalesce(d.file_path,'')),'') IS NOT NULL
   AND d.file_path NOT LIKE 'pending/%'
   AND (coalesce(d.file_size_bytes,1)>0);
 IF _is_approval THEN
   IF NOT EXISTS (SELECT 1 FROM public.process_documents d WHERE d.process_id=_p.id
     AND d.is_valid IS TRUE AND d.invalidated_at IS NULL AND d.is_required IS TRUE AND d.file_path NOT LIKE 'pending/%'
     AND nullif(btrim(coalesce(d.file_path,'')),'') IS NOT NULL
     AND coalesce(d.file_size_bytes,1)>0 AND lower(d.title)~'projeto arquitet[oô]nico') THEN
     _missing:=array_append(_missing,'Anexe o Projeto Arquitetônico.');
   END IF;
   IF NOT EXISTS (SELECT 1 FROM public.process_documents d WHERE d.process_id=_p.id
     AND d.is_valid IS TRUE AND d.invalidated_at IS NULL AND d.is_required IS TRUE AND d.file_path NOT LIKE 'pending/%'
     AND nullif(btrim(coalesce(d.file_path,'')),'') IS NOT NULL
     AND coalesce(d.file_size_bytes,1)>0 AND lower(d.title)~'memorial descritivo') THEN
     _missing:=array_append(_missing,'Anexe o Memorial Descritivo.');
   END IF;
   IF NOT EXISTS (SELECT 1 FROM public.process_documents d WHERE d.process_id=_p.id
     AND d.is_valid IS TRUE AND d.invalidated_at IS NULL AND d.is_required IS TRUE AND d.file_path NOT LIKE 'pending/%'
     AND nullif(btrim(coalesce(d.file_path,'')),'') IS NOT NULL
     AND coalesce(d.file_size_bytes,1)>0 AND lower(d.title)~'(^|[^a-z])(art|rrt)([^a-z]|$)') THEN
     _missing:=array_append(_missing,'Anexe a ART/RRT.');
   END IF;
   IF NOT EXISTS (SELECT 1 FROM public.process_documents d WHERE d.process_id=_p.id
     AND d.is_valid IS TRUE AND d.invalidated_at IS NULL AND d.is_required IS TRUE AND d.file_path NOT LIKE 'pending/%'
     AND nullif(btrim(coalesce(d.file_path,'')),'') IS NOT NULL
     AND coalesce(d.file_size_bytes,1)>0 AND lower(d.title)~'(matr[ií]cula|escritura)') THEN
     _missing:=array_append(_missing,'Anexe a Escritura/Matrícula.');
   END IF;
 ELSIF _doc_count=0 THEN
   _missing:=array_append(_missing,'Anexe a documentação obrigatória deste serviço.');
 END IF;
 -- Do not ignore a configured mandatory slot whose current file is absent.
 SELECT count(*) INTO _required_missing FROM public.process_documents d
 WHERE d.process_id=_p.id AND d.is_required IS TRUE AND d.is_valid IS TRUE AND d.invalidated_at IS NULL
   AND (nullif(btrim(coalesce(d.file_path,'')),'') IS NULL
        OR d.file_path LIKE 'pending/%' OR coalesce(d.file_size_bytes,1)<=0);
 IF _required_missing>0 THEN
   _missing:=array_append(_missing,format('Há %s anexo(s) obrigatório(s) sem arquivo válido.',_required_missing));
 END IF;
 _previous:=_p.status;
 IF coalesce(array_length(_missing,1),0)>0 THEN
   _detail:=left(array_to_string(_missing,' '),1900);
   _note:='Triagem automática — correção necessária: '||_detail;
   IF _p.status='pendencia_documental'::public.process_status AND _p.triage_notes=_note THEN
     RETURN jsonb_build_object('status','waiting_correction','missing',to_jsonb(_missing),'changed',false);
   END IF;
   UPDATE public.processes
      SET status='pendencia_documental'::public.process_status,
          triage_status='recebido',
          triage_assigned_to=NULL,triage_notes=_note,
          current_department='Profissional externo',current_queue='Correção documental',
          process_checkpoint='Aguardando correção do profissional — triagem automática',
          sla_stage='Correção documental do profissional',updated_at=clock_timestamp()
    WHERE id=_p.id;
   INSERT INTO public.process_audit_entries
     (tenant_id,municipality_id,process_id,category,title,detail,visible_to_external,created_at)
    VALUES(_p.tenant_id,coalesce(_p.municipality_id,_p.tenant_id),_p.id,
      'sistema','Triagem automática — correção solicitada',_detail,true,clock_timestamp());
   INSERT INTO public.process_movements
    (tenant_id,municipality_id,process_id,movement_type,from_status,to_status,description,visible_to_external,created_at)
    VALUES(_p.tenant_id,coalesce(_p.municipality_id,_p.tenant_id),_p.id,
      'triagem_automatica',_previous,'pendencia_documental'::public.process_status,_detail,true,clock_timestamp());
   SELECT COALESCE(
     (SELECT pp.profile_id FROM public.process_parties pp JOIN public.profiles pf ON pf.id=pp.profile_id
      WHERE pp.process_id=_p.id AND pp.party_type='profissional_externo' AND pf.role='profissional_externo'
      AND pf.account_status='active' AND pf.deleted_at IS NULL LIMIT 1),
     (SELECT pf.id FROM public.profiles pf WHERE pf.id=_p.created_by_profile_id
      AND pf.role='profissional_externo' AND pf.account_status='active' AND pf.deleted_at IS NULL)
   ) INTO _target;
   -- Um único alerta na devolução inicial; uploads parciais apenas atualizam
   -- o checklist e o histórico, evitando notificações repetidas por arquivo.
   IF _target IS NOT NULL AND _previous<>'pendencia_documental'::public.process_status THEN
     PERFORM public.enqueue_notification_v1(_target,'Corrija a documentação da solicitação',
       _p.protocol_number||': '||_detail,'processo',_p.id,
       '/processos/'||_p.id::text||'?aba=documentos','documento','alta',
       NULL,'auto-triage:missing:'||_p.id::text||':'||md5(_detail),'{}'::jsonb);
   END IF;
   RETURN jsonb_build_object('status','waiting_correction','missing',to_jsonb(_missing),'changed',true);
 END IF;
 SELECT d.name INTO _department
 FROM public.departments d
 WHERE d.municipality_id=coalesce(_p.municipality_id,_p.tenant_id)
   AND d.is_active IS TRUE AND public.operational_area_from_label(d.name)='analise'
 ORDER BY CASE WHEN d.name='Análise Urbanística' THEN 0 ELSE 1 END,d.sort_order,d.name LIMIT 1;
 IF _department IS NULL THEN
   -- Infrastructure/organogram error: never route to a fictitious department.
   RETURN jsonb_build_object('status','configuration_error','detail','Unidade de Análise Urbanística não configurada.');
 END IF;
 -- Idempotent, atomic dispatch; the existing guards still validate destination and finance.
 UPDATE public.processes SET triage_status='concluido',
     triage_notes='Triagem automática concluída: cadastro e anexos obrigatórios presentes.',
     triage_assigned_to='Sistema SIGAPRO',updated_at=clock_timestamp()
 WHERE id=_p.id;
 INSERT INTO public.interdepartmental_dispatches
   (tenant_id,municipality_id,process_id,from_department,to_department,subject,visibility,
    status,priority,created_at)
 VALUES(_p.tenant_id,coalesce(_p.municipality_id,_p.tenant_id),_p.id,
    'Setor de Protocolo',_department,'Encaminhamento automático após conferência documental',
    'misto','aguardando','media',clock_timestamp());
 UPDATE public.processes SET status='distribuicao'::public.process_status,
      current_department=_department,current_queue=_department,
      process_checkpoint='Recebido automaticamente na Análise Urbanística — aguardando distribuição',
      sla_stage='Distribuição da Análise Urbanística',updated_at=clock_timestamp()
 WHERE id=_p.id;
 INSERT INTO public.process_audit_entries
   (tenant_id,municipality_id,process_id,category,title,detail,visible_to_external,created_at)
 VALUES (_p.tenant_id,coalesce(_p.municipality_id,_p.tenant_id),_p.id,
   'sistema','Triagem automática concluída',
   'Cadastro e documentação obrigatória presentes. Encaminhado automaticamente para '||_department||
   '. A avaliação técnica ainda depende do analista.',true,clock_timestamp());
 INSERT INTO public.process_movements
   (tenant_id,municipality_id,process_id,movement_type,from_status,to_status,description,visible_to_external,created_at)
 VALUES (_p.tenant_id,coalesce(_p.municipality_id,_p.tenant_id),_p.id,
   'triagem_automatica',_previous,'distribuicao'::public.process_status,
   'Triagem automática concluída; encaminhado a '||_department,true,clock_timestamp());
 RETURN jsonb_build_object('status','dispatched','department',_department);
END;
$function$;
CREATE OR REPLACE FUNCTION public.create_process_dispatch(_process_id uuid, _from_department text, _to_department text, _subject text, _due_at timestamp with time zone DEFAULT NULL::timestamp with time zone, _visibility text DEFAULT 'interno'::text, _priority text DEFAULT 'media'::text, _assigned_to text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare
  _profile_id uuid := public.current_profile_id();
  _legacy_user_id uuid := public.current_legacy_user_id();
  _profile public.profiles%rowtype;
  _process public.processes%rowtype;
  _destination public.departments%rowtype;
  _origin_department text;
  _origin_area text;
  _destination_area text;
  _actor_area text;
  _actor_role text;
  _next_status public.process_status;
  _next_triage_status text;
  _protocol_guide_paid boolean := false;
  _required_missing boolean := false;
  _dispatch public.interdepartmental_dispatches%rowtype;
  _movement public.process_movements%rowtype;
  _audit public.process_audit_entries%rowtype;
begin
  if _profile_id is null then
    raise exception 'Usuário não autenticado ou sem perfil.';
  end if;

  if nullif(btrim(_to_department),'') is null
     or nullif(btrim(_subject),'') is null then
    raise exception 'Destino e assunto do encaminhamento são obrigatórios.';
  end if;

  if _visibility not in ('interno','externo','misto') then
    raise exception 'Visibilidade inválida.';
  end if;

  if _priority not in ('baixa','media','alta','critica') then
    raise exception 'Prioridade inválida.';
  end if;

  select * into _profile
  from public.profiles
  where id=_profile_id
    and deleted_at is null
    and account_status='active';

  select * into _process
  from public.processes
  where id=_process_id
  for update;

  if _process.id is null then
    raise exception 'Processo não encontrado.';
  end if;

  if not public.has_process_access(_process_id) then
    raise exception 'Sem acesso ao processo.';
  end if;

  if not (public.is_master() or public.is_internal_municipality_role()) then
    raise exception 'Sem permissão para encaminhar processo.';
  end if;

  _actor_role := lower(coalesce(public.current_role_code(),_profile.role,''));
  _origin_department := coalesce(
    nullif(btrim(_process.current_department),''),
    nullif(btrim(_process.current_queue),''),
    nullif(btrim(_from_department),''),
    'Unidade não informada'
  );
  _origin_area := public.operational_area_from_label(_origin_department);
  _actor_area := public.profile_operational_area(_profile_id);

  if not public.is_master()
     and _actor_role not in ('prefeitura_admin','prefeitura_supervisor','admin_municipality')
     and coalesce(_origin_area,'') <> ''
     and coalesce(_actor_area,'') <> coalesce(_origin_area,'') then
    raise exception 'Somente a unidade responsável pela etapa atual pode encaminhar este processo.';
  end if;

  select d.* into _destination
  from public.departments d
  where d.municipality_id=coalesce(_process.municipality_id,_process.tenant_id)
    and d.is_active=true
    and (
      lower(btrim(d.name))=lower(btrim(_to_department))
      or lower(btrim(coalesce(d.code,'')))=lower(btrim(_to_department))
    )
  order by
    case when lower(btrim(d.name))=lower(btrim(_to_department)) then 0 else 1 end,
    d.sort_order,
    d.name
  limit 1;

  if _destination.id is null then
    raise exception 'O destino selecionado não pertence ao organograma ativo desta Prefeitura.';
  end if;

  if lower(btrim(_origin_department))=lower(btrim(_destination.name)) then
    raise exception 'O destino selecionado já é a unidade atual do processo.';
  end if;

  if exists (
    select 1
    from public.interdepartmental_dispatches d
    where d.process_id=_process_id
      and d.status in ('aguardando','respondido')
      and lower(btrim(d.to_department))=lower(btrim(_destination.name))
  ) then
    raise exception 'Já existe um encaminhamento ativo deste processo para esta unidade.';
  end if;

  _destination_area := public.operational_area_from_label(_destination.name);
  _next_status := _process.status;
  _next_triage_status := _process.triage_status;

  -- Entrada oficial do Protocolo na fila de distribuição da Análise.
  -- Não cria um status paralelo de "despacho_intersetorial"; preserva o workflow real.
  if coalesce(_origin_area,'')='protocolos'
     and coalesce(_destination_area,'')='analise' then

    select exists (
      select 1
      from public.payment_guides g
      where g.process_id=_process_id
        and coalesce(g.guide_kind,'protocolo')='protocolo'
        and (
          coalesce(g.paid,false)=true
          or lower(coalesce(g.status,'')) in ('compensada','confirmed','paid','pago','confirmado')
        )
    ) into _protocol_guide_paid;

    if not _protocol_guide_paid then
      raise exception 'A Guia de Protocolo ainda não está compensada. Confirme o pagamento antes do encaminhamento.';
    end if;

    if coalesce(_process.triage_status,'recebido') <> 'concluido' then
      raise exception 'Conclua a triagem documental antes de encaminhar para a Análise Urbanística.';
    end if;

    select exists (
      select 1
      from public.process_documents doc
      where doc.process_id=_process_id
        and coalesce(doc.is_required,false)=true
        and doc.is_valid IS TRUE AND doc.invalidated_at IS NULL
        and (nullif(btrim(coalesce(doc.file_path,'')),'') is null OR doc.file_path LIKE 'pending/%' OR coalesce(doc.file_size_bytes,1)<=0)
    ) into _required_missing;

    if _required_missing then
      raise exception 'Existem documentos obrigatórios pendentes. Conclua a entrega documental antes do encaminhamento.';
    end if;

    -- Não considerar lista vazia de documentos como "nenhuma pendência".
    -- Para aprovação, exigir os quatro tipos mínimos, cada um com anexo real.
    -- Habite-se possui documentos próprios e não usa as quatro categorias da aprovação.
    if lower(coalesce(_process.process_type,'')) like '%habite%' then
      if not exists (
        select 1 from public.process_documents d
        where d.process_id = _process_id
          and d.is_required is true
          and d.is_valid IS TRUE AND d.invalidated_at IS NULL
          and (
            nullif(btrim(coalesce(d.file_path,'')),'') is not null
            AND d.file_path NOT LIKE 'pending/%' AND coalesce(d.file_size_bytes,1)>0
          )
          and d.is_valid IS TRUE AND d.invalidated_at IS NULL
      ) then
        raise exception 'Habite-se: anexe a documentação obrigatória antes do encaminhamento.';
      end if;
    elsif lower(coalesce(_process.process_type,'')) ~ '(aprov|licenciament|arquitet|projeto)' then
      if (
        select count(distinct case
          when lower(d.title) ~ 'projeto arquitet[oô]nico' then 'projeto'
          when lower(d.title) ~ 'memorial descritivo' then 'memorial'
          when lower(d.title) ~ '(^|[^a-z])(art|rrt)([^a-z]|$)' then 'art_rrt'
          when lower(d.title) ~ 'matr[ií]cula|escritura' then 'matricula'
          else null
        end)
        from public.process_documents d
        where d.process_id = _process_id
          and d.is_required is true
          and (
            nullif(btrim(coalesce(d.file_path,'')),'') is not null
            AND d.file_path NOT LIKE 'pending/%' AND coalesce(d.file_size_bytes,1)>0
          )
          and d.is_valid IS TRUE AND d.invalidated_at IS NULL
      ) < 4 then
        raise exception 'Anexe os quatro documentos mínimos: Projeto Arquitetônico, Memorial Descritivo, ART/RRT e Escritura/Matrícula.';
      end if;
    elsif not exists (
      select 1 from public.process_documents d
      where d.process_id=_process_id AND d.is_valid IS TRUE AND d.invalidated_at IS NULL
        and (
          nullif(btrim(coalesce(d.file_path,'')),'') is not null
            AND d.file_path NOT LIKE 'pending/%' AND coalesce(d.file_size_bytes,1)>0
        )
    ) then
      raise exception 'Inclua e confira os documentos pertinentes a este serviço antes do despacho.';
    end if;

    _next_status := 'distribuicao'::public.process_status;
    _next_triage_status := 'concluido';
  end if;

  insert into public.interdepartmental_dispatches(
    tenant_id,process_id,from_department,to_department,subject,due_at,
    created_by,created_at,visibility,municipality_id,created_by_profile_id,
    status,priority,assigned_to
  )
  values(
    _process.tenant_id,_process_id,_origin_department,_destination.name,
    btrim(_subject),_due_at,_legacy_user_id,clock_timestamp(),_visibility,
    _process.municipality_id,_profile_id,'aguardando',_priority,
    nullif(btrim(_assigned_to),'')
  )
  returning * into _dispatch;

  update public.processes
  set status=_next_status,
      triage_status=_next_triage_status,
      current_department=_destination.name,
      current_queue=_destination.name,
      sla_stage=case
        when coalesce(_origin_area,'')='protocolos'
         and coalesce(_destination_area,'')='analise'
          then 'Aguardando distribuição na Análise Urbanística'
        else sla_stage
      end,
      process_checkpoint=case
        when coalesce(_origin_area,'')='protocolos'
         and coalesce(_destination_area,'')='analise'
          then 'Recebido na Análise Urbanística — aguardando distribuição'
        else process_checkpoint
      end,
      updated_at=clock_timestamp()
  where id=_process_id;

  insert into public.process_movements(
    tenant_id,process_id,actor_user_id,movement_type,
    from_status,to_status,description,created_at,
    visible_to_external,municipality_id,actor_profile_id
  )
  values(
    _process.tenant_id,_process_id,_legacy_user_id,'dispatch',
    _process.status,_next_status,
    btrim(_subject)||' — '||_origin_department||' → '||_destination.name,
    clock_timestamp(),(_visibility<>'interno'),_process.municipality_id,_profile_id
  )
  returning * into _movement;

  insert into public.process_audit_entries(
    tenant_id,process_id,actor_user_id,category,title,detail,
    visible_to_external,created_at,municipality_id,actor_profile_id
  )
  values(
    _process.tenant_id,_process_id,_legacy_user_id,'despacho',
    'Processo encaminhado',
    'Encaminhamento oficial de '||_origin_department||' para '||_destination.name||
      '. Assunto: '||btrim(_subject)||'.',
    (_visibility<>'interno'),clock_timestamp(),_process.municipality_id,_profile_id
  )
  returning * into _audit;

  return jsonb_build_object(
    'ok',true,
    'process_id',_process_id,
    'from_department',_origin_department,
    'to_department',_destination.name,
    'previous_status',_process.status::text,
    'current_status',_next_status::text,
    'dispatch',to_jsonb(_dispatch),
    'movement',to_jsonb(_movement),
    'audit',to_jsonb(_audit)
  );
end;
$function$;
COMMIT;
