-- Administrative amounts only. No guide, bank, settlement or membership writes.
CREATE OR REPLACE FUNCTION private.can_manage_fees_v244(m uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS (
  SELECT 1 FROM public.profiles p WHERE p.id=public.current_profile_id()
  AND p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL
  AND (p.role='prefeitura_admin' OR (
    public.municipal_ti_active_sector_v1(m,p.id)='TI'
    AND public.municipal_ti_support_v1(m,p.id)
    AND EXISTS(SELECT 1 FROM public.departments d WHERE d.id=p.department_id
      AND d.municipality_id=m AND d.code='TI' AND d.is_active)
  )))
$$;
REVOKE ALL ON FUNCTION private.can_manage_fees_v244(uuid) FROM PUBLIC,authenticated;

CREATE OR REPLACE FUNCTION public.municipal_fee_settings_v244(m uuid, payload jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
 g jsonb; t public.tenant_settings%rowtype; original jsonb; v jsonb;
 k text; row_data jsonb; amount numeric; updated_general jsonb; field text;
BEGIN
 IF NOT private.can_manage_fees_v244(m) THEN
   RAISE EXCEPTION 'Somente o administrador da Prefeitura ou a TI Geral delegada pode configurar valores.' USING ERRCODE='42501';
 END IF;
 IF payload IS NOT NULL THEN
   PERFORM 1 FROM public.municipality_settings WHERE municipality_id=m FOR UPDATE;
   PERFORM 1 FROM public.tenant_settings WHERE tenant_id=m FOR UPDATE;
 END IF;
 SELECT coalesce(general_settings,'{}'::jsonb) INTO g FROM public.municipality_settings WHERE municipality_id=m;
 SELECT * INTO t FROM public.tenant_settings WHERE tenant_id=m;
 IF NOT FOUND OR g IS NULL THEN RAISE EXCEPTION 'Cadastro financeiro municipal incompleto.'; END IF;
 original:=jsonb_build_object(
   'taxaProtocolo',coalesce(g->>'taxa_protocolo',g->>'fee_protocol',t.taxa_protocolo::text)::numeric,
   'taxaIssPorMetroQuadrado',coalesce(g->>'taxa_iss_por_metro_quadrado',g->>'fee_iss_m2',t.taxa_iss_por_metro_quadrado::text)::numeric,
   'taxaAprovacaoFinal',coalesce(g->>'taxa_aprovacao_final',g->>'fee_final_approval',t.taxa_aprovacao_final::text)::numeric,
   'approvalAliquotPercent',coalesce((g->>'approval_aliquot_percent')::numeric,5),
   'issRateProfiles',g->'iss_rate_profiles','approvalRateProfiles',g->'approval_rate_profiles',
   'protocolLedger',t.taxa_protocolo);
 IF payload IS NULL THEN RETURN original; END IF;
 IF payload->'expected' IS DISTINCT FROM original THEN RAISE EXCEPTION 'A tabela mudou. Recarregue os valores antes de salvar.'; END IF;
 v:=payload->'values';
 FOREACH k IN ARRAY ARRAY['taxaProtocolo','taxaIssPorMetroQuadrado','taxaAprovacaoFinal','approvalAliquotPercent'] LOOP
   IF jsonb_typeof(v->k) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Preencha os valores financeiros.'; END IF;
   amount:=(v->>k)::numeric;
   IF amount<0 OR amount>100000000 OR round(amount,2)<>amount OR (k='approvalAliquotPercent' AND amount>100) THEN
     RAISE EXCEPTION 'Revise os valores e a alíquota. Use até duas casas decimais.';
   END IF;
 END LOOP;
 FOREACH k IN ARRAY ARRAY['issRateProfiles','approvalRateProfiles'] LOOP
   IF jsonb_typeof(v->k) IS DISTINCT FROM 'array' OR jsonb_array_length(v->k) NOT BETWEEN 1 AND 200
     OR (SELECT count(DISTINCT j->>'id') FROM jsonb_array_elements(v->k) j)<>jsonb_array_length(v->k)
     THEN RAISE EXCEPTION 'Tabela de categorias inválida.'; END IF;
   IF jsonb_typeof(original->k)='array' AND jsonb_array_length(original->k)>0 AND
     (SELECT jsonb_agg(j-'rate'-'permitFee' ORDER BY n) FROM jsonb_array_elements(original->k) WITH ORDINALITY a(j,n))
     IS DISTINCT FROM
     (SELECT jsonb_agg(j-'rate'-'permitFee' ORDER BY n) FROM jsonb_array_elements(v->k) WITH ORDINALITY a(j,n))
     THEN RAISE EXCEPTION 'As categorias não podem ser alteradas nesta tela.'; END IF;
   FOR row_data IN SELECT value FROM jsonb_array_elements(v->k) LOOP
     IF nullif(btrim(row_data->>'label'),'') IS NULL OR NOT(row_data?'rate') THEN RAISE EXCEPTION 'Categoria incompleta.'; END IF;
     FOREACH field IN ARRAY ARRAY['rate','permitFee'] LOOP
       IF NOT row_data?field THEN CONTINUE; END IF;
       IF jsonb_typeof(row_data->field)<>'number' THEN RAISE EXCEPTION 'Valor de categoria inválido.'; END IF;
       amount:=(row_data->>field)::numeric;
       IF amount<0 OR amount>100000000 OR round(amount,2)<>amount THEN RAISE EXCEPTION 'Valor de categoria inválido.'; END IF;
     END LOOP;
   END LOOP;
 END LOOP;
 updated_general:=g||jsonb_build_object('taxa_protocolo',v->'taxaProtocolo','fee_protocol',v->'taxaProtocolo',
   'taxa_iss_por_metro_quadrado',v->'taxaIssPorMetroQuadrado','fee_iss_m2',v->'taxaIssPorMetroQuadrado',
   'taxa_aprovacao_final',v->'taxaAprovacaoFinal','fee_final_approval',v->'taxaAprovacaoFinal',
   'approval_aliquot_percent',v->'approvalAliquotPercent','iss_rate_profiles',v->'issRateProfiles','approval_rate_profiles',v->'approvalRateProfiles');
 UPDATE public.municipality_settings SET general_settings=updated_general WHERE municipality_id=m;
 UPDATE public.tenant_settings SET taxa_protocolo=(v->>'taxaProtocolo')::numeric,
   taxa_iss_por_metro_quadrado=(v->>'taxaIssPorMetroQuadrado')::numeric,
   taxa_aprovacao_final=(v->>'taxaAprovacaoFinal')::numeric,updated_at=now() WHERE tenant_id=m;
 v:=public.municipal_fee_settings_v244(m,NULL);
 INSERT INTO public.audit_logs(municipality_id,actor_profile_id,action,entity,entity_id,details)
 VALUES(m,public.current_profile_id(),'municipal_fees_updated','municipality_settings',m,jsonb_build_object('before',original,'after',v));
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.municipal_fee_settings_v244(uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.municipal_fee_settings_v244(uuid,jsonb) TO authenticated;

-- Older general-purpose endpoints must not let operational profiles edit fees.
CREATE OR REPLACE FUNCTION private.guard_municipal_fees_v244()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE m uuid;
BEGIN
 IF TG_TABLE_NAME='tenant_settings' THEN
   m:=NEW.tenant_id;
   IF (NEW.taxa_protocolo,NEW.taxa_iss_por_metro_quadrado,NEW.taxa_aprovacao_final)
    IS NOT DISTINCT FROM (OLD.taxa_protocolo,OLD.taxa_iss_por_metro_quadrado,OLD.taxa_aprovacao_final) THEN RETURN NEW; END IF;
 ELSE
   m:=NEW.municipality_id;
   IF NOT EXISTS (SELECT 1 FROM unnest(ARRAY['fee_protocol','taxa_protocolo','fee_iss_m2','taxa_iss_por_metro_quadrado',
     'fee_final_approval','taxa_aprovacao_final','iss_rate_profiles','approval_rate_profiles','approval_aliquot_percent',
     'iss_stage_enabled','final_approval_fee_enabled','construction_guide_issuer_mode']) AS keys(field)
     WHERE OLD.general_settings->field IS DISTINCT FROM NEW.general_settings->field) THEN RETURN NEW; END IF;
 END IF;
 IF public.current_profile_id() IS NOT NULL AND NOT coalesce(public.is_master(),false) AND NOT private.can_manage_fees_v244(m)
 THEN RAISE EXCEPTION 'Perfil sem autorização para alterar valores financeiros.' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.guard_municipal_fees_v244() FROM PUBLIC,authenticated;
CREATE OR REPLACE TRIGGER guard_fees_v244 BEFORE UPDATE OF general_settings ON public.municipality_settings
 FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_fees_v244();
CREATE OR REPLACE TRIGGER guard_fees_v244 BEFORE UPDATE OF taxa_protocolo,taxa_iss_por_metro_quadrado,taxa_aprovacao_final ON public.tenant_settings
 FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_fees_v244();
NOTIFY pgrst,'reload schema';
