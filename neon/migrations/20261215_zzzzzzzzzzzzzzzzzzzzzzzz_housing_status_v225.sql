DO $patch$
DECLARE f text:=pg_get_functiondef('public.municipal_reurb_v157(uuid,text,jsonb)'::regprocedure);
 anchor text:=$src$'authorities',CASE WHEN mode='admin' THEN$src$;
BEGIN
 IF position('housingPendingV225' in f)>0 THEN RETURN; END IF;
 IF length(f)-length(replace(f,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'V225 context anchor';END IF;
 EXECUTE replace(f,anchor,$new$'housingPendingV225',CASE WHEN mode='admin' THEN (SELECT coalesce(jsonb_agg(to_jsonb(item) ORDER BY item.name,item.id),'[]'::jsonb)
 FROM (
 SELECT DISTINCT q.id,q.full_name AS name,CASE
 WHEN q.account_status IS DISTINCT FROM 'active' THEN 'inactive'
 WHEN q.role='prefeitura_supervisor' AND q.department_id=d.id THEN 'ready'
 WHEN q.role='prefeitura_supervisor' AND EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 ctx WHERE ctx.profile_id=q.id AND ctx.municipality_id=m AND ctx.base_role IS NOT NULL) AND NOT coalesce(l.management_authorized,false) THEN 'permission'
 WHEN q.role='prefeitura_supervisor' THEN 'switch'
 WHEN q.role NOT IN ('analista','financeiro','fiscal','setor_intersetorial') THEN 'role'
 WHEN NOT EXISTS(SELECT 1 FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=m AND sd.is_active WHERE s.profile_id=q.id AND s.municipality_id=m AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code) THEN 'assignment'
 WHEN NOT EXISTS(SELECT 1 FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=m AND sd.is_active WHERE s.profile_id=q.id AND s.municipality_id=m AND s.department_id=q.department_id AND s.role_code=q.role AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code) THEN 'activate'
 WHEN NOT coalesce(l.management_authorized,false) THEN 'permission'
 ELSE 'switch' END AS status
 FROM public.municipal_department_leadership_v191 l
 JOIN public.departments d ON d.id=l.department_id AND d.municipality_id=m AND d.is_active AND upper(d.code)='HAB'
 JOIN public.profiles q ON q.id=l.profile_id AND q.municipality_id=m AND q.deleted_at IS NULL
 WHERE l.municipality_id=m AND l.is_active AND l.kind IN ('diretoria','diretoria_adjunta')
 ) item WHERE item.status<>'ready') ELSE '[]'::jsonb END,$new$||anchor);
END $patch$;