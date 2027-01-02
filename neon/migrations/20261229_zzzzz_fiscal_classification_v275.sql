-- V275: structured citizen manifestation classifications, preserving original reports.
-- Existing records remain unclassified until a fiscal officer reviews them.
BEGIN;
ALTER TABLE private.citizen_fiscal_cases_v46
 ADD COLUMN IF NOT EXISTS nature_code text CHECK(nature_code IN ('reclamacao','denuncia','vistoria')),
 ADD COLUMN IF NOT EXISTS category_code text CHECK(category_code IN ('ruido','obras','ocupacao','comercio','residuos','esgoto','vegetacao','ar','passeios','terrenos','publicidade','outros')),
 ADD COLUMN IF NOT EXISTS reported_nature_code text CHECK(reported_nature_code IN ('reclamacao','denuncia','vistoria')),
 ADD COLUMN IF NOT EXISTS reported_category_code text CHECK(reported_category_code IN ('ruido','obras','ocupacao','comercio','residuos','esgoto','vegetacao','ar','passeios','terrenos','publicidade','outros')),
 ADD COLUMN IF NOT EXISTS occurrence_period text CHECK(length(occurrence_period)<=200);
CREATE INDEX IF NOT EXISTS citizen_fiscal_category_v275 ON private.citizen_fiscal_cases_v46(municipality_id,unit_id,category_code,updated_at DESC,id);
CREATE TABLE IF NOT EXISTS private.fiscal_classification_audit_v275(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 case_id uuid NOT NULL REFERENCES private.citizen_fiscal_cases_v46(id),department_id uuid NOT NULL REFERENCES public.departments(id),
 actor_id uuid NOT NULL REFERENCES public.profiles(id),previous_nature text,previous_category text,nature_code text NOT NULL,category_code text NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE private.fiscal_classification_audit_v275 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.fiscal_classification_audit_v275 FROM PUBLIC,authenticated;
CREATE INDEX IF NOT EXISTS fiscal_classification_audit_case_v275 ON private.fiscal_classification_audit_v275(municipality_id,case_id,created_at,id);
CREATE OR REPLACE FUNCTION private.fiscal_valid_classification_v275(nature text,category text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $fn$
 SELECT coalesce(nature IN ('reclamacao','denuncia','vistoria') AND category IN ('ruido','obras','ocupacao','comercio','residuos','esgoto','vegetacao','ar','passeios','terrenos','publicidade','outros'),false)
$fn$;
REVOKE ALL ON FUNCTION private.fiscal_valid_classification_v275(text,text) FROM PUBLIC,authenticated;
DO $patch$
DECLARE s text:=pg_get_functiondef('public.citizen_fiscal_channel_v46(uuid,text,jsonb)'::regprocedure); old_text text; new_text text; i int;
 originals text[]:=ARRAY[
 $old$filter_status text;$old$,
 $old$AND (NOT fiscal OR (private.citizen_fiscal_unit_archived_v274$old$,
 $old$c.status,c.created_at,c.updated_at,CASE WHEN fiscal$old$,
 $old$ IF v_request_key IS NULL OR length(subj)$old$,
 $old$IF d.subject<>subj OR d.address<>addr OR d.body<>msg THEN$old$,
 $old$INSERT INTO private.citizen_fiscal_cases_v46(municipality_id,author_id,unit_id,request_key,subject,address,body) VALUES(m,p.id,unit,v_request_key,subj,addr,msg)$old$,
 $old$ IF a='workspace_follow_set' THEN$old$,
 $old$'body',d.body,'unit',u.name,'author_name'$old$,
 $old$'body',d.body,'status',d.status,'created_at'$old$,
 $old$),'events',rows);END IF;$old$
 ];
 replacements text[]:=ARRAY[
 $new$filter_status text; nature text; category text; occurrence text; classification_reason text;$new$,
 $new$AND (coalesce(payload->>'natureFilter','')='' OR c.nature_code=payload->>'natureFilter' OR (payload->>'natureFilter'='sem_classificacao' AND c.nature_code IS NULL)) AND (coalesce(payload->>'categoryFilter','')='' OR c.category_code=payload->>'categoryFilter' OR (payload->>'categoryFilter'='sem_classificacao' AND c.category_code IS NULL)) AND (NOT fiscal OR (private.citizen_fiscal_unit_archived_v274$new$,
 $new$c.status,c.created_at,c.updated_at,c.nature_code,c.category_code,CASE WHEN fiscal$new$,
 $new$ nature:=nullif(btrim(payload->>'natureCode'),'');category:=nullif(btrim(payload->>'categoryCode'),'');occurrence:=nullif(btrim(payload->>'occurrencePeriod'),'');
 -- Older portal tabs may still retry a legacy request with no classification.
 -- The new form always submits both codes; partial/unknown classifications are rejected.
 IF (nature IS NOT NULL OR category IS NOT NULL) AND NOT private.fiscal_valid_classification_v275(nature,category) THEN RAISE EXCEPTION 'Escolha um tipo e um assunto válidos.';END IF;
 IF length(coalesce(occurrence,''))>200 THEN RAISE EXCEPTION 'Informe até 200 caracteres para o período da ocorrência.';END IF;
 IF v_request_key IS NULL OR length(subj)$new$,
 $new$IF d.subject<>subj OR d.address<>addr OR d.body<>msg OR d.reported_nature_code IS DISTINCT FROM nature OR d.reported_category_code IS DISTINCT FROM category OR d.occurrence_period IS DISTINCT FROM occurrence THEN$new$,
 $new$INSERT INTO private.citizen_fiscal_cases_v46(municipality_id,author_id,unit_id,request_key,subject,address,body,nature_code,category_code,reported_nature_code,reported_category_code,occurrence_period) VALUES(m,p.id,unit,v_request_key,subj,addr,msg,nature,category,nature,category,occurrence)$new$,
 $new$ IF a='classification_set' THEN
  IF NOT fiscal OR NOT private.case_workspace_actor_v217(m,p.id,p.department_id,'fiscal') THEN RAISE EXCEPTION 'Classificação restrita à unidade autorizada.' USING ERRCODE='42501';END IF;
  IF d.status='concluida' THEN RAISE EXCEPTION 'Atendimento concluído: classificação encerrada.';END IF;
  nature:=nullif(btrim(payload->>'natureCode'),'');category:=nullif(btrim(payload->>'categoryCode'),'');classification_reason:=btrim(coalesce(payload->>'reason',''));
  IF NOT private.fiscal_valid_classification_v275(nature,category) OR length(classification_reason) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Informe tipo, assunto e justificativa da classificação.';END IF;
  IF d.nature_code IS DISTINCT FROM nature OR d.category_code IS DISTINCT FROM category THEN
   INSERT INTO private.fiscal_classification_audit_v275(municipality_id,case_id,department_id,actor_id,previous_nature,previous_category,nature_code,category_code,reason) VALUES(m,d.id,p.department_id,p.id,d.nature_code,d.category_code,nature,category,classification_reason);
   UPDATE private.citizen_fiscal_cases_v46 SET nature_code=nature,category_code=category,updated_at=clock_timestamp() WHERE id=d.id AND municipality_id=m AND unit_id=p.department_id;
  END IF;
  RETURN jsonb_build_object('ok',true,'nature_code',nature,'category_code',category);
 END IF;
 IF a='workspace_follow_set' THEN$new$,
 $new$'body',d.body,'unit',u.name,'nature_code',d.reported_nature_code,'category_code',d.reported_category_code,'occurrence_period',d.occurrence_period,'author_name'$new$,
 $new$'body',d.body,'nature_code',d.nature_code,'category_code',d.category_code,'reported_nature_code',d.reported_nature_code,'reported_category_code',d.reported_category_code,'occurrence_period',d.occurrence_period,'status',d.status,'created_at'$new$,
 $new$),'events',rows,'classificationHistory',CASE WHEN fiscal THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',v.id,'previous_nature',v.previous_nature,'previous_category',v.previous_category,'nature_code',v.nature_code,'category_code',v.category_code,'reason',v.reason,'actor',coalesce(pp.full_name,'Servidor da unidade'),'created_at',v.created_at) ORDER BY v.created_at,v.id),'[]'::jsonb) FROM private.fiscal_classification_audit_v275 v LEFT JOIN public.profiles pp ON pp.id=v.actor_id AND pp.municipality_id=m WHERE v.municipality_id=m AND v.case_id=d.id AND v.department_id=p.department_id) ELSE '[]'::jsonb END);END IF;$new$
 ];
BEGIN
 IF position('classificationHistory' IN s)>0 THEN RETURN;END IF;
 FOR i IN 1..array_length(originals,1) LOOP
  old_text:=originals[i];new_text:=replacements[i];
  IF (length(s)-length(replace(s,old_text,'')))<>(CASE WHEN i=2 THEN 2 ELSE 1 END)*length(old_text) THEN RAISE EXCEPTION 'Contrato fiscal V275 divergente no ponto %',i;END IF;
  s:=replace(s,old_text,new_text);
 END LOOP;
 EXECUTE s;
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;
