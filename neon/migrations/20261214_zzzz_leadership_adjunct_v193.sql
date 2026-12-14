-- V193: cargos adjuntos na unidade existente, sem criar unidades ou conceder poderes.
BEGIN;
DO $constraint$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.municipal_department_leadership_v191'::regclass AND conname='municipal_department_leadership_kind_v193_check') THEN
  ALTER TABLE public.municipal_department_leadership_v191 ADD CONSTRAINT municipal_department_leadership_kind_v193_check CHECK (kind IN ('diretoria','secretaria','diretoria_adjunta','secretaria_adjunta'));
 END IF;
 ALTER TABLE public.municipal_department_leadership_v191 DROP CONSTRAINT IF EXISTS municipal_department_leadership_v191_kind_check;
END $constraint$;
CREATE OR REPLACE FUNCTION public.set_municipal_department_leadership_v191(m uuid,p uuid,d uuid,k text,enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $set$
DECLARE actor public.profiles%rowtype; target public.profiles%rowtype; unit public.departments%rowtype; changed uuid;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.municipality_id IS DISTINCT FROM m OR actor.role<>'prefeitura_admin' OR actor.id=p OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Somente o administrador desta Prefeitura pode designar outros servidores.' USING ERRCODE='42501'; END IF;
 IF k IS NULL OR k NOT IN('diretoria','secretaria','diretoria_adjunta','secretaria_adjunta') OR enabled IS NULL THEN RAISE EXCEPTION 'Tipo de designação inválido.'; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p AND municipality_id=m AND deleted_at IS NULL FOR UPDATE;
 IF target.id IS NULL OR (enabled AND (target.account_status IS DISTINCT FROM 'active' OR target.role NOT IN('prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial'))) THEN RAISE EXCEPTION 'Servidor interno elegível não encontrado.' USING ERRCODE='42501'; END IF;
 SELECT * INTO unit FROM public.departments WHERE id=d AND municipality_id=m;
 IF unit.id IS NULL OR (enabled AND (NOT unit.is_active OR (unit.unit_type='secretaria' AND k NOT IN('secretaria','secretaria_adjunta')) OR (unit.unit_type='diretoria' AND k NOT IN('diretoria','diretoria_adjunta')))) THEN RAISE EXCEPTION 'Selecione uma unidade ativa e um cargo compatível com o organograma da Prefeitura.' USING ERRCODE='42501'; END IF;
 IF enabled THEN
 INSERT INTO public.municipal_department_leadership_v191(municipality_id,profile_id,department_id,kind,updated_by) VALUES(m,p,d,k,actor.id)
 ON CONFLICT(municipality_id,profile_id,department_id,kind) DO UPDATE SET is_active=true,updated_by=actor.id,updated_at=now() WHERE NOT public.municipal_department_leadership_v191.is_active RETURNING id INTO changed;
 ELSE
 UPDATE public.municipal_department_leadership_v191 SET is_active=false,updated_by=actor.id,updated_at=now() WHERE municipality_id=m AND profile_id=p AND department_id=d AND kind=k AND is_active RETURNING id INTO changed;
 END IF;
 IF changed IS NOT NULL THEN INSERT INTO public.municipal_department_leadership_audit_v191(designation_id,municipality_id,actor_profile_id,event) VALUES(changed,m,actor.id,CASE WHEN enabled THEN 'grant' ELSE 'revoke' END); END IF;
 RETURN public.list_municipal_department_leadership_v191(m,p);
END $set$;
COMMIT;
NOTIFY pgrst,'reload schema';
