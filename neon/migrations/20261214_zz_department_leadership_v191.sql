-- V191: designação administrativa explícita por departamento, sem novos privilégios.
BEGIN;
CREATE TABLE IF NOT EXISTS public.municipal_department_leadership_v191 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 profile_id uuid NOT NULL REFERENCES public.profiles(id),
 department_id uuid NOT NULL REFERENCES public.departments(id),
 kind text NOT NULL CHECK (kind IN ('diretoria','secretaria')),
 is_active boolean NOT NULL DEFAULT true,
 updated_by uuid NOT NULL REFERENCES public.profiles(id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (municipality_id,profile_id,department_id,kind)
);
CREATE TABLE IF NOT EXISTS public.municipal_department_leadership_audit_v191 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 designation_id uuid NOT NULL REFERENCES public.municipal_department_leadership_v191(id),
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 actor_profile_id uuid NOT NULL REFERENCES public.profiles(id),
 event text NOT NULL CHECK(event IN ('grant','revoke')),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.municipal_department_leadership_v191 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_department_leadership_audit_v191 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.municipal_department_leadership_v191,public.municipal_department_leadership_audit_v191 FROM PUBLIC, anonymous, authenticated;
CREATE OR REPLACE FUNCTION public.list_municipal_department_leadership_v191(m uuid,p uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $list$
DECLARE actor public.profiles%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.municipality_id IS DISTINCT FROM m OR actor.role<>'prefeitura_admin' OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Consulta restrita à administração da Prefeitura.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles t WHERE t.id=p AND t.municipality_id=m AND t.deleted_at IS NULL) THEN RAISE EXCEPTION 'Servidor fora da Prefeitura.' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'municipalityId',a.municipality_id,'profileId',a.profile_id,'departmentId',a.department_id,'departmentName',d.name,'kind',a.kind,'isActive',d.is_active AND t.account_status='active' AND t.deleted_at IS NULL) ORDER BY d.name,a.kind),'[]'::jsonb)
 FROM public.municipal_department_leadership_v191 a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id JOIN public.profiles t ON t.id=a.profile_id AND t.municipality_id=a.municipality_id
 WHERE a.municipality_id=m AND a.profile_id=p AND a.is_active);
END $list$;
CREATE OR REPLACE FUNCTION public.set_municipal_department_leadership_v191(m uuid,p uuid,d uuid,k text,enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $set$
DECLARE actor public.profiles%rowtype; target public.profiles%rowtype; unit public.departments%rowtype; changed uuid;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.municipality_id IS DISTINCT FROM m OR actor.role<>'prefeitura_admin' OR actor.id=p OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Somente o administrador desta Prefeitura pode designar outros servidores.' USING ERRCODE='42501'; END IF;
 IF k IS NULL OR k NOT IN('diretoria','secretaria') OR enabled IS NULL THEN RAISE EXCEPTION 'Tipo de designação inválido.'; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p AND municipality_id=m AND deleted_at IS NULL FOR UPDATE;
 IF target.id IS NULL OR (enabled AND (target.account_status IS DISTINCT FROM 'active' OR target.role NOT IN('prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial'))) THEN RAISE EXCEPTION 'Servidor interno elegível não encontrado.' USING ERRCODE='42501'; END IF;
 SELECT * INTO unit FROM public.departments WHERE id=d AND municipality_id=m;
 IF unit.id IS NULL OR (enabled AND (NOT unit.is_active OR unit.unit_type IN('secretaria','diretoria'))) THEN RAISE EXCEPTION 'Selecione departamento ou subunidade ativa da Prefeitura.' USING ERRCODE='42501'; END IF;
 IF enabled THEN
 INSERT INTO public.municipal_department_leadership_v191(municipality_id,profile_id,department_id,kind,updated_by) VALUES(m,p,d,k,actor.id)
 ON CONFLICT(municipality_id,profile_id,department_id,kind) DO UPDATE SET is_active=true,updated_by=actor.id,updated_at=now() WHERE NOT public.municipal_department_leadership_v191.is_active RETURNING id INTO changed;
 ELSE
 UPDATE public.municipal_department_leadership_v191 SET is_active=false,updated_by=actor.id,updated_at=now() WHERE municipality_id=m AND profile_id=p AND department_id=d AND kind=k AND is_active RETURNING id INTO changed;
 END IF;
 IF changed IS NOT NULL THEN INSERT INTO public.municipal_department_leadership_audit_v191(designation_id,municipality_id,actor_profile_id,event) VALUES(changed,m,actor.id,CASE WHEN enabled THEN 'grant' ELSE 'revoke' END); END IF;
 RETURN public.list_municipal_department_leadership_v191(m,p);
END $set$;
REVOKE ALL ON FUNCTION public.list_municipal_department_leadership_v191(uuid,uuid),public.set_municipal_department_leadership_v191(uuid,uuid,uuid,text,boolean) FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION public.list_municipal_department_leadership_v191(uuid,uuid),public.set_municipal_department_leadership_v191(uuid,uuid,uuid,text,boolean) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
