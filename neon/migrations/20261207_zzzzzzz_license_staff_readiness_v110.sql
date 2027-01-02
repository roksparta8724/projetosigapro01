-- V110: validate staffing before enabling licenses; secondary authorized assignments count only for readiness, not access.
BEGIN;
CREATE OR REPLACE FUNCTION private.license_staff_readiness_v110(m uuid)
RETURNS TABLE(profile_id uuid,department_id uuid,department_code text,role_code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $ready$
 SELECT p.id,d.id,upper(d.code),p.role::text
 FROM public.profiles p JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=m AND d.is_active
 WHERE p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL
 AND p.role IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro')
 UNION
 SELECT p.id,d.id,upper(d.code),s.role_code
 FROM public.municipal_staff_assignments s JOIN public.profiles p ON p.id=s.profile_id AND p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL
 JOIN public.departments d ON d.id=s.department_id AND d.municipality_id=m AND d.is_active
 WHERE s.municipality_id=m AND s.is_active AND p.role IN('fiscal','setor_intersetorial','analista','financeiro')
 AND s.role_code IN('fiscal','setor_intersetorial','analista','financeiro')
$ready$;
REVOKE ALL ON FUNCTION private.license_staff_readiness_v110(uuid) FROM PUBLIC,authenticated,anonymous;
DO $patch$
DECLARE def text;
BEGIN
 SELECT pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure) INTO def;
 IF position('private.license_staff_readiness_v110(m)' in def)>0 THEN RETURN; END IF;
 IF position($oldforward$IF NOT EXISTS(SELECT 1 FROM public.departments z JOIN public.profiles u ON u.department_id=z.id AND u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND u.role IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND u.id<>d.authority_id WHERE z.id=d.review_department_id AND z.municipality_id=m AND z.is_active) THEN RAISE EXCEPTION 'Unidade técnica sem servidor habilitado e distinto da autoridade.';END IF;$oldforward$ in def)=0 OR position($oldfinance$NOT EXISTS(SELECT 1 FROM public.profiles u JOIN public.departments z ON z.id=u.department_id AND z.municipality_id=m AND z.is_active AND upper(z.code) IN('FIN','TRIB') WHERE u.municipality_id=m AND u.account_status='active' AND u.deleted_at IS NULL AND u.role IN('financeiro','setor_intersetorial','prefeitura_supervisor') AND u.id IS DISTINCT FROM target_authority AND u.department_id IS DISTINCT FROM target_dept)$oldfinance$ in def)=0 OR position($marker$  config:=coalesce(payload->'options','{}'::jsonb);$marker$ in def)=0 THEN RAISE EXCEPTION 'V110: versão anterior de licenciamento incompatível; não aplicar parcialmente.'; END IF;
 def:=replace(def,$oldforward$IF NOT EXISTS(SELECT 1 FROM public.departments z JOIN public.profiles u ON u.department_id=z.id AND u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND u.role IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND u.id<>d.authority_id WHERE z.id=d.review_department_id AND z.municipality_id=m AND z.is_active) THEN RAISE EXCEPTION 'Unidade técnica sem servidor habilitado e distinto da autoridade.';END IF;$oldforward$,$newforward$IF NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_id=d.review_department_id AND u.profile_id IS DISTINCT FROM d.authority_id AND u.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (u.department_code NOT IN('FIN','TRIB') OR u.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Unidade técnica sem servidor habilitado e distinto da autoridade.';END IF;$newforward$);
 def:=replace(def,$oldfinance$NOT EXISTS(SELECT 1 FROM public.profiles u JOIN public.departments z ON z.id=u.department_id AND z.municipality_id=m AND z.is_active AND upper(z.code) IN('FIN','TRIB') WHERE u.municipality_id=m AND u.account_status='active' AND u.deleted_at IS NULL AND u.role IN('financeiro','setor_intersetorial','prefeitura_supervisor') AND u.id IS DISTINCT FROM target_authority AND u.department_id IS DISTINCT FROM target_dept)$oldfinance$,$newfinance$NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) f JOIN private.license_staff_readiness_v110(m) v ON v.department_id=target_dept AND v.profile_id IS DISTINCT FROM f.profile_id AND v.profile_id IS DISTINCT FROM target_authority AND v.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (v.department_code NOT IN('FIN','TRIB') OR v.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor')) WHERE f.department_code IN('FIN','TRIB') AND f.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor') AND f.profile_id IS DISTINCT FROM target_authority AND f.department_id IS DISTINCT FROM target_dept)$newfinance$);
 def:=replace(def,$marker$  config:=coalesce(payload->'options','{}'::jsonb);$marker$,$newpreflight$  IF coalesce((payload->>'active')::boolean,false) AND NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'Cadastre um servidor autorizado no Protocolo antes de habilitar a modalidade.';END IF;
  IF coalesce((payload->>'active')::boolean,false) AND NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_id=target_dept AND u.profile_id IS DISTINCT FROM target_authority AND u.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (u.department_code NOT IN('FIN','TRIB') OR u.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Cadastre um servidor habilitado na unidade técnica, distinto da autoridade, antes de habilitar a modalidade.';END IF;
  config:=coalesce(payload->'options','{}'::jsonb);$newpreflight$);
 EXECUTE def;
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;
