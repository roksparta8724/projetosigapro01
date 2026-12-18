-- Only expose the fee requirement already visible in detail. Keep permissions,
-- decision status, ledger, pagination and unit filters unchanged.
DO $patch$
DECLARE
  fn regprocedure := 'public.municipal_license_v97(uuid,text,jsonb)'::regprocedure;
  src text := pg_get_functiondef(fn);
  anchor text := $a$r.lifecycle_v99,r.fee_review_v100->>'status' AS fee_review_status,private.case_workspace_meta_v217$a$;
  projected text := $a$r.lifecycle_v99,r.tax_required,r.fee_review_v100->>'status' AS fee_review_status,private.case_workspace_meta_v217$a$;
BEGIN
  IF position(projected IN src)>0 THEN RETURN; END IF;
  IF length(src)-length(replace(src,anchor,''))<>length(anchor) THEN
    RAISE EXCEPTION 'V219: unexpected municipal license list projection';
  END IF;
  EXECUTE replace(src,anchor,projected);
END $patch$;
NOTIFY pgrst,'reload schema';
