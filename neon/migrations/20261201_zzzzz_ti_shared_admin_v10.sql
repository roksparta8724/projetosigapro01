BEGIN;
CREATE OR REPLACE FUNCTION public.municipal_ti_shared_grant_v1(m uuid,f text,write_access boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $$
 SELECT public.municipal_ti_support_v1(m,public.current_profile_id()) AND EXISTS(SELECT 1 FROM public.municipal_ti_folder_grants g WHERE g.municipality_id=m AND g.profile_id=public.current_profile_id() AND g.folder=f AND g.active AND (NOT write_access OR g.can_edit))
$$;
REVOKE ALL ON FUNCTION public.municipal_ti_shared_grant_v1(uuid,text,boolean) FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.municipal_ti_shared_target_v1(m uuid,target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=target AND p.id<>public.current_profile_id() AND p.municipality_id=m AND p.deleted_at IS NULL AND p.role IN ('analista','financeiro','fiscal','setor_intersetorial') AND NOT public.is_municipal_ti_department_v1(m,p.department_id)
 AND NOT EXISTS(SELECT 1 FROM public.municipal_it_delegations g WHERE g.municipality_id=m AND g.profile_id=p.id)
 AND NOT EXISTS(SELECT 1 FROM public.municipal_authority_designations a WHERE a.municipality_id=m AND a.profile_id=p.id AND a.is_active)
 AND NOT EXISTS(SELECT 1 FROM public.municipal_staff_assignments s WHERE s.municipality_id=m AND s.profile_id=p.id AND s.is_active AND public.is_municipal_ti_department_v1(m,s.department_id))
 AND NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles r ON r.id=tm.role_id WHERE tm.tenant_id=m AND (tm.profile_id=p.id OR (tm.profile_id IS NULL AND p.user_id IS NOT NULL AND tm.user_id=p.user_id)) AND tm.deleted_at IS NULL AND tm.is_active AND (r.code::text NOT IN ('analista','financeiro','fiscal','setor_intersetorial') OR tm.level_name='3')))
