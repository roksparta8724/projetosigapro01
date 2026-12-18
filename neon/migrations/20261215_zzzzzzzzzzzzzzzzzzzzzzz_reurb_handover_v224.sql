DO $patch$
DECLARE f text:=pg_get_functiondef('public.municipal_reurb_v157(uuid,text,jsonb)'::regprocedure); src text;
BEGIN
 IF position('reassign_authority' in f)>0 THEN RETURN; END IF;
 src:=$old$ SELECT * INTO pol FROM public.municipal_reurb_policy_v157 WHERE municipality_id=m;$old$;
 IF length(f)-length(replace(f,src,''))<>length(src) THEN RAISE EXCEPTION 'V224 anchor 0';END IF;
 f:=replace(f,src,$new$ IF a IN ('reassign_authority','classify','approve','reject','issue_crf','register','authorize_upload') THEN
  SELECT * INTO pol FROM public.municipal_reurb_policy_v157 WHERE municipality_id=m FOR SHARE;
 ELSE
  SELECT * INTO pol FROM public.municipal_reurb_policy_v157 WHERE municipality_id=m;
 END IF;$new$);
 src:=$old$ is_author:=c.author_id=p.id;is_authority:=$old$;
 IF length(f)-length(replace(f,src,''))<>length(src) THEN RAISE EXCEPTION 'V224 anchor 1';END IF;
 f:=replace(f,src,$new$ IF a='reassign_authority' THEN
   note:=btrim(coalesce(payload->>'note',''));
   IF mode IS DISTINCT FROM 'admin' OR c.phase NOT IN ('processamento','projeto','saneamento','decisao','aprovado')
     OR c.authority_id IS NULL OR pol.authority_id IS NULL OR c.authority_id=pol.authority_id
     OR pol.authority_id=c.author_id OR c.author_id=p.id
     OR payload->>'previousId' IS DISTINCT FROM c.authority_id::text
     OR payload->>'nextId' IS DISTINCT FROM pol.authority_id::text
     OR payload->>'phase' IS DISTINCT FROM c.phase OR length(note) NOT BETWEEN 5 AND 1000
     OR EXISTS(SELECT 1 FROM private.reurb_crf_signature_v221 WHERE case_id=c.id AND municipality_id=m)
   THEN RAISE EXCEPTION 'Confira a etapa, a designação e o motivo da substituição.' USING ERRCODE='42501'; END IF;
   PERFORM 1 FROM public.profiles q JOIN public.departments d ON d.id=q.department_id AND d.municipality_id=m
      WHERE q.id=pol.authority_id AND q.municipality_id=m AND q.role='prefeitura_supervisor'
      AND q.account_status='active' AND q.deleted_at IS NULL AND d.is_active AND upper(d.code)='HAB' FOR SHARE OF q,d;
   IF NOT FOUND THEN RAISE EXCEPTION 'Autoridade de Habitação indisponível.' USING ERRCODE='42501'; END IF;
   UPDATE public.municipal_reurb_cases_v157 SET authority_id=pol.authority_id,updated_at=clock_timestamp()
      WHERE id=c.id AND municipality_id=m;
   INSERT INTO public.municipal_reurb_events_v157(case_id,municipality_id,actor_id,actor_name,action,detail)
    VALUES(c.id,m,p.id,p.full_name,a,format('Substituição de autoridade de Habitação de %s para %s na etapa %s. %s',
    c.authority_id,pol.authority_id,c.phase,note));
   RETURN jsonb_build_object('ok',true);
 END IF;
 is_author:=c.author_id=p.id;is_authority:=NOT is_author AND $new$);
 src:=$old$'crfReceipt',CASE$old$;
 IF length(f)-length(replace(f,src,''))<>length(src) THEN RAISE EXCEPTION 'V224 anchor 2';END IF;
 f:=replace(f,src,$new$'handover',CASE WHEN mode='admin' AND NOT is_author AND c.authority_id IS NOT NULL AND c.authority_id<>pol.authority_id
     AND c.phase IN ('processamento','projeto','saneamento','decisao','aprovado') AND c.author_id<>pol.authority_id
     AND NOT EXISTS(SELECT 1 FROM private.reurb_crf_signature_v221 WHERE case_id=c.id AND municipality_id=m)
     THEN (SELECT jsonb_build_object('previousId',c.authority_id,'nextId',q.id,'name',q.full_name)
      FROM public.profiles q JOIN public.departments d ON d.id=q.department_id AND d.municipality_id=m
      WHERE q.id=pol.authority_id AND q.municipality_id=m AND q.role='prefeitura_supervisor'
      AND q.account_status='active' AND q.deleted_at IS NULL AND d.is_active AND upper(d.code)='HAB') END,
    'crfReceipt',CASE$new$);
 EXECUTE f;
END $patch$;