-- V285: cargo/função institucional separado do perfil de acesso e da lotação.
-- Sem alteração a documentos assinados, dados históricos ou permissões.
BEGIN;

CREATE OR REPLACE FUNCTION private.confirmed_municipal_position_v285(value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
 SELECT CASE WHEN lower(btrim(coalesce(value,''))) IN ('','servidor municipal','equipe municipal','funcionário da prefeitura','cargo / função não cadastrado','cargo não informado') THEN NULL ELSE btrim(value) END;
$$;

CREATE OR REPLACE FUNCTION private.municipal_staff_position_v285(m uuid, target uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public SET row_security TO off AS $$
 SELECT private.confirmed_municipal_position_v285(t.position_title)
 FROM public.profiles p
 JOIN public.tenant_memberships t ON t.tenant_id=m AND t.is_active AND t.deleted_at IS NULL
   AND (t.profile_id=p.id OR (t.profile_id IS NULL AND t.user_id=p.user_id))
 WHERE p.id=target AND p.municipality_id=m AND p.deleted_at IS NULL
 ORDER BY (t.profile_id=p.id) DESC NULLS LAST,t.updated_at DESC NULLS LAST,t.department,t.position_title
 LIMIT 1;
$$;

REVOKE ALL ON FUNCTION private.confirmed_municipal_position_v285(text), private.municipal_staff_position_v285(uuid,uuid) FROM PUBLIC,authenticated;

CREATE OR REPLACE FUNCTION private.municipal_communication_identity_v1(m uuid, target uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
WITH RECURSIVE person AS (
 SELECT p.id,p.full_name,p.role,p.department_id,p.municipality_id,
 tm.department AS legacy_department,tm.position_title,
 CASE WHEN p.role='prefeitura_admin' THEN NULL ELSE coalesce(primary_unit.id,fixed_unit.id,department.id,legacy_unit.id) END AS organogram_id
 FROM public.profiles p
 LEFT JOIN LATERAL (SELECT nullif(btrim(t.department),'') department,nullif(btrim(t.position_title),'') position_title
 FROM public.tenant_memberships t WHERE t.tenant_id=m AND t.is_active AND t.deleted_at IS NULL AND (t.profile_id=p.id OR (t.profile_id IS NULL AND t.user_id=p.user_id))
 ORDER BY (t.profile_id=p.id) DESC NULLS LAST,t.updated_at DESC NULLS LAST,t.department,t.position_title LIMIT 1) tm ON true
 LEFT JOIN public.departments department ON department.id=p.department_id AND department.municipality_id=m AND department.is_active
 LEFT JOIN LATERAL(SELECT d.id FROM public.municipal_authority_designations a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id AND d.unit_type=a.authority_kind WHERE a.profile_id=p.id AND a.municipality_id=m AND a.is_active AND a.is_primary AND d.is_active ORDER BY d.id LIMIT 1) primary_unit ON true
 LEFT JOIN LATERAL(SELECT d.id FROM public.municipal_staff_identity_primary f JOIN public.departments d ON d.id=f.department_id AND d.municipality_id=f.municipality_id AND d.is_active WHERE f.profile_id=p.id AND f.municipality_id=m AND (p.department_id=f.department_id OR EXISTS(SELECT 1 FROM public.municipal_staff_assignments a WHERE a.profile_id=p.id AND a.municipality_id=m AND a.department_id=f.department_id AND a.is_active)) ORDER BY d.id LIMIT 1) fixed_unit ON true
 LEFT JOIN LATERAL(SELECT (array_agg(d.id ORDER BY d.id))[1] id FROM public.departments d WHERE d.municipality_id=m AND d.is_active AND tm.department IS NOT NULL AND (lower(btrim(d.name))=lower(tm.department) OR lower(btrim(d.code))=lower(tm.department)) HAVING count(*)=1) legacy_unit ON true
 WHERE p.id=target AND p.municipality_id=m AND p.deleted_at IS NULL
), chain AS (
 SELECT d.id,d.parent_department_id,d.name,d.code,0 depth,ARRAY[d.id] visited FROM public.departments d JOIN person p ON p.organogram_id=d.id WHERE d.municipality_id=m AND d.is_active
 UNION ALL SELECT d.id,d.parent_department_id,d.name,d.code,c.depth+1,c.visited||d.id FROM public.departments d JOIN chain c ON d.id=c.parent_department_id WHERE d.municipality_id=m AND d.is_active AND c.depth<24 AND NOT d.id=ANY(c.visited)
)
SELECT jsonb_build_object('id',p.id,'name',p.full_name,'role',p.role,'department_id',p.department_id,
 'title',coalesce(private.confirmed_municipal_position_v285(p.position_title),'Cargo / função não cadastrado'),
 'titleRegistered',private.confirmed_municipal_position_v285(p.position_title) IS NOT NULL,
 'municipality',(SELECT name FROM public.municipalities WHERE id=m),
 'code',CASE WHEN p.role='prefeitura_admin' THEN 'ADM-PREF' ELSE (SELECT nullif(btrim(code),'') FROM chain WHERE depth=0) END,
 'organogram',CASE WHEN p.role='prefeitura_admin' THEN 'ADM-PREF — Administração da Prefeitura' WHEN p.organogram_id IS NOT NULL THEN coalesce((SELECT string_agg(concat_ws(' — ',nullif(code,''),name),' / ' ORDER BY depth DESC) FROM chain),'') WHEN p.legacy_department IS NOT NULL THEN p.legacy_department||' (lotação cadastrada; vínculo a regularizar)' ELSE 'Lotação a regularizar no organograma' END,
 'organogramSource',CASE WHEN p.role='prefeitura_admin' THEN 'admin_role' WHEN p.organogram_id IS NOT NULL THEN 'organogram' WHEN p.legacy_department IS NOT NULL THEN 'registered_department' ELSE 'unlinked' END)
FROM person p;
$function$
;

CREATE OR REPLACE FUNCTION public._apply_staff_context_v1(_profile_id uuid, _municipality_id uuid, _department_id uuid, _role_code text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
 v_name text;
 v_role_id uuid;
 v_membership_id uuid;
 v_position_title text;
BEGIN
 IF _role_code NOT IN ('analista','financeiro','fiscal','setor_intersetorial') THEN
   RAISE EXCEPTION 'Papel operacional inválido';
 END IF;
 SELECT d.name INTO v_name FROM public.departments d
 WHERE d.id=_department_id AND d.municipality_id=_municipality_id AND d.is_active;
 IF v_name IS NULL OR public._staff_role_for_department_v1(v_name)<>_role_code THEN
   RAISE EXCEPTION 'A unidade não corresponde ao perfil operacional autorizado';
 END IF;
 SELECT id INTO v_role_id FROM public.roles WHERE code::text=_role_code LIMIT 1;
 IF v_role_id IS NULL THEN RAISE EXCEPTION 'Papel operacional indisponível'; END IF;
 UPDATE public.profiles SET role=_role_code,department_id=_department_id,updated_at=now()
 WHERE id=_profile_id AND municipality_id=_municipality_id
   AND account_status='active' AND deleted_at IS NULL
   AND role IN ('analista','financeiro','fiscal','setor_intersetorial');
 IF NOT FOUND THEN RAISE EXCEPTION 'Conta interna indisponível'; END IF;

 -- Capturar somente o cargo do vínculo ativo, nunca de um papel antigo.
 v_position_title:=private.municipal_staff_position_v285(_municipality_id,_profile_id);

 -- A fonte de current_role_code() só pode ter um papel ativo.
 UPDATE public.tenant_memberships SET is_active=false,
   deleted_at=coalesce(deleted_at,now()),updated_at=now()
 WHERE tenant_id=_municipality_id AND profile_id=_profile_id
   AND role_id<>v_role_id AND is_active=true AND deleted_at IS NULL;
 SELECT id INTO v_membership_id FROM public.tenant_memberships
 WHERE tenant_id=_municipality_id AND profile_id=_profile_id AND role_id=v_role_id
 ORDER BY updated_at DESC NULLS LAST LIMIT 1 FOR UPDATE;
 IF v_membership_id IS NOT NULL THEN
   UPDATE public.tenant_memberships
   SET department=v_name,position_title=v_position_title,is_active=true,deleted_at=NULL,updated_at=now()
   WHERE id=v_membership_id;
 ELSE
   INSERT INTO public.tenant_memberships(
     tenant_id,profile_id,role_id,department,position_title,is_active,created_at,updated_at
   ) VALUES(_municipality_id,_profile_id,v_role_id,v_name,v_position_title,true,now(),now());
 END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION private.enter_mixed_management_v203(p uuid, m uuid, unit_name text, original_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
DECLARE supervisor_id uuid; membership_id uuid; position_title_now text;
BEGIN
 IF original_role NOT IN('analista','financeiro','fiscal','setor_intersetorial') THEN RAISE EXCEPTION 'Papel operacional inválido.' USING ERRCODE='42501'; END IF;
 IF (SELECT count(*) FROM public.tenant_memberships tm WHERE tm.profile_id=p AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL)<>1
 OR NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles r ON r.id=tm.role_id WHERE tm.profile_id=p AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL AND r.code::text=original_role)
 OR EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.profiles x ON x.id=p AND x.user_id=tm.user_id WHERE tm.profile_id IS NULL AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL) THEN RAISE EXCEPTION 'Vínculo institucional ambíguo; solicite revisão do cadastro.' USING ERRCODE='42501'; END IF;
 SELECT id INTO STRICT supervisor_id FROM public.roles WHERE code::text='prefeitura_supervisor';
 SELECT id INTO membership_id FROM public.tenant_memberships WHERE profile_id=p AND tenant_id=m AND role_id=supervisor_id ORDER BY updated_at DESC NULLS LAST,id LIMIT 1 FOR UPDATE;
 UPDATE public.profiles SET role='prefeitura_supervisor',updated_at=now() WHERE id=p AND municipality_id=m AND role=original_role AND account_status='active' AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Perfil operacional não confirmado.' USING ERRCODE='42501'; END IF;
 position_title_now:=private.municipal_staff_position_v285(m,p);
 UPDATE public.tenant_memberships SET is_active=false,deleted_at=now(),updated_at=now() WHERE profile_id=p AND tenant_id=m AND role_id<>supervisor_id AND is_active AND deleted_at IS NULL;
 IF membership_id IS NULL THEN INSERT INTO public.tenant_memberships(profile_id,tenant_id,role_id,department,position_title,is_active) VALUES(p,m,supervisor_id,unit_name,position_title_now,true);
 ELSE UPDATE public.tenant_memberships SET department=unit_name,position_title=position_title_now,is_active=true,deleted_at=NULL,updated_at=now() WHERE id=membership_id; END IF;
END $function$
;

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
        WHEN lower(btrim(coalesce(member.level_name,''))) IN ('1','nivel 1','nível 1') THEN 1
        WHEN lower(btrim(coalesce(member.level_name,''))) IN ('2','nivel 2','nível 2') THEN 2
        WHEN lower(btrim(coalesce(member.level_name,''))) IN ('3','nivel 3','nível 3') THEN 3
        WHEN COALESCE(member.role_code, p.role) = 'prefeitura_supervisor' THEN 2
        ELSE 1
      END,
      'title', CASE WHEN COALESCE(member.role_code,p.role) IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') THEN COALESCE(private.confirmed_municipal_position_v285(member.position_title),'') ELSE COALESCE(NULLIF(member.position_title, ''), member.role_label, '') END,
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
$function$
;

DO $migration$
DECLARE def text; old_text text := ' snap:=jsonb_build_object(''id'',d.id,''number'',d.number,''municipality'',m,''kind'',d.kind,''author'',d.author_id'; new_text text;
BEGIN
 SELECT pg_get_functiondef('public.municipal_ti_workspace_v1(uuid,text,jsonb)'::regprocedure) INTO def;
 IF position('private.municipal_staff_position_v285(m,p.id) IS NULL' in def)>0 THEN RETURN; END IF;
 IF position(old_text in def)=0 OR (length(def)-length(replace(def,old_text,'')))/length(old_text)<>1 THEN
   RAISE EXCEPTION 'V285: versão de assinatura não reconhecida; migração cancelada.';
 END IF;
 new_text:=' IF private.municipal_staff_position_v285(m,p.id) IS NULL THEN RAISE EXCEPTION ''Cadastre o cargo ou função do signatário no cadastro municipal antes de assinar.'' USING ERRCODE=''22023''; END IF;'||chr(10)||old_text;
 EXECUTE replace(def,old_text,new_text);
END $migration$;

COMMIT;