$$;
REVOKE ALL ON FUNCTION public.municipal_ti_shared_target_v1(uuid,uuid) FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.municipal_ti_shared_protected_unit_v1(m uuid,target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $$
 WITH RECURSIVE ancestors AS (SELECT d.id,d.parent_department_id FROM public.departments d WHERE d.municipality_id=m AND d.code='TI' AND d.name='Tecnologia da Informação' UNION SELECT p.id,p.parent_department_id FROM public.departments p JOIN ancestors a ON a.parent_department_id=p.id WHERE p.municipality_id=m)
 SELECT public.is_municipal_ti_department_v1(m,target) OR EXISTS(SELECT 1 FROM ancestors WHERE id=target)
$$;
REVOKE ALL ON FUNCTION public.municipal_ti_shared_protected_unit_v1(uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.assign_profile_department_v1(_municipality_id uuid, _profile_id uuid, _department_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
  _department_name text;
  _normalized_department text;
  _profile public.profiles%rowtype;
  _resolved_role text;
  _resolved_role_id uuid;
  _existing_target_membership uuid;
BEGIN
  IF NOT public.is_master() AND NOT public.can_manage_municipality(_municipality_id) AND NOT (public.municipal_ti_shared_grant_v1(_municipality_id,'servidores',true) AND public.municipal_ti_shared_target_v1(_municipality_id,_profile_id) AND _department_id IS NOT NULL AND NOT public.is_municipal_ti_department_v1(_municipality_id,_department_id)) THEN
    RAISE EXCEPTION 'Sem permissão para administrar a equipe desta Prefeitura.';
  END IF;

  IF _department_id IS NOT NULL THEN
    SELECT name INTO _department_name
    FROM public.departments
    WHERE id=_department_id
      AND municipality_id=_municipality_id
      AND is_active;

    IF _department_name IS NULL THEN
      RAISE EXCEPTION 'Departamento inválido ou inativo.';
    END IF;
  END IF;

  SELECT * INTO _profile
  FROM public.profiles
  WHERE id=_profile_id
    AND municipality_id=_municipality_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF _profile.id IS NULL THEN
    RAISE EXCEPTION 'Usuário não pertence a esta Prefeitura.';
  END IF;

  _resolved_role := _profile.role;

  IF _department_id IS NOT NULL
     AND coalesce(_profile.role,'') NOT IN ('admin_master','master_admin','master_ops','prefeitura_admin','prefeitura_supervisor') THEN
    _normalized_department := lower(
      translate(
        trim(_department_name),
        'áàâãäéèêëíìîïóòôõöúùûüç',
        'aaaaaeeeeiiiiooooouuuuc'
      )
    );

    IF _normalized_department ~ '(urbanismo|obras|engenharia|planejamento|licenciamento|aprovacao)' THEN
      _resolved_role := 'analista';
    ELSIF _normalized_department ~ '(finance|financa|fazenda|tesour|arrecad|tribut)' THEN
      _resolved_role := 'financeiro';
    ELSIF _normalized_department ~ '(fiscaliz|postura)' THEN
      _resolved_role := 'fiscal';
    ELSIF _normalized_department ~ '(administracao|administrativo|protocolo|triagem|recepcao|expediente|atendimento)' THEN
      _resolved_role := 'setor_intersetorial';
    ELSE
      _resolved_role := 'setor_intersetorial';
    END IF;
  END IF;

  IF _department_id IS NULL THEN
    UPDATE public.profiles
       SET department_id=NULL,
           updated_at=now()
     WHERE id=_profile_id
     RETURNING * INTO _profile;

    UPDATE public.tenant_memberships
       SET department=NULL,
           updated_at=now()
     WHERE tenant_id=_municipality_id
       AND profile_id=_profile_id
       AND is_active=true
       AND deleted_at IS NULL;

    IF public.municipal_ti_shared_grant_v1(_municipality_id,'servidores',true) THEN PERFORM public.municipal_ti_log_v1(_municipality_id,'servidores','lotacao_compartilhada',_profile_id::text,jsonb_build_object('department',_department_id)); END IF;
  RETURN jsonb_build_object(
      'profile_id',_profile.id,
      'municipality_id',_profile.municipality_id,
      'department_id',NULL,
      'department_name',NULL,
      'role',_profile.role,
      'user_type',CASE
        WHEN _profile.role IN ('profissional_externo','property_owner','proprietario_consulta') THEN 'Externo'
        ELSE 'Interno'
      END
    );
  END IF;

  SELECT id INTO _resolved_role_id
  FROM public.roles
  WHERE code::text=_resolved_role
  LIMIT 1;

  IF _resolved_role_id IS NULL THEN
    RAISE EXCEPTION 'Perfil interno não encontrado para o departamento.';
  END IF;

  SELECT tm.id INTO _existing_target_membership
  FROM public.tenant_memberships tm
  WHERE tm.tenant_id=_municipality_id
    AND tm.profile_id=_profile_id
    AND tm.role_id=_resolved_role_id
  ORDER BY tm.updated_at DESC NULLS LAST
  LIMIT 1;

  IF _existing_target_membership IS NOT NULL THEN
    UPDATE public.tenant_memberships
       SET is_active=false,
           deleted_at=coalesce(deleted_at,now()),
           updated_at=now()
     WHERE tenant_id=_municipality_id
       AND profile_id=_profile_id
       AND id<>_existing_target_membership
       AND is_active=true
       AND deleted_at IS NULL;

    UPDATE public.tenant_memberships
       SET department=_department_name,
           is_active=true,
           deleted_at=NULL,
           updated_at=now()
     WHERE id=_existing_target_membership;
  ELSE
    UPDATE public.tenant_memberships
       SET role_id=_resolved_role_id,
           department=_department_name,
           is_active=true,
           deleted_at=NULL,
           updated_at=now()
     WHERE tenant_id=_municipality_id
       AND profile_id=_profile_id
       AND is_active=true
       AND deleted_at IS NULL;
  END IF;

  UPDATE public.profiles
     SET department_id=_department_id,
         role=_resolved_role,
         updated_at=now()
   WHERE id=_profile_id
   RETURNING * INTO _profile;

  IF public.municipal_ti_shared_grant_v1(_municipality_id,'servidores',true) THEN PERFORM public.municipal_ti_log_v1(_municipality_id,'servidores','lotacao_compartilhada',_profile_id::text,jsonb_build_object('department',_department_id)); END IF;
  RETURN jsonb_build_object(
    'profile_id',_profile.id,
    'municipality_id',_profile.municipality_id,
    'department_id',_profile.department_id,
    'department_name',_department_name,
    'role',_resolved_role,
    'user_type','Interno'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_municipal_user_registry_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
  _profile_id uuid := public.current_profile_id();
  _municipality_id uuid;
  _users jsonb := '[]'::jsonb;
BEGIN
  IF _profile_id IS NULL THEN
    RETURN jsonb_build_object('verified', false, 'municipalityId', NULL, 'users', '[]'::jsonb);
  END IF;

  SELECT p.municipality_id INTO _municipality_id
  FROM public.profiles p
  WHERE p.id = _profile_id AND p.account_status = 'active' AND p.deleted_at IS NULL;

  -- Master has a separate, municipality-selected administration experience.
  -- External professionals and staff cannot enumerate colleagues.
  IF _municipality_id IS NULL
     OR NOT (public.can_manage_municipality(_municipality_id) OR public.municipal_ti_shared_grant_v1(_municipality_id,'servidores',false)) THEN
    RETURN jsonb_build_object('verified', false, 'municipalityId', NULL, 'users', '[]'::jsonb);
  END IF;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'id', p.id,
      'municipalityId', _municipality_id,
      'name', COALESCE(NULLIF(btrim(p.full_name), ''), NULLIF(btrim(p.email), ''), 'Usuário'),
      'email', COALESCE(p.email, ''),
      'role', COALESCE(member.role_code, p.role, 'proprietario_consulta'),
      'accessLevel', CASE
        WHEN COALESCE(member.role_code, p.role) = 'prefeitura_admin' THEN 3
        WHEN member.level_name IN ('1', '2', '3') THEN member.level_name::integer
        WHEN COALESCE(member.role_code, p.role) = 'prefeitura_supervisor' THEN 2
        ELSE 1
      END,
      'title', COALESCE(NULLIF(member.position_title, ''), member.role_label, ''),
      'profileLabel', COALESCE(member.profile_label, ''),
      'department', COALESCE(NULLIF(member.department, ''), d.name, ''),
      'accountStatus', CASE
        WHEN p.account_status IN ('blocked', 'inactive') THEN p.account_status
        WHEN member.id IS NOT NULL AND member.is_active = false THEN 'inactive'
        ELSE 'active'
      END,
      'createdAt', p.created_at,
      'lastAccessAt', p.last_access_at,
      'blockedAt', p.blocked_at,
      'blockReason', p.block_reason
    ) ORDER BY lower(COALESCE(p.full_name, p.email, '')), p.id),
    '[]'::jsonb
  ) INTO _users
  FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT tm.id, tm.department, tm.position_title, tm.profile_label,
           tm.level_name, tm.is_active, r.code::text AS role_code,
           r.label AS role_label
    FROM public.tenant_memberships tm
    JOIN public.roles r ON r.id = tm.role_id
    WHERE tm.profile_id = p.id
      AND tm.tenant_id = _municipality_id
      AND tm.deleted_at IS NULL
    ORDER BY tm.is_active DESC, tm.updated_at DESC NULLS LAST, tm.id
    LIMIT 1
  ) member ON TRUE
  LEFT JOIN public.departments d
    ON d.id = p.department_id AND d.municipality_id = _municipality_id
  WHERE p.municipality_id = _municipality_id
    AND p.deleted_at IS NULL
    AND COALESCE(member.role_code, p.role, '') NOT IN ('master_admin', 'master_ops', 'admin_master');

  RETURN jsonb_build_object(
    'verified', true,
    'municipalityId', _municipality_id,
    'users', _users
  );
