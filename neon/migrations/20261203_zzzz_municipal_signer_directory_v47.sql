-- Complete paginated municipal directory, using the same authorization as signature requests.
CREATE OR REPLACE FUNCTION public.municipal_signer_directory_v47(m uuid,search_text text DEFAULT '',page_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private AS $fn$
DECLARE p public.profiles%rowtype; result jsonb; q text; off int;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND deleted_at IS NULL AND account_status='active' AND role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial');
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Identidade municipal não autorizada.' USING ERRCODE='42501';END IF;
 IF p.role<>'prefeitura_admin' AND coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false) AND NOT EXISTS(SELECT 1 FROM public.municipal_ti_effective_grants_v1(m,p.id) g WHERE g.folder='comunicacoes' AND g.can_edit) THEN RAISE EXCEPTION 'Pasta não autorizada.' USING ERRCODE='42501';END IF;
 q:=translate(lower(btrim(left(coalesce(search_text,''),120))),'áàâãéêíóôõúüç','aaaaeeiooouuc');off:=greatest(0,least(100000,coalesce(page_offset,0)));
 SELECT jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.full_name,t.id),'[]'::jsonb)) INTO result FROM (
 SELECT u.id,u.full_name,ctx->>'name' AS name,ctx->>'title' AS title,ctx->>'organogram' AS organogram,ctx->>'code' AS code,ctx->>'organogramSource' AS "organogramSource",
 (u.id<>p.id AND u.account_status='active' AND (u.role='prefeitura_admin' OR NOT coalesce(public.is_municipal_ti_department_v1(m,u.department_id),false) OR EXISTS(SELECT 1 FROM public.municipal_ti_effective_grants_v1(m,u.id) g WHERE g.folder='comunicacoes' AND g.can_edit))) AS "canRequestSignature",
 CASE WHEN u.id=p.id THEN 'Use a assinatura pessoal' WHEN u.account_status<>'active' THEN 'Conta não ativa' ELSE 'Permissão de assinatura necessária' END AS "unavailableReason"
 FROM public.profiles u CROSS JOIN LATERAL (SELECT private.municipal_communication_identity_v1(m,u.id) AS ctx) s
 WHERE u.municipality_id=m AND u.deleted_at IS NULL AND u.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial')
 AND position(q IN translate(lower(concat_ws(' ',u.full_name,ctx->>'organogram',ctx->>'title',ctx->>'code')),'áàâãéêíóôõúüç','aaaaeeiooouuc'))>0
 ORDER BY u.full_name,u.id LIMIT 31 OFFSET off) t;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.municipal_signer_directory_v47(uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.municipal_signer_directory_v47(uuid,text,integer) TO authenticated;
