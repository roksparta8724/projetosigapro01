CREATE OR REPLACE FUNCTION public.verify_municipal_license_v99(code uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
SET timezone TO 'UTC'
AS $function$
 SELECT coalesce((SELECT jsonb_build_object('found',true,'status',CASE WHEN r.lifecycle_v99='revoked' THEN 'revoked' WHEN r.lifecycle_v99='suspended' THEN 'suspended' WHEN NOT seal.confirmed OR r.lifecycle_v99 IS DISTINCT FROM 'active' THEN 'unconfirmed' WHEN r.valid_until<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'expired' ELSE 'valid' END,'protocol',r.protocol_number,'kind',c.title,'municipality',(SELECT z.name FROM public.municipalities z WHERE z.id=r.municipality_id),'validUntil',r.valid_until,'issuedAt',r.issued_at,'documentHash',CASE WHEN seal.confirmed THEN f.sha256 END,'publicationConfirmed',seal.confirmed) FROM public.municipal_license_requests_v97 r JOIN public.municipal_license_catalog_v97 c ON c.id=r.kind JOIN public.municipal_license_pdfs_v97 f ON f.request_id=r.id AND f.municipality_id=r.municipality_id AND f.document_kind='licenca_assinada'
 CROSS JOIN LATERAL (SELECT r.publication_v100->'snapshot' AS snap) s
 CROSS JOIN LATERAL (SELECT coalesce(r.publication_v100->>'sha256'=encode(sha256(convert_to((r.publication_v100->'snapshot')::text,'UTF8')),'hex') AND r.publication_v100#>>'{snapshot,documentHash}'=f.sha256
   AND f.sha256 ~ '^[0-9a-f]{64}$'
   AND s.snap->>'attachmentId'=f.id::text AND s.snap->>'requestId'=r.id::text
   AND s.snap->>'municipalityId'=r.municipality_id::text
   AND s.snap->>'protocol'=r.protocol_number AND s.snap->>'verification'=r.verification_v99::text
   AND s.snap->>'authorityId'=r.issued_by::text
   AND s.snap->>'validUntil'=r.valid_until::text
   AND s.snap->>'issuedAt'=(to_jsonb(r.issued_at)#>>'{}'),false) AS confirmed) seal
 WHERE r.verification_v99=code AND r.status='emitido' LIMIT 1),jsonb_build_object('found',false));
$function$;