END;
$function$;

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
           ELSE (SELECT p2.user_id FROM public.profiles p2 WHERE p2.id=_blocked_by_profile_id)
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

CREATE OR REPLACE FUNCTION public.upsert_municipal_department_v1(_municipality_id uuid, _department_id uuid DEFAULT NULL::uuid, _name text DEFAULT NULL::text, _code text DEFAULT NULL::text, _description text DEFAULT NULL::text, _email text DEFAULT NULL::text, _phone text DEFAULT NULL::text, _parent_department_id uuid DEFAULT NULL::uuid, _unit_type text DEFAULT 'departamento'::text, _sort_order integer DEFAULT 100, _is_active boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
DECLARE _id uuid; _row public.departments%rowtype; _previous public.departments%rowtype; _kind text; _sigla text; _base text; _n integer:=1; _suffix text; _conflict public.departments%rowtype;
BEGIN
 IF NOT public.is_master() AND NOT public.can_manage_municipality(_municipality_id) AND NOT (public.municipal_ti_shared_grant_v1(_municipality_id,'organograma',true) AND NOT public.municipal_ti_shared_protected_unit_v1(_municipality_id,_department_id) AND NOT public.is_municipal_ti_department_v1(_municipality_id,_parent_department_id) AND upper(btrim(coalesce(_code,'')))<>'TI' AND lower(btrim(coalesce(_name,'')))<>'tecnologia da informação') THEN RAISE EXCEPTION 'Sem permissão para administrar o organograma desta Prefeitura.'; END IF;
 IF _municipality_id IS NULL OR nullif(btrim(coalesce(_name,'')),'') IS NULL THEN RAISE EXCEPTION 'Informe a Prefeitura e o nome da unidade.'; END IF;
 -- One namespace per municipality, including inactive units. Serialize all saves.
 PERFORM pg_advisory_xact_lock(hashtextextended('municipal-organogram:'||_municipality_id::text,0));
 IF _department_id IS NOT NULL THEN
  SELECT * INTO _previous FROM public.departments WHERE id=_department_id AND municipality_id=_municipality_id FOR UPDATE;
  IF _previous.id IS NULL THEN RAISE EXCEPTION 'Unidade não encontrada.'; END IF;
 END IF;
 -- Preserve the unique name namespace, including inactive units, because legacy navigation resolves names.
 IF _department_id IS NULL OR btrim(_name) IS DISTINCT FROM _previous.name THEN
  SELECT * INTO _conflict FROM public.departments d
  WHERE d.municipality_id=_municipality_id AND d.id IS DISTINCT FROM _department_id AND lower(btrim(d.name))=lower(btrim(_name))
  ORDER BY d.is_active DESC,d.id LIMIT 1;
  IF _conflict.id IS NOT NULL THEN
   RAISE EXCEPTION USING ERRCODE='23505', MESSAGE=format('Já existe uma unidade %s com o nome "%s" (%s). Use um nome distinto, incluindo o tipo ou a unidade superior.',CASE WHEN _conflict.is_active THEN 'ativa' ELSE 'inativa' END,_conflict.name,coalesce(nullif(_conflict.code,''),'sem sigla'));
  END IF;
 END IF;
 _kind:=coalesce(nullif(btrim(_unit_type),''),'departamento');
 IF _kind NOT IN ('secretaria','diretoria','departamento','setor','coordenadoria','divisao','unidade') AND _kind IS DISTINCT FROM _previous.unit_type THEN RAISE EXCEPTION 'Tipo de unidade inválido.'; END IF;
 IF _parent_department_id IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM public.departments WHERE id=_parent_department_id AND municipality_id=_municipality_id) THEN RAISE EXCEPTION 'A unidade superior não pertence a esta Prefeitura.'; END IF;
  IF _department_id IS NOT NULL AND EXISTS(
   WITH RECURSIVE ancestors(id,parent_department_id) AS (
    SELECT id,parent_department_id FROM public.departments WHERE id=_parent_department_id AND municipality_id=_municipality_id
    UNION
    SELECT d.id,d.parent_department_id FROM public.departments d JOIN ancestors a ON d.id=a.parent_department_id WHERE d.municipality_id=_municipality_id
   ) SELECT 1 FROM ancestors WHERE id=_department_id
  ) THEN RAISE EXCEPTION 'A unidade superior criaria um ciclo no organograma.'; END IF;
 END IF;
 _sigla:=nullif(upper(btrim(coalesce(_code,''))),'');
 IF _sigla IS NULL THEN
  _base:=private.municipal_unit_code_base_v1(_name,_kind);
  _sigla:=_base;
  WHILE EXISTS(SELECT 1 FROM public.departments d WHERE d.municipality_id=_municipality_id AND d.id IS DISTINCT FROM _department_id AND upper(btrim(d.code))=_sigla) LOOP
   _n:=_n+1; IF _n>9999 THEN RAISE EXCEPTION 'Não foi possível gerar uma sigla exclusiva.'; END IF;
   _suffix:=_n::text; _sigla:=left(_base,8-length(_suffix))||_suffix;
  END LOOP;
 ELSIF _sigla IS DISTINCT FROM upper(btrim(_previous.code)) THEN
  IF _sigla !~ '^[A-Z0-9][A-Z0-9-]{0,7}$' THEN RAISE EXCEPTION 'Use até oito caracteres: letras, números e hífen.'; END IF;
  IF EXISTS(SELECT 1 FROM public.departments d WHERE d.municipality_id=_municipality_id AND d.id IS DISTINCT FROM _department_id AND upper(btrim(d.code))=_sigla) THEN RAISE EXCEPTION 'Esta sigla já existe nesta Prefeitura. Apague-a para gerar outra automaticamente.'; END IF;
 END IF;
 IF _department_id IS NULL THEN
  INSERT INTO public.departments(municipality_id,code,name,description,email,phone,is_active,parent_department_id,unit_type,sort_order,updated_at)
  VALUES(_municipality_id,_sigla,btrim(_name),nullif(btrim(coalesce(_description,'')),''),nullif(lower(btrim(coalesce(_email,''))),''),nullif(btrim(coalesce(_phone,'')),''),coalesce(_is_active,true),_parent_department_id,_kind,coalesce(_sort_order,100),now()) RETURNING id INTO _id;
 ELSE
  UPDATE public.departments SET code=_sigla,name=btrim(_name),description=nullif(btrim(coalesce(_description,'')),''),email=nullif(lower(btrim(coalesce(_email,''))),''),phone=nullif(btrim(coalesce(_phone,'')),''),is_active=coalesce(_is_active,true),parent_department_id=_parent_department_id,unit_type=_kind,sort_order=coalesce(_sort_order,100),updated_at=now()
  WHERE id=_department_id AND municipality_id=_municipality_id RETURNING id INTO _id;
 END IF;
 SELECT * INTO _row FROM public.departments WHERE id=_id;
 IF public.municipal_ti_shared_grant_v1(_municipality_id,'organograma',true) THEN PERFORM public.municipal_ti_log_v1(_municipality_id,'organograma','gestao_unidade_compartilhada',_id::text,jsonb_build_object('name',_name,'active',_is_active)); END IF;
  RETURN to_jsonb(_row);
EXCEPTION WHEN unique_violation THEN
 IF SQLERRM LIKE '%departments_municipality_id_name_key%' THEN
  RAISE EXCEPTION USING ERRCODE='23505',MESSAGE='Já existe uma unidade com este nome nesta Prefeitura, inclusive entre as inativas. Use um nome distinto.';
 END IF;
 RAISE;
END $function$;
COMMIT;
