-- V111: single authoritative plan usage, scope-protected entitlement query and storage coverage.
BEGIN;
CREATE OR REPLACE FUNCTION private.plan_document_usage_v111(m uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $usage$
 SELECT
 (SELECT coalesce(sum(greatest(coalesce(file_size_bytes,0),0)),0) FROM public.process_documents WHERE coalesce(municipality_id,tenant_id)=m AND is_valid=true)
 +(SELECT coalesce(sum(size_bytes),0) FROM public.municipal_communication_attachments WHERE municipality_id=m)
 +(SELECT coalesce(sum(size_bytes),0) FROM public.municipal_service_pdfs WHERE municipality_id=m)
 +(SELECT coalesce(sum(size_bytes),0) FROM private.citizen_fiscal_attachments_v53 WHERE municipality_id=m)
 +(SELECT coalesce(sum(size_bytes),0) FROM public.municipal_license_pdfs_v97 WHERE municipality_id=m)
 +(SELECT coalesce(sum(greatest(coalesce(file_size_bytes,0),0)),0) FROM public.process_habite_se_inspection_photos WHERE coalesce(municipality_id,tenant_id)=m)
 +(SELECT coalesce(sum(greatest(coalesce(file_size_bytes,0),0)),0) FROM public.urban_legislation_documents_v1 WHERE municipality_id=m)
$usage$;

CREATE OR REPLACE FUNCTION private.plan_entitlements_snapshot_v111(_municipality_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare
  _assignment public.client_plan_assignments%rowtype;
  _plan public.plans%rowtype;
  _users bigint := 0; _processes bigint := 0; _departments bigint := 0; _storage_bytes bigint := 0;
  _contract_active boolean := false; _reason text := '';
begin
  select * into _assignment from public.client_plan_assignments where municipality_id=_municipality_id limit 1;
  if _assignment.id is not null then select * into _plan from public.plans where id=_assignment.plan_id limit 1; end if;

  select count(distinct tm.profile_id) into _users
  from public.tenant_memberships tm join public.roles r on r.id=tm.role_id
  where tm.tenant_id=_municipality_id and tm.profile_id is not null
    and tm.is_active=true and tm.deleted_at is null
    and r.code::text not in ('master_admin','master_ops','admin_master','profissional','profissional_externo','property_owner','proprietario_consulta');

  select count(*) into _processes from public.processes p
  where coalesce(p.municipality_id,p.tenant_id)=_municipality_id
    and p.archived_at is null
    and p.officialized_at is not null;

  select count(*) into _departments from public.departments d
  where d.municipality_id=_municipality_id and d.is_active=true;

  _storage_bytes := private.plan_document_usage_v111(_municipality_id);

  if _assignment.id is null then _reason := 'Nenhum plano comercial foi vinculado a esta Prefeitura.';
  elsif _plan.id is null then _reason := 'O plano vinculado nao foi encontrado.';
  elsif not _plan.is_active then _reason := 'O plano vinculado esta inativo.';
  elsif _assignment.contract_status not in ('ativo','trial','upgrade','downgrade') then _reason := 'O contrato desta Prefeitura nao esta ativo.';
  elsif _assignment.starts_at is not null and _assignment.starts_at > current_date then _reason := 'O contrato desta Prefeitura ainda nao iniciou.';
  elsif _assignment.ends_at is not null and _assignment.ends_at < current_date then _reason := 'O contrato desta Prefeitura esta vencido.';
  else _contract_active := true;
  end if;

  return jsonb_build_object(
    'municipalityId',_municipality_id,'configured',_assignment.id is not null and _plan.id is not null,
    'contractActive',_contract_active,'contractReason',_reason,'assignmentId',_assignment.id,
    'planId',_plan.id,'planName',_plan.name,'contractStatus',_assignment.contract_status,
    'startsAt',_assignment.starts_at,'endsAt',_assignment.ends_at,
    'modules',coalesce(_plan.modules_included,'[]'::jsonb),
    'limits',jsonb_build_object('users',_plan.max_users,'processes',_plan.max_processes,'departments',_plan.max_departments,'storageGb',_plan.max_storage_gb),
    'usage',jsonb_build_object('users',_users,'processes',_processes,'departments',_departments,'storageBytes',_storage_bytes)
  );
end; $function$;

CREATE OR REPLACE FUNCTION public.municipality_plan_entitlements_v1(_municipality_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $scope$
BEGIN
 IF public.current_profile_id() IS NULL OR NOT public.has_tenant_access(_municipality_id) THEN
   RAISE EXCEPTION 'Consulta de contrato fora do escopo autorizado.' USING ERRCODE='42501';
 END IF;
 RETURN private.plan_entitlements_snapshot_v111(_municipality_id);
END $scope$;

CREATE OR REPLACE FUNCTION public.assert_municipality_entitlement_v1(_municipality_id uuid, _capability text, _increment bigint DEFAULT 1)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare _snapshot jsonb; _module text; _allowed boolean; _limit bigint; _usage bigint; _storage_limit_bytes bigint;
begin
  if exists (select 1 from public.municipalities m where m.id=_municipality_id and m.subdomain='sigapro-plataforma') then return; end if;
  _snapshot := private.plan_entitlements_snapshot_v111(_municipality_id);
  if coalesce((_snapshot->>'contractActive')::boolean,false)=false then
    raise exception 'Acesso contratual bloqueado: %', coalesce(nullif(_snapshot->>'contractReason',''),'plano nao configurado');
  end if;

  if _capability like 'module:%' then
    _module := public.normalize_plan_module_key_v1(substr(_capability,8));
    select exists (
      select 1 from jsonb_array_elements_text(coalesce(_snapshot->'modules','[]'::jsonb)) value
      where public.normalize_plan_module_key_v1(value)=_module
    ) into _allowed;
    if not _allowed then raise exception 'Modulo nao contratado: %', substr(_capability,8); end if;
    return;
  end if;

  if _capability='users' then
    _limit := nullif(_snapshot#>>'{limits,users}','')::bigint; _usage := coalesce((_snapshot#>>'{usage,users}')::bigint,0);
  elsif _capability='processes' then
    _limit := nullif(_snapshot#>>'{limits,processes}','')::bigint; _usage := coalesce((_snapshot#>>'{usage,processes}')::bigint,0);
  elsif _capability='departments' then
    _limit := nullif(_snapshot#>>'{limits,departments}','')::bigint; _usage := coalesce((_snapshot#>>'{usage,departments}')::bigint,0);
  elsif _capability='storage_bytes' then
    if nullif(_snapshot#>>'{limits,storageGb}','') is null then return; end if;
    _storage_limit_bytes := (_snapshot#>>'{limits,storageGb}')::bigint * 1024 * 1024 * 1024;
    _usage := coalesce((_snapshot#>>'{usage,storageBytes}')::bigint,0);
    if _usage + greatest(coalesce(_increment,0),0) > _storage_limit_bytes then raise exception 'Limite de armazenamento do plano atingido.'; end if;
    return;
  else raise exception 'Capacidade contratual desconhecida: %',_capability;
  end if;

  if _limit is not null and _usage + greatest(coalesce(_increment,0),0) > _limit then
    raise exception 'Limite de % do plano atingido (% de %).',_capability,_usage,_limit;
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.list_plan_usage_dashboard_v1(_municipality_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
  _actor uuid := public.current_profile_id();
  _master boolean := public.is_master();
  _role text := lower(coalesce(public.current_role_code(),''));
  _tenant_id uuid;
  _snapshot jsonb;
  _process_count bigint;
  _result jsonb := '[]'::jsonb;
BEGIN
  IF _actor IS NULL THEN
    RAISE EXCEPTION 'Sessao autenticada obrigatoria para consultar os limites do plano.';
  END IF;
  IF NOT _master AND (
    _municipality_id IS NULL
    OR _role NOT IN ('prefeitura_admin','prefeitura_supervisor')
    OR NOT public.has_tenant_access(_municipality_id)
  ) THEN
    RAISE EXCEPTION 'Consulta de plano restrita a administracao da propria Prefeitura.';
  END IF;
  FOR _tenant_id IN
    SELECT m.id FROM public.municipalities m
    WHERE _municipality_id IS NULL OR m.id=_municipality_id
    ORDER BY m.id
    LIMIT 1000
  LOOP
    IF NOT _master AND NOT public.has_tenant_access(_tenant_id) THEN
      RAISE EXCEPTION 'Prefeitura fora do escopo autorizado.';
    END IF;
    _snapshot := private.plan_entitlements_snapshot_v111(_tenant_id);
    _result := _result || jsonb_build_array(_snapshot);
  END LOOP;
  RETURN _result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_plan_assignment_capacity_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare
  _plan public.plans%rowtype;
  _users bigint := 0;
  _processes bigint := 0;
  _departments bigint := 0;
  _storage_bytes bigint := 0;
begin
  select * into _plan from public.plans where id=new.plan_id limit 1;
  if _plan.id is null then raise exception 'Plano informado nao existe.'; end if;

  if new.contract_status in ('ativo','trial','upgrade','downgrade') and not _plan.is_active then
    raise exception 'Nao e permitido ativar contrato com plano inativo.';
  end if;

  if new.starts_at is not null and new.ends_at is not null and new.ends_at < new.starts_at then
    raise exception 'A vigencia do contrato e invalida: a data final e anterior a data inicial.';
  end if;

  select count(distinct tm.profile_id) into _users
  from public.tenant_memberships tm
  join public.roles r on r.id=tm.role_id
  where tm.tenant_id=new.municipality_id
    and tm.profile_id is not null
    and tm.is_active=true
    and tm.deleted_at is null
    and r.code::text not in ('master_admin','master_ops','admin_master','profissional','profissional_externo','property_owner','proprietario_consulta');

  select count(*) into _processes
  from public.processes p
  where coalesce(p.municipality_id,p.tenant_id)=new.municipality_id
    and p.archived_at is null and p.officialized_at is not null;

  select count(*) into _departments
  from public.departments d
  where d.municipality_id=new.municipality_id and d.is_active=true;

  _storage_bytes := private.plan_document_usage_v111(new.municipality_id);

  if _plan.max_users is not null and _users > _plan.max_users then
    raise exception 'Este plano permite % usuarios, mas a Prefeitura ja utiliza %.',_plan.max_users,_users;
  end if;
  if _plan.max_processes is not null and _processes > _plan.max_processes then
    raise exception 'Este plano permite % processos, mas a Prefeitura ja utiliza %.',_plan.max_processes,_processes;
  end if;
  if _plan.max_departments is not null and _departments > _plan.max_departments then
    raise exception 'Este plano permite % unidades, mas a Prefeitura ja utiliza %.',_plan.max_departments,_departments;
  end if;
  if _plan.max_storage_gb is not null and _storage_bytes > (_plan.max_storage_gb::bigint * 1024 * 1024 * 1024) then
    raise exception 'Este plano nao comporta o armazenamento ja utilizado pela Prefeitura.';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_plan_definition_update_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare
  _assignment record;
  _users bigint;
  _processes bigint;
  _departments bigint;
  _storage_bytes bigint;
begin
  if old.is_active=true and new.is_active=false and exists(
    select 1 from public.client_plan_assignments a
    where a.plan_id=old.id
      and a.contract_status in ('ativo','trial','upgrade','downgrade')
      and (a.starts_at is null or a.starts_at<=current_date)
      and (a.ends_at is null or a.ends_at>=current_date)
  ) then
    raise exception 'Nao e permitido desativar um plano com contratos vigentes.';
  end if;

  for _assignment in
    select a.municipality_id
    from public.client_plan_assignments a
    where a.plan_id=old.id
      and a.contract_status in ('ativo','trial','upgrade','downgrade')
      and (a.starts_at is null or a.starts_at<=current_date)
      and (a.ends_at is null or a.ends_at>=current_date)
  loop
    select count(distinct tm.profile_id) into _users
    from public.tenant_memberships tm
    join public.roles r on r.id=tm.role_id
    where tm.tenant_id=_assignment.municipality_id
      and tm.profile_id is not null and tm.is_active=true and tm.deleted_at is null
      and r.code::text not in ('master_admin','master_ops','admin_master','profissional','profissional_externo','property_owner','proprietario_consulta');

    select count(*) into _processes from public.processes p
    where coalesce(p.municipality_id,p.tenant_id)=_assignment.municipality_id and p.archived_at is null and p.officialized_at is not null;

    select count(*) into _departments from public.departments d
    where d.municipality_id=_assignment.municipality_id and d.is_active=true;

    _storage_bytes := private.plan_document_usage_v111(_assignment.municipality_id);

    if new.max_users is not null and _users > new.max_users then
      raise exception 'Novo limite de usuarios e menor que o uso atual de uma Prefeitura vinculada.';
    end if;
    if new.max_processes is not null and _processes > new.max_processes then
      raise exception 'Novo limite de processos e menor que o uso atual de uma Prefeitura vinculada.';
    end if;
    if new.max_departments is not null and _departments > new.max_departments then
      raise exception 'Novo limite de unidades e menor que o uso atual de uma Prefeitura vinculada.';
    end if;
    if new.max_storage_gb is not null and _storage_bytes > (new.max_storage_gb::bigint * 1024 * 1024 * 1024) then
      raise exception 'Novo limite de armazenamento e menor que o uso atual de uma Prefeitura vinculada.';
    end if;
  end loop;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_plan_membership_write_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare _role_code text; _already_active boolean := false;
begin
  if new.is_active<>true or new.deleted_at is not null or new.profile_id is null then return new; end if;
  select r.code::text into _role_code from public.roles r where r.id=new.role_id;
  if _role_code in ('master_admin','master_ops','admin_master','profissional','profissional_externo','property_owner','proprietario_consulta') then return new; end if;
  IF TG_OP='UPDATE' AND old.tenant_id=new.tenant_id AND old.profile_id=new.profile_id AND old.is_active=true AND old.deleted_at IS NULL
    AND EXISTS(SELECT 1 FROM public.roles r WHERE r.id=old.role_id AND r.code::text NOT IN('master_admin','master_ops','admin_master','profissional','profissional_externo','property_owner','proprietario_consulta')) THEN RETURN NEW; END IF;
  select exists(
    select 1 from public.tenant_memberships tm join public.roles r on r.id=tm.role_id
    where tm.tenant_id=new.tenant_id and tm.profile_id=new.profile_id and tm.is_active=true and tm.deleted_at is null
      and (tg_op='INSERT' or tm.id<>new.id)
      and r.code::text not in ('master_admin','master_ops','admin_master','profissional','profissional_externo','property_owner','proprietario_consulta')
  ) into _already_active;
  if not _already_active then perform public.assert_municipality_entitlement_v1(new.tenant_id,'users',1); end if;
  return new;
end; $function$;

DO $patch$ DECLARE def text; BEGIN
 SELECT pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure) INTO def;
 IF position($old$PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',(SELECT coalesce(sum(size_bytes),0) FROM public.municipal_license_pdfs_v97 WHERE municipality_id=m)+sz);$old$ in def)=0 THEN RAISE EXCEPTION 'V111: função de licenciamento incompatível'; END IF;
 EXECUTE replace(def,$old$PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',(SELECT coalesce(sum(size_bytes),0) FROM public.municipal_license_pdfs_v97 WHERE municipality_id=m)+sz);$old$,$new$PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',sz);$new$);
END $patch$;

CREATE OR REPLACE FUNCTION private.guard_plan_extra_storage_v111()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $guard$
DECLARE increment_bytes bigint;
BEGIN
 increment_bytes:=greatest(coalesce(new.file_size_bytes,0)-CASE WHEN TG_OP='UPDATE' AND old.municipality_id=new.municipality_id THEN coalesce(old.file_size_bytes,0) ELSE 0 END,0);
 IF increment_bytes>0 THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(new.municipality_id::text,7132026));
   PERFORM public.assert_municipality_entitlement_v1(new.municipality_id,'storage_bytes',increment_bytes);
 END IF;
 RETURN NEW;
END $guard$;

REVOKE ALL ON FUNCTION private.plan_document_usage_v111(uuid),private.plan_entitlements_snapshot_v111(uuid),private.guard_plan_extra_storage_v111() FROM PUBLIC,authenticated,anonymous;

REVOKE ALL ON FUNCTION public.municipality_plan_entitlements_v1(uuid) FROM PUBLIC,anonymous;

GRANT EXECUTE ON FUNCTION public.municipality_plan_entitlements_v1(uuid) TO authenticated;

CREATE TRIGGER trg_plan_habite_photo_storage_v111 BEFORE INSERT OR UPDATE OF file_size_bytes,municipality_id ON public.process_habite_se_inspection_photos FOR EACH ROW EXECUTE FUNCTION private.guard_plan_extra_storage_v111();

CREATE TRIGGER trg_plan_legislation_storage_v111 BEFORE INSERT OR UPDATE OF file_size_bytes,municipality_id ON public.urban_legislation_documents_v1 FOR EACH ROW EXECUTE FUNCTION private.guard_plan_extra_storage_v111();
COMMIT;
