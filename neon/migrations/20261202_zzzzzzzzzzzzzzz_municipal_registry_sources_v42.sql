-- V42: institutional registry sources; no credentials or unverified external requests.
CREATE TABLE IF NOT EXISTS private.municipal_registry_sources_v42 (
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('tributario','geografico','sinter')),
 provider text NOT NULL CHECK(length(provider) BETWEEN 2 AND 120),
 transport text NOT NULL CHECK(transport IN ('csv','json','api')),
 documentation_url text NOT NULL DEFAULT '',
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(municipality_id,kind)
);
ALTER TABLE private.municipal_registry_sources_v42 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.municipal_registry_sources_v42 FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE FUNCTION public.municipal_registry_sources_v42(m uuid,a text,p jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=off AS $f$
DECLARE actor uuid:=public.current_profile_id(); profile public.profiles%ROWTYPE; admin boolean; dep text; k text; provider_name text; method text; doc text; sources jsonb; n bigint; duplicates bigint; last_import timestamptz;
BEGIN
 SELECT * INTO profile FROM public.profiles WHERE id=actor AND municipality_id=m AND deleted_at IS NULL AND account_status='active';
 IF profile.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 admin:=profile.role='prefeitura_admin';
 SELECT upper(code) INTO dep FROM public.departments WHERE id=profile.department_id AND municipality_id=m AND is_active;
 IF NOT admin AND NOT coalesce(dep='IPTU' AND profile.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor','fiscal'),false) THEN RAISE EXCEPTION 'Acesso restrito ao cadastro imobiliário.' USING ERRCODE='42501'; END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN admin THEN 'module:Configurações' ELSE 'module:Financeiro' END,0);
 IF a='save' THEN
  IF NOT admin THEN RAISE EXCEPTION 'Configuração exclusiva do administrador municipal.' USING ERRCODE='42501'; END IF;
  k:=coalesce(p->>'kind','');provider_name:=btrim(coalesce(p->>'provider',''));method:=coalesce(p->>'transport','');doc:=btrim(coalesce(p->>'documentation_url',''));
  IF k NOT IN ('tributario','geografico','sinter') OR method NOT IN ('csv','json','api') OR length(provider_name) NOT BETWEEN 2 AND 120 OR length(doc)>500 OR (doc<>'' AND doc !~ '^https://[A-Za-z0-9.-]+(/[A-Za-z0-9._~/%-]*)?$') THEN RAISE EXCEPTION 'Dados da fonte inválidos. Use URL HTTPS de documentação sem credenciais nem parâmetros.'; END IF;
  INSERT INTO private.municipal_registry_sources_v42(municipality_id,kind,provider,transport,documentation_url,updated_by) VALUES(m,k,provider_name,method,doc,actor)
  ON CONFLICT(municipality_id,kind) DO UPDATE SET provider=excluded.provider,transport=excluded.transport,documentation_url=excluded.documentation_url,updated_by=actor,updated_at=clock_timestamp();
 ELSIF a<>'status' THEN RAISE EXCEPTION 'Operação inválida.'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',s.kind,'provider',s.provider,'transport',s.transport,'documentation_url',s.documentation_url,'updated_at',s.updated_at,'status',CASE WHEN s.transport='api' THEN 'pending_homologation' ELSE 'file_ready' END) ORDER BY s.kind),'[]') INTO sources FROM private.municipal_registry_sources_v42 s WHERE s.municipality_id=m;
 SELECT count(*),count(*)-count(DISTINCT lower(btrim(iptu_code))) INTO n,duplicates FROM public.properties WHERE municipality_id=m AND tenant_id=m;
 SELECT max(created_at) INTO last_import FROM public.municipal_registry_audit WHERE municipality_id=m;
 RETURN jsonb_build_object('municipality_id',m,'can_configure',admin,'sources',sources,'total',n,'duplicate_rows',duplicates,'last_registry_event',last_import);
END $f$;
REVOKE ALL ON FUNCTION public.municipal_registry_sources_v42(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_registry_sources_v42(uuid,text,jsonb) TO authenticated;
