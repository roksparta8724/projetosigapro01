BEGIN;
-- Explicit technical competence: no existing grant is elevated by this migration.
ALTER TABLE public.municipal_ti_folder_grants DROP CONSTRAINT IF EXISTS municipal_ti_folder_grants_folder_check;
ALTER TABLE public.municipal_ti_folder_grants ADD CONSTRAINT municipal_ti_folder_grants_folder_check CHECK(folder IN ('servidores','organograma','historico','comunicacoes','diagnostico_integracoes','contatos_institucionais','identidade_visual','incidentes_tecnicos','integracoes_cadastrais'));
CREATE OR REPLACE FUNCTION public.municipal_ti_sector_defaults_v1(model text)
RETURNS TABLE(folder text,can_edit boolean) LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $fn$
 SELECT v.folder,v.can_edit FROM (VALUES ('servidores',true),('organograma',true),('comunicacoes',true),('historico',false),('diagnostico_integracoes',false),('contatos_institucionais',true),('identidade_visual',true),('incidentes_tecnicos',true),('integracoes_cadastrais',true)) v(folder,can_edit)
 WHERE CASE model WHEN 'TI-INF' THEN v.folder IN ('diagnostico_integracoes','historico','incidentes_tecnicos','integracoes_cadastrais') WHEN 'TI-SIS' THEN v.folder IN ('contatos_institucionais','identidade_visual','comunicacoes','diagnostico_integracoes','historico','integracoes_cadastrais') WHEN 'TI-ACE' THEN v.folder IN ('servidores','organograma','comunicacoes','historico') WHEN 'TI' THEN true ELSE v.folder='historico' END
$fn$;
DO $patch$
DECLARE s text; old_list text:='''servidores'',''organograma'',''historico'',''comunicacoes'',''diagnostico_integracoes'',''contatos_institucionais'',''identidade_visual'',''incidentes_tecnicos'''; new_list text:=old_list||',''integracoes_cadastrais'''; gate text;
BEGIN
 SELECT pg_get_functiondef('public.municipal_ti_workspace_v1(uuid,text,jsonb)'::regprocedure) INTO s;
 IF position('''integracoes_cadastrais''' in s)=0 THEN
  IF position(old_list in s)=0 THEN RAISE EXCEPTION 'TI grant contract changed'; END IF;
  EXECUTE replace(s,old_list,new_list);
 END IF;
 SELECT pg_get_functiondef('public.municipal_registry_sources_v42(uuid,text,jsonb)'::regprocedure) INTO s;
 IF position('''integracoes_cadastrais''' in s)=0 THEN
  gate:='IF NOT admin AND NOT coalesce(dep=''IPTU'' AND profile.role IN (''financeiro'',''setor_intersetorial'',''prefeitura_supervisor'',''fiscal''),false) THEN RAISE EXCEPTION ''Acesso restrito ao cadastro imobiliário.'' USING ERRCODE=''42501''; END IF;';
  IF position(gate in s)=0 OR position('IF NOT admin THEN RAISE EXCEPTION ''Configuração exclusiva do administrador municipal.''' in s)=0 THEN RAISE EXCEPTION 'Source permission contract changed';END IF;
  s:=replace(s,gate,'IF NOT admin AND NOT public.municipal_ti_shared_grant_v1(m,''integracoes_cadastrais'',false) THEN RAISE EXCEPTION ''Consulta técnica não autorizada.'' USING ERRCODE=''42501''; END IF;');
  s:=replace(s,'CASE WHEN admin THEN ''module:Configurações'' ELSE ''module:Financeiro'' END','''module:Configurações''');
  s:=replace(s,'IF NOT admin THEN RAISE EXCEPTION ''Configuração exclusiva do administrador municipal.''','IF NOT admin AND NOT public.municipal_ti_shared_grant_v1(m,''integracoes_cadastrais'',true) THEN RAISE EXCEPTION ''Operação técnica não autorizada.''');
  s:=replace(s,'''can_configure'',admin,','''can_configure'',admin OR public.municipal_ti_shared_grant_v1(m,''integracoes_cadastrais'',true),');
  s:=replace(s,' ELSIF a<>''status'' THEN',' PERFORM public.municipal_ti_log_v1(m,''integracoes_cadastrais'',''fonte_cadastral'',k,jsonb_build_object(''kind'',k,''provider'',provider_name,''transport'',method)); ELSIF a<>''status'' THEN');
  EXECUTE s;
 END IF;
 SELECT pg_get_functiondef('public.municipal_registry_ingest_v43(uuid,text,jsonb)'::regprocedure) INTO s;
 IF position('''integracoes_cadastrais''' in s)=0 THEN
  gate:='IF NOT admin AND NOT coalesce(dep=''IPTU'' AND profile.role IN (''financeiro'',''setor_intersetorial'',''prefeitura_supervisor'',''fiscal''),false) THEN RAISE EXCEPTION ''Acesso restrito ao cadastro imobiliário.'' USING ERRCODE=''42501''; END IF;';
  IF position(gate in s)=0 OR position('IF admin THEN RAISE EXCEPTION ''Importação restrita à unidade IPTU.''' in s)=0 THEN RAISE EXCEPTION 'Ingest contract changed';END IF;
  s:=replace(s,gate,'IF a=''browse'' THEN '||gate||' ELSE IF NOT admin AND NOT public.municipal_ti_shared_grant_v1(m,''integracoes_cadastrais'',true) THEN RAISE EXCEPTION ''Importação exige competência técnica autorizada.'' USING ERRCODE=''42501''; END IF; END IF;');
  s:=replace(s,'CASE WHEN admin THEN ''module:Configurações'' ELSE ''module:Financeiro'' END','CASE WHEN admin OR a<>''browse'' THEN ''module:Configurações'' ELSE ''module:Financeiro'' END');
  s:=replace(s,'IF admin THEN RAISE EXCEPTION ''Importação restrita à unidade IPTU.'' USING ERRCODE=''42501''; END IF;','');
  s:=replace(s,' RETURN jsonb_build_object(''inserted'',added,',' PERFORM public.municipal_ti_log_v1(m,''integracoes_cadastrais'',''importacao_cadastral'',m::text,jsonb_build_object(''source'',source_name,''inserted'',added,''existing'',unchanged,''conflicts'',conflicts)); RETURN jsonb_build_object(''inserted'',added,');
  EXECUTE s;
 END IF;
END $patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
