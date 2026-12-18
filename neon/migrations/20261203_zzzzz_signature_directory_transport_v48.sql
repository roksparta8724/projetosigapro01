-- Use the established municipal RPC endpoint; no new HTTP schema-cache dependency.
DO $v48$
DECLARE source text; anchor text:='IF a=''recipients'' THEN';
BEGIN
 SELECT pg_get_functiondef('public.municipal_ti_workspace_v1(uuid,text,jsonb)'::regprocedure) INTO source;
 IF position('municipal_signer_directory_v47(m,' in source)>0 THEN RETURN; END IF;
 IF (length(source)-length(replace(source,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'V48: unexpected recipients contract'; END IF;
 source:=replace(source,anchor,anchor||E'\n IF payload->>''directory''=''signature'' THEN RETURN public.municipal_signer_directory_v47(m,payload->>''search'',off); END IF;');
 EXECUTE source;
END $v48$;
