-- V211: retain personnel authorization; never grant TI issuance or decision rights.
-- A Neon identity need not have a legacy auth.users row. Preserve blocked_by_profile_id as canonical audit.
CREATE OR REPLACE FUNCTION public.manage_municipal_user_access(_user_id uuid, _municipality_id uuid, _role_code text DEFAULT NULL::text, _full_name text DEFAULT NULL::text, _title text DEFAULT NULL::text, _access_level integer DEFAULT NULL::integer, _account_status text DEFAULT NULL::text, _reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
  _actor_profile_id uuid := public.current_profile_id();
  _target_profile_id uuid;
  _legacy_user_id uuid;
  _requested_role text;
  _requested_status text;
  _role_id uuid;
  _tenant_id uuid;
  _blocked_at timestamptz;
  _blocked_by_profile_id uuid;
  _department_name text;
  _position_title text;
  _profile_label text;
  _requested_title text;
  _level_name text;
  _queue_name text;
  _payload jsonb;
BEGIN
  IF _actor_profile_id IS NULL THEN
    RAISE EXCEPTION 'Usuario nao autenticado';
  END IF;

  IF NOT (public.is_master() OR public.can_manage_municipality(_municipality_id) OR public.municipal_ti_shared_grant_v1(_municipality_id,'servidores',true)) THEN
    RAISE EXCEPTION 'Sem permissao para gerenciar usuarios desta prefeitura';
  END IF;

  _requested_title := nullif(trim(_title),'');
  IF _requested_title IS NOT NULL AND left(_requested_title,1)='{' THEN
    BEGIN
      _payload := _requested_title::jsonb;
      _requested_title := nullif(trim(_payload->>'positionTitle'),'');
      _profile_label := nullif(trim(_payload->>'profileLabel'),'');
    EXCEPTION WHEN others THEN
      _payload := NULL;
      _profile_label := NULL;
      _requested_title := nullif(trim(_title),'');
    END;
  END IF;

  _target_profile_id := public.resolve_profile_id_from_any_user_id(_user_id);
  IF _target_profile_id IS NULL THEN
    SELECT p.id INTO _target_profile_id
    FROM public.profiles p
    WHERE p.id=_user_id AND p.deleted_at IS NULL
    LIMIT 1;
  END IF;
  IF _target_profile_id IS NULL THEN
    RAISE EXCEPTION 'Perfil nao encontrado';
  END IF;

  SELECT p.user_id INTO _legacy_user_id
  FROM public.profiles p
  WHERE p.id=_target_profile_id
  LIMIT 1;

  IF _legacy_user_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id=_legacy_user_id) THEN
    _legacy_user_id := NULL;
  END IF;

  _requested_role := coalesce(
    nullif(trim(_role_code),''),
    (SELECT p.role FROM public.profiles p WHERE p.id=_target_profile_id),
    'profissional_externo'
  );
  IF _requested_role IN ('profissional','professional') THEN
    _requested_role := 'profissional_externo';
  END IF;

  _requested_status := coalesce(
    nullif(trim(_account_status),''),
    (SELECT p.account_status FROM public.profiles p WHERE p.id=_target_profile_id),
    'active'
  );

  IF NOT EXISTS(SELECT 1 FROM public.municipalities WHERE id=_municipality_id) THEN
    RAISE EXCEPTION 'Prefeitura nao encontrada';
  END IF;
  IF _requested_role IN ('admin_master','master_admin','master_ops') THEN
    RAISE EXCEPTION 'Papeis da plataforma nao podem ser atribuidos por esta operacao';
  END IF;

  SELECT r.id INTO _role_id
  FROM public.roles r
  WHERE r.code::text=_requested_role
  LIMIT 1;
  IF _role_id IS NULL THEN
    RAISE EXCEPTION 'Papel inexistente';
  END IF;
  IF _access_level IS NOT NULL AND _access_level NOT IN (1,2,3) THEN
    RAISE EXCEPTION 'Nivel de acesso invalido';
  END IF;

  IF NOT public.is_master() THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles actor_profile
      WHERE actor_profile.id=_actor_profile_id
        AND actor_profile.deleted_at IS NULL
        AND actor_profile.account_status='active'
        AND actor_profile.municipality_id=_municipality_id
        AND actor_profile.role='prefeitura_admin'
    ) AND NOT (public.municipal_ti_shared_grant_v1(_municipality_id,'servidores',true) AND public.municipal_ti_shared_target_v1(_municipality_id,_target_profile_id) AND _requested_role IN ('analista','financeiro','fiscal','setor_intersetorial') AND coalesce(_access_level,1)<=2) THEN
      RAISE EXCEPTION 'Somente o administrador ou TI delegado pode gerenciar estes usuarios';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id=_target_profile_id
        AND (
          (p.municipality_id IS NOT NULL AND p.municipality_id<>_municipality_id)
          OR p.role IN ('admin_master','master_admin','master_ops')
        )
    ) THEN
      RAISE EXCEPTION 'Nao e permitido transferir ou alterar perfil fora de seu escopo';
    END IF;
  END IF;

  IF _target_profile_id=_actor_profile_id AND _requested_status<>'active' THEN
    RAISE EXCEPTION 'Nao e permitido bloquear a propria conta nesta operacao';
  END IF;
  IF _requested_status NOT IN ('active','blocked','inactive') THEN
    RAISE EXCEPTION 'Status de conta invalido';
  END IF;

  IF _requested_status IN ('blocked','inactive') THEN
    _blocked_at := now();
    _blocked_by_profile_id := _actor_profile_id;
  ELSE
    _blocked_at := NULL;
    _blocked_by_profile_id := NULL;
  END IF;

  SELECT t.id INTO _tenant_id
  FROM public.tenants t
  WHERE t.id=_municipality_id
  LIMIT 1;

  SELECT coalesce(
    d.name,
    (
      SELECT tm.department
      FROM public.tenant_memberships tm
      WHERE tm.tenant_id=_municipality_id
        AND tm.profile_id=_target_profile_id
        AND tm.department IS NOT NULL
        AND trim(tm.department)<>''
      ORDER BY tm.is_active DESC, tm.updated_at DESC NULLS LAST
      LIMIT 1
    )
  )
  INTO _department_name
  FROM public.profiles p
  LEFT JOIN public.departments d
    ON d.id=p.department_id AND d.municipality_id=_municipality_id
  WHERE p.id=_target_profile_id;

  SELECT
    coalesce(_requested_title,nullif(trim(tm.position_title),''),nullif(trim(r.label),''),'Equipe municipal'),
    coalesce(_profile_label,nullif(trim(tm.profile_label),''),nullif(trim(
      CASE WHEN r.code::text NOT IN ('profissional_externo','property_owner','proprietario_consulta')
           THEN p.professional_type ELSE NULL END
    ),'')),
    coalesce(nullif(trim(tm.queue_name),''),'Operacao municipal'),
    CASE
      WHEN _access_level=3 THEN 'Nivel 3'
      WHEN _access_level=2 THEN 'Nivel 2'
      WHEN _access_level=1 THEN 'Nivel 1'
      WHEN tm.level_name IS NOT NULL AND trim(tm.level_name)<>'' THEN tm.level_name
      ELSE 'Nivel 2'
    END
  INTO _position_title,_profile_label,_queue_name,_level_name
  FROM public.roles r
  CROSS JOIN public.profiles p
  LEFT JOIN public.tenant_memberships tm
    ON tm.tenant_id=_municipality_id
   AND tm.profile_id=_target_profile_id
   AND tm.role_id=_role_id
  WHERE r.id=_role_id
    AND p.id=_target_profile_id
  ORDER BY tm.updated_at DESC NULLS LAST
  LIMIT 1;

  UPDATE public.profiles
     SET municipality_id=_municipality_id,
         role=_requested_role,
         full_name=coalesce(nullif(trim(_full_name),''),full_name),
         professional_type=CASE
           WHEN _requested_role IN ('profissional_externo','property_owner','proprietario_consulta')
             THEN professional_type
           ELSE coalesce(_profile_label,professional_type)
         END,
         account_status=_requested_status,
         blocked_at=_blocked_at,
         blocked_by_profile_id=_blocked_by_profile_id,
         blocked_by=CASE
           WHEN _blocked_by_profile_id IS NULL THEN NULL
           ELSE (SELECT p2.user_id FROM public.profiles p2 JOIN auth.users legacy ON legacy.id=p2.user_id WHERE p2.id=_blocked_by_profile_id)
         END,
         block_reason=CASE
           WHEN _requested_status='active' THEN NULL
           ELSE nullif(trim(coalesce(_reason,'')),'')
         END,
         deleted_at=NULL,
         updated_at=now()
   WHERE id=_target_profile_id;

  UPDATE public.tenant_memberships
     SET is_active=false,
         deleted_at=coalesce(deleted_at,now()),
         updated_at=now()
   WHERE tenant_id=_municipality_id
     AND profile_id=_target_profile_id
     AND role_id<>_role_id
     AND (is_active=true OR deleted_at IS NULL);

  IF _tenant_id IS NOT NULL THEN
    INSERT INTO public.tenant_memberships(
      tenant_id,user_id,profile_id,role_id,department,position_title,profile_label,
      queue_name,level_name,is_active,deleted_at,created_at,updated_at
    )
    VALUES(
      _tenant_id,_legacy_user_id,_target_profile_id,_role_id,_department_name,_position_title,_profile_label,
      _queue_name,_level_name,_requested_status='active',
      CASE WHEN _requested_status='active' THEN NULL ELSE now() END,
      now(),now()
    )
    ON CONFLICT (tenant_id,profile_id,role_id) WHERE profile_id IS NOT NULL
    DO UPDATE SET
      user_id=excluded.user_id,
      department=coalesce(public.tenant_memberships.department,excluded.department),
      position_title=excluded.position_title,
      profile_label=coalesce(excluded.profile_label,public.tenant_memberships.profile_label),
      queue_name=coalesce(nullif(public.tenant_memberships.queue_name,''),excluded.queue_name),
      level_name=excluded.level_name,
      is_active=excluded.is_active,
      deleted_at=excluded.deleted_at,
      updated_at=now();
  END IF;

  IF public.municipal_ti_shared_grant_v1(_municipality_id,'servidores',true) THEN PERFORM public.municipal_ti_log_v1(_municipality_id,'servidores','gestao_cadastro_compartilhado',_target_profile_id::text,jsonb_build_object('role',_requested_role,'status',_requested_status)); END IF;
  RETURN jsonb_build_object(
    'user_id',_user_id,
    'profile_id',_target_profile_id,
    'municipality_id',_municipality_id,
    'full_name',(SELECT p.full_name FROM public.profiles p WHERE p.id=_target_profile_id),
    'role',_requested_role,
    'title',_position_title,
    'profile_label',_profile_label,
    'access_level',CASE _level_name WHEN 'Nivel 3' THEN 3 WHEN 'Nivel 1' THEN 1 ELSE 2 END,
    'account_status',_requested_status,
    'user_type',CASE
      WHEN _requested_role IN ('profissional_externo','property_owner','proprietario_consulta') THEN 'Externo'
      ELSE 'Interno'
    END,
    'blocked_at',(SELECT p.blocked_at FROM public.profiles p WHERE p.id=_target_profile_id),
    'blocked_by',coalesce(
      (SELECT p.blocked_by_profile_id::text FROM public.profiles p WHERE p.id=_target_profile_id),
      (SELECT p.blocked_by::text FROM public.profiles p WHERE p.id=_target_profile_id)
    ),
    'block_reason',(SELECT p.block_reason FROM public.profiles p WHERE p.id=_target_profile_id)
  );
