DO $projection$
DECLARE source text;
BEGIN
 SELECT pg_get_functiondef('public.municipal_ti_workspace_v1(uuid,text,jsonb)'::regprocedure) INTO source;
 IF position('t.signature_requested_at,t.parent_id,t.expediente_number' in source)=0 THEN
 IF position('t.signature_requested_at,t.parent_id,' in source)=0 OR position('e.subject,e.number::text,e.author_name' in source)=0 THEN RAISE EXCEPTION 'Contrato de listagem divergente';END IF;
 source:=replace(source,'t.signature_requested_at,t.parent_id,','t.signature_requested_at,t.parent_id,t.expediente_number,t.expediente_year,t.expediente_sequence,');
 source:=replace(source,'e.subject,e.number::text,e.author_name','e.subject,e.number::text,e.expediente_number::text,lpad(e.expediente_number::text,greatest(6,length(e.expediente_number::text)),''0'')||''/''||e.expediente_year::text,e.author_name');
 EXECUTE source;
 END IF;
 SELECT pg_get_functiondef('public.municipal_communication_thread_v1(uuid,text,jsonb)'::regprocedure) INTO source;
 IF position('t.kind,t.author_context,t.expediente_number' in source)=0 THEN
 IF position('t.kind,t.author_context FROM public.municipal_ti_documents' in source)=0 THEN RAISE EXCEPTION 'Contrato de lista externa divergente';END IF;
 source:=replace(source,'t.kind,t.author_context FROM public.municipal_ti_documents','t.kind,t.author_context,t.expediente_number,t.expediente_year,t.expediente_sequence FROM public.municipal_ti_documents');
 EXECUTE source;END IF;
END $projection$;