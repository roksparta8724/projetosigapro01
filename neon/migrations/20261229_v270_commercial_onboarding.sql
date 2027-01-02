-- V270 — cadastro comercial separado da operação municipal.
CREATE OR REPLACE FUNCTION public.upsert_municipality_master(_id uuid, _name text, _state text DEFAULT NULL::text, _slug text DEFAULT NULL::text, _subdomain text DEFAULT NULL::text, _status text DEFAULT 'active'::text, _secretariat_name text DEFAULT NULL::text, _primary_color text DEFAULT NULL::text, _accent_color text DEFAULT NULL::text, _city text DEFAULT NULL::text, _cnpj text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare
  _municipality_id uuid := coalesce(_id,gen_random_uuid());
  _name_clean text := nullif(trim(_name),'');
  _state_clean text := nullif(upper(trim(coalesce(_state,''))),'');
  _city_clean text;
  _status_clean text := coalesce(nullif(trim(_status),''),'active');
  _tenant_status public.tenant_status;
  _cnpj_clean text := nullif(regexp_replace(coalesce(_cnpj,''),'\D','','g'),'');
begin
  if not public.is_master() then
    raise exception 'Apenas a conta master pode cadastrar ou alterar prefeituras';
  end if;

  if _name_clean is null then
    raise exception 'Nome da prefeitura obrigatorio';
  end if;

  if _state_clean is null then
    raise exception 'Estado da prefeitura obrigatorio';
  end if;

  _city_clean := coalesce(
    nullif(trim(coalesce(_city,'')),''),
    nullif(trim(regexp_replace(_name_clean,'^Prefeitura( Municipal)? de[[:space:]]+','','i')),'')
  );
  if _city_clean is null then
    raise exception 'Cidade da prefeitura obrigatoria';
  end if;

  -- Cadastro inicial nunca coloca uma contratante em operação por acidente.
  -- O mesmo UUID pode ser repetido após perda de resposta, sem segundo cadastro.
  if not exists (select 1 from public.municipalities where id=_municipality_id) then
    if lower(_status_clean) not in ('implementation','implantacao') then
      raise exception 'Cadastre a Prefeitura em Implantação antes de ativar o contrato';
    end if;
    if lower(trim(coalesce(_subdomain,''))) !~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'
       or lower(trim(coalesce(_subdomain,''))) in ('www','admin','api','support','docs','mail','root','status','auth') then
      raise exception 'Subdomínio municipal inválido ou reservado';
    end if;
    _status_clean := 'implementation';
  end if;

  _tenant_status := case lower(_status_clean)
    when 'active' then 'ativo'::public.tenant_status
    when 'ativo' then 'ativo'::public.tenant_status
    when 'inactive' then 'suspenso'::public.tenant_status
    when 'inativo' then 'suspenso'::public.tenant_status
    when 'suspenso' then 'suspenso'::public.tenant_status
    when 'encerrado' then 'encerrado'::public.tenant_status
    when 'implantacao' then 'implantacao'::public.tenant_status
    else 'implantacao'::public.tenant_status
  end;

  insert into public.municipalities(
    id,name,state,slug,subdomain,status,secretariat_name,updated_at
  )
  values(
    _municipality_id,_name_clean,_state_clean,
    nullif(trim(coalesce(_slug,'')),''),
    nullif(trim(coalesce(_subdomain,'')),''),
    _status_clean,
    nullif(trim(coalesce(_secretariat_name,'')),''),
    now()
  )
  on conflict (id) do update set
    name=excluded.name,
    state=excluded.state,
    slug=coalesce(excluded.slug,public.municipalities.slug),
    subdomain=coalesce(excluded.subdomain,public.municipalities.subdomain),
    status=excluded.status,
    secretariat_name=coalesce(excluded.secretariat_name,public.municipalities.secretariat_name),
    updated_at=now();

  insert into public.tenants(
    id,legal_name,display_name,cnpj,city,state,status,subdomain,updated_at
  )
  values(
    _municipality_id,_name_clean,_name_clean,_cnpj_clean,_city_clean,_state_clean,
    _tenant_status,nullif(trim(coalesce(_subdomain,'')),''),now()
  )
  on conflict (id) do update set
    legal_name=excluded.legal_name,
    display_name=excluded.display_name,
    cnpj=coalesce(excluded.cnpj,public.tenants.cnpj),
    city=excluded.city,
    state=excluded.state,
    status=excluded.status,
    subdomain=coalesce(excluded.subdomain,public.tenants.subdomain),
    updated_at=now();

  insert into public.municipality_branding(
    municipality_id,primary_color,accent_color,official_header_text,created_at,updated_at
  )
  values(
    _municipality_id,
    coalesce(nullif(trim(coalesce(_primary_color,'')),''),'#0f172a'),
    coalesce(nullif(trim(coalesce(_accent_color,'')),''),'#38bdf8'),
    _name_clean,now(),now()
  )
  on conflict (municipality_id) do update set
    primary_color=coalesce(nullif(trim(coalesce(_primary_color,'')),''),public.municipality_branding.primary_color),
    accent_color=coalesce(nullif(trim(coalesce(_accent_color,'')),''),public.municipality_branding.accent_color),
    official_header_text=_name_clean,
    updated_at=now();

  insert into public.tenant_branding(
    tenant_id,primary_color,accent_color,hero_title,hero_subtitle,created_at,updated_at
  )
  values(
    _municipality_id,
    coalesce(nullif(trim(coalesce(_primary_color,'')),''),'#0f3557'),
    coalesce(nullif(trim(coalesce(_accent_color,'')),''),'#178f78'),
    _name_clean,nullif(trim(coalesce(_secretariat_name,'')),''),now(),now()
  )
  on conflict (tenant_id) do update set
    primary_color=coalesce(nullif(trim(coalesce(_primary_color,'')),''),public.tenant_branding.primary_color),
    accent_color=coalesce(nullif(trim(coalesce(_accent_color,'')),''),public.tenant_branding.accent_color),
    hero_title=_name_clean,
    hero_subtitle=coalesce(nullif(trim(coalesce(_secretariat_name,'')),''),public.tenant_branding.hero_subtitle),
    updated_at=now();

  insert into public.municipality_settings(
    municipality_id,protocol_prefix,guide_prefix,timezone,locale,
    require_professional_registration,allow_digital_protocol,allow_walkin_protocol,
    general_settings,created_at,updated_at
  )
  values(
    _municipality_id,'PM','DAM','America/Sao_Paulo','pt-BR',
    true,true,false,
    case when _cnpj_clean is null then '{}'::jsonb else jsonb_build_object('cnpj',_cnpj_clean) end,
    now(),now()
  )
  on conflict (municipality_id) do update set
    general_settings=case
      when _cnpj_clean is null then public.municipality_settings.general_settings
      else coalesce(public.municipality_settings.general_settings,'{}'::jsonb)
           || jsonb_build_object('cnpj',_cnpj_clean)
    end,
    updated_at=now();

  insert into public.tenant_settings(
    tenant_id,cnpj,secretaria_responsavel,protocolo_prefixo,guia_prefixo,
    registro_profissional_obrigatorio,updated_at
  )
  values(
    _municipality_id,_cnpj_clean,nullif(trim(coalesce(_secretariat_name,'')),''),
    'PM','DAM',true,now()
  )
  on conflict (tenant_id) do update set
    cnpj=coalesce(excluded.cnpj,public.tenant_settings.cnpj),
    secretaria_responsavel=coalesce(excluded.secretaria_responsavel,public.tenant_settings.secretaria_responsavel),
    updated_at=now();

  return jsonb_build_object(
    'id',_municipality_id,
    'name',_name_clean,
    'city',_city_clean,
    'state',_state_clean,
    'slug',nullif(trim(coalesce(_slug,'')),''),
    'subdomain',nullif(trim(coalesce(_subdomain,'')),''),
    'status',_status_clean,
    'tenant_status',_tenant_status::text,
    'cnpj',_cnpj_clean
  );
end;
$function$;

-- Explicit master-only commercial patch. No logo, fee, Pix, settings of
-- another department or credentials are accepted in this command.
CREATE OR REPLACE FUNCTION public.save_municipality_commercial_settings_v270(
  _municipality_id uuid, _contact jsonb, _commercial jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public SET row_security=off AS $commercial$
DECLARE
  m public.municipalities%rowtype;
BEGIN
  IF public.is_master() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Somente a conta Master pode salvar o cadastro comercial' USING ERRCODE='42501';
  END IF;
  IF _municipality_id IS NULL OR jsonb_typeof(_contact) IS DISTINCT FROM 'object'
    OR jsonb_typeof(_commercial) IS DISTINCT FROM 'object'
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(_contact) k WHERE k NOT IN ('secretariat','email','phone','address','site'))
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(_commercial) k WHERE k NOT IN (
      'admin_contacts','cnpj','site','directorship','directorship_phone','directorship_email',
      'contract_number','contract_start','contract_end','monthly_fee','setup_fee','signature_mode','client_delivery_link'
    ))
  THEN RAISE EXCEPTION 'Cadastro comercial contém campos fora do escopo'; END IF;
  -- Serialize modifications of the institutional record and merge only this
  -- patch against the current row; never replay old operational snapshots.
  SELECT * INTO m FROM public.municipalities WHERE id=_municipality_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Prefeitura não encontrada'; END IF;
  UPDATE public.municipalities SET
    secretariat_name=CASE WHEN _contact ? 'secretariat' THEN nullif(_contact->>'secretariat','') ELSE secretariat_name END,
    email=CASE WHEN _contact ? 'email' THEN nullif(_contact->>'email','') ELSE email END,
    phone=CASE WHEN _contact ? 'phone' THEN nullif(_contact->>'phone','') ELSE phone END,
    address=CASE WHEN _contact ? 'address' THEN nullif(_contact->>'address','') ELSE address END,
    custom_domain=CASE WHEN _contact ? 'site' THEN nullif(_contact->>'site','') ELSE custom_domain END,
    updated_at=now()
  WHERE id=_municipality_id RETURNING * INTO m;
  UPDATE public.municipality_settings
    SET general_settings=coalesce(general_settings,'{}'::jsonb)||_commercial,updated_at=now()
    WHERE municipality_id=_municipality_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Configuração municipal ausente'; END IF;
  UPDATE public.tenant_settings SET
    cnpj=CASE WHEN _commercial ? 'cnpj' THEN coalesce(nullif(_commercial->>'cnpj',''),cnpj) ELSE cnpj END,
    email=CASE WHEN _contact ? 'email' THEN coalesce(m.email,email) ELSE email END,
    site=CASE WHEN _contact ? 'site' THEN coalesce(m.custom_domain,site) ELSE site END,
    secretaria_responsavel=CASE WHEN _contact ? 'secretariat' THEN coalesce(m.secretariat_name,secretaria_responsavel) ELSE secretaria_responsavel END,
    updated_at=now()
  WHERE tenant_id=_municipality_id;
  RETURN jsonb_build_object('municipality_id',_municipality_id);
END $commercial$;
REVOKE ALL ON FUNCTION public.save_municipality_commercial_settings_v270(uuid,jsonb,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.save_municipality_commercial_settings_v270(uuid,jsonb,jsonb) TO authenticated;

-- Serialize the existing general-settings merge as well, so a simultaneous
-- operational save cannot replay a snapshot read before the commercial patch.
DO $merge_guard$
DECLARE def text:=pg_get_functiondef('public.save_municipality_configuration(uuid,jsonb,jsonb)'::regprocedure);
BEGIN
  IF position('where ms.municipality_id=_municipality_id FOR UPDATE;' in def)=0 THEN
    IF position('where ms.municipality_id=_municipality_id;' in def)=0 THEN
      RAISE EXCEPTION 'Definição de configuração municipal mudou; revisar antes da V270';
    END IF;
    EXECUTE replace(def,'where ms.municipality_id=_municipality_id;','where ms.municipality_id=_municipality_id FOR UPDATE;');
  END IF;
END $merge_guard$;
NOTIFY pgrst,'reload schema';