END;
$function$;
CREATE OR REPLACE FUNCTION private.license_ti_staff_operator_v211(m uuid,actor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT actor=public.current_profile_id() AND public.has_tenant_access(m) IS TRUE AND public.municipal_ti_support_v1(m,actor) IS TRUE AND public.municipal_ti_shared_grant_v1(m,'servidores',true) IS TRUE
$f$;
REVOKE ALL ON FUNCTION private.license_ti_staff_operator_v211(uuid,uuid) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.reconcile_license_succession_v210(m uuid,actor_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE actor public.profiles%rowtype; candidates uuid[]; successor uuid; w private.license_workflow_settings_v116%rowtype; w_new private.license_workflow_settings_v116%rowtype; pol public.municipal_license_policy_v97%rowtype; pol_new public.municipal_license_policy_v97%rowtype; r public.municipal_license_requests_v97%rowtype; nw int:=0; np int:=0; nr int:=0; remaining int; available uuid[]; case_successor uuid; pending_reason text; pending_message text; changed int; reason_text text:='Substituição institucional automática após desligamento ou revogação formal da autoridade.'; previous_reason text;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=actor_id AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.id IS DISTINCT FROM public.current_profile_id() OR public.has_tenant_access(m) IS DISTINCT FROM true OR (actor.role<>'prefeitura_admin' AND NOT (private.license_formal_urbanism_grant_v209(m,actor.id) AND private.license_urbanism_authority_v182(m,actor.id)) AND NOT private.license_ti_staff_operator_v211(m,actor.id)) THEN RAISE EXCEPTION 'Sucessão institucional não autorizada.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(m::text,209));
 SELECT array_agg(z.id ORDER BY z.id) INTO candidates FROM public.profiles z WHERE z.municipality_id=m AND z.account_status='active' AND z.deleted_at IS NULL AND (private.license_urbanism_authority_v182(m,z.id) OR private.license_formal_urbanism_grant_v209(m,z.id));
 IF coalesce(cardinality(candidates),0)=1 THEN successor:=candidates[1]; END IF;
 IF successor IS NULL OR NOT private.license_formal_urbanism_grant_v209(m,successor) OR NOT private.license_urbanism_authority_v182(m,successor) THEN successor:=NULL; END IF;
 IF successor IS NOT NULL THEN
 FOR w IN SELECT * FROM private.license_workflow_settings_v116 z WHERE z.municipality_id=m AND z.authority_id IS DISTINCT FROM successor AND private.license_retired_authority_v209(m,z.authority_id) AND private.license_route_ready_v116(m,z.review_department_id,successor) FOR UPDATE LOOP
  UPDATE private.license_workflow_settings_v116 SET authority_id=successor,updated_by=actor.id,updated_at=clock_timestamp() WHERE municipality_id=m RETURNING * INTO w_new;
  INSERT INTO private.license_workflow_history_v116(municipality_id,actor_id,settings) VALUES(m,actor.id,to_jsonb(w_new));
  INSERT INTO private.license_succession_configuration_audit_v209(municipality_id,actor_profile_id,source,previous_authority_id,new_authority_id,previous_settings,new_settings) VALUES(m,actor.id,'workflow',w.authority_id,successor,to_jsonb(w),to_jsonb(w_new));
  nw:=nw+1;
 END LOOP;
 FOR pol IN SELECT * FROM public.municipal_license_policy_v97 z WHERE z.municipality_id=m AND z.active AND z.authority_id IS DISTINCT FROM successor AND private.license_retired_authority_v209(m,z.authority_id) AND private.license_route_ready_v116(m,z.review_department_id,successor) FOR UPDATE LOOP
  UPDATE public.municipal_license_policy_v97 SET authority_id=successor,updated_by=actor.id,updated_at=clock_timestamp() WHERE municipality_id=m AND kind=pol.kind RETURNING * INTO pol_new;
  INSERT INTO private.license_succession_configuration_audit_v209(municipality_id,actor_profile_id,source,previous_authority_id,new_authority_id,previous_settings,new_settings) VALUES(m,actor.id,'policy',pol.authority_id,successor,to_jsonb(pol),to_jsonb(pol_new));
  np:=np+1;
 END LOOP;
 END IF;
 previous_reason:=current_setting('sigapro.license_authority_reason',true);
 PERFORM set_config('sigapro.license_authority_reason',reason_text,true);
 -- Determine eligibility per expediente, not only by the global count of officeholders.
 FOR r IN SELECT * FROM public.municipal_license_requests_v97 z WHERE z.municipality_id=m AND z.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND z.approved_by IS NULL AND z.issued_at IS NULL AND private.license_retired_authority_v209(m,z.authority_id) ORDER BY z.id FOR UPDATE LOOP
  SELECT array_agg(c ORDER BY c) INTO available FROM unnest(coalesce(candidates,ARRAY[]::uuid[])) c WHERE c IS DISTINCT FROM r.author_id AND c IS DISTINCT FROM r.reviewer_id AND c IS DISTINCT FROM r.authority_id;
  case_successor:=NULL;
  IF coalesce(cardinality(available),0)=1 AND private.license_formal_urbanism_grant_v209(m,available[1]) AND private.license_urbanism_authority_v182(m,available[1]) THEN case_successor:=available[1]; END IF;
  IF case_successor IS NOT NULL THEN
   UPDATE public.municipal_license_requests_v97 SET authority_id=case_successor,updated_at=clock_timestamp() WHERE id=r.id AND municipality_id=m;
   INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(r.id,m,actor.id,actor.full_name,'reassign_authority',reason_text);
   nr:=nr+1;
  ELSE
   pending_reason:=CASE WHEN coalesce(cardinality(candidates),0)=0 THEN 'no_designation' WHEN coalesce(cardinality(available),0)=0 THEN 'participant_conflict' WHEN cardinality(available)>1 THEN 'multiple_successors' ELSE 'awaiting_context' END;
   pending_message:=CASE pending_reason WHEN 'no_designation' THEN 'Urbanismo: aguarda designação formal de autoridade competente.' WHEN 'participant_conflict' THEN 'Urbanismo: titular disponível participou da abertura ou do parecer. Aguarda autoridade distinta e competente.' WHEN 'multiple_successors' THEN 'Urbanismo: há mais de um sucessor possível. Aguarda definição administrativa.' ELSE 'Urbanismo: aguarda habilitação ou ativação do contexto competente do sucessor.' END;
   INSERT INTO private.license_succession_queue_v210(municipality_id,request_id,previous_authority_id,reason_code,reason,recorded_by)
   VALUES(m,r.id,r.authority_id,pending_reason,pending_message,actor.id)
   ON CONFLICT(municipality_id,request_id) DO UPDATE SET previous_authority_id=excluded.previous_authority_id,reason_code=excluded.reason_code,reason=excluded.reason,recorded_by=excluded.recorded_by,updated_at=clock_timestamp(),resolved_at=NULL
   WHERE private.license_succession_queue_v210.resolved_at IS NOT NULL OR private.license_succession_queue_v210.reason_code IS DISTINCT FROM excluded.reason_code OR private.license_succession_queue_v210.previous_authority_id IS DISTINCT FROM excluded.previous_authority_id;
   GET DIAGNOSTICS changed=ROW_COUNT;
   IF changed>0 THEN INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(r.id,m,actor.id,actor.full_name,'authority_succession_pending',pending_message||' Protocolo, etapa, documentos e parecer preservados.'); END IF;
  END IF;
 END LOOP;
 PERFORM set_config('sigapro.license_authority_reason',coalesce(previous_reason,''),true);
 SELECT count(*) INTO remaining FROM public.municipal_license_requests_v97 z WHERE z.municipality_id=m AND z.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND z.approved_by IS NULL AND z.issued_at IS NULL AND private.license_retired_authority_v209(m,z.authority_id);
 RETURN jsonb_build_object('status',CASE WHEN remaining>0 THEN 'requires_review' WHEN successor IS NULL THEN 'requires_designation' ELSE 'reconciled' END,'workflows',nw,'policies',np,'transferred',nr,'remaining',remaining);
END $f$;


REVOKE ALL ON FUNCTION private.reconcile_license_succession_v210(uuid,uuid) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.license_succession_event_v209() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE actor public.profiles%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=NEW.municipality_id AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR public.has_tenant_access(NEW.municipality_id) IS DISTINCT FROM true THEN RETURN NEW; END IF;
 IF actor.role<>'prefeitura_admin' THEN
  IF TG_TABLE_NAME<>'profiles' OR TG_OP<>'UPDATE' THEN RETURN NEW; END IF;
  IF NOT private.license_ti_staff_operator_v211(NEW.municipality_id,actor.id) OR NEW.id=actor.id OR OLD.municipality_id IS DISTINCT FROM NEW.municipality_id
   OR OLD.role NOT IN('analista','financeiro','fiscal','setor_intersetorial') OR NEW.role NOT IN('analista','financeiro','fiscal','setor_intersetorial')
   OR NOT public.municipal_ti_shared_target_v1(NEW.municipality_id,NEW.id)
   OR (NEW.account_status IS DISTINCT FROM 'active' AND NEW.blocked_by_profile_id IS DISTINCT FROM actor.id)
   OR (OLD.account_status IS NOT DISTINCT FROM NEW.account_status AND OLD.deleted_at IS NOT DISTINCT FROM NEW.deleted_at)
  THEN RETURN NEW; END IF;
  PERFORM private.reconcile_license_succession_v210(NEW.municipality_id,actor.id);
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME<>'profiles' THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.is_active AND OLD.urbanism_authorized AND NOT (NEW.is_active AND NEW.urbanism_authorized) THEN
    INSERT INTO private.license_succession_retirements_v209(municipality_id,profile_id,actor_profile_id) VALUES(NEW.municipality_id,NEW.profile_id,actor.id)
    ON CONFLICT(municipality_id,profile_id) DO UPDATE SET actor_profile_id=excluded.actor_profile_id,retired_at=clock_timestamp();
   END IF;
  END IF;
 END IF;
 PERFORM public.reconcile_municipal_license_succession_v209(NEW.municipality_id);
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.license_succession_event_v209() FROM PUBLIC,authenticated;
NOTIFY pgrst,'reload schema';
