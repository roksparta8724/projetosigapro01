-- V267: read-only map display. The reference PDF is not used for intersections.
-- Never expose parcel geometry, address, ownership, or non-verified maps.
BEGIN;
CREATE OR REPLACE FUNCTION public.urban_territorial_view_v267(_municipality_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $fn$
DECLARE context jsonb; m public.urban_zoning_map_versions_v1%rowtype;
 data jsonb; feature_count bigint; points bigint;
 as_of date:=(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date;
 result jsonb;
BEGIN
 context:=public.urban_viability_v266(_municipality_id,NULL,NULL);
 IF context->>'status' IS DISTINCT FROM 'readiness' THEN RETURN jsonb_build_object('status','access_denied'); END IF;
 result:=jsonb_build_object('municipalityId',_municipality_id,'asOf',as_of,'purpose','visualization_only');
 IF NOT coalesce((context->>'mapReady')::boolean,false) THEN
  RETURN result||jsonb_build_object('status','awaiting_verified_map');
 END IF;
 SELECT * INTO m FROM public.urban_zoning_map_versions_v1 v
 WHERE v.municipality_id=_municipality_id AND v.status='verified' AND v.effective_from<=as_of
  AND (v.effective_until IS NULL OR v.effective_until>=as_of);
 IF NOT FOUND THEN RETURN result||jsonb_build_object('status','awaiting_verified_map'); END IF;
 result:=result||jsonb_build_object('version',m.version_label,'legalReference',m.legal_reference,'sourceSha256',m.official_source_sha256);
 SELECT count(*),coalesce(sum(ST_NPoints(z.footprint)),0) INTO feature_count,points
 FROM public.urban_zoning_zone_geometries_v1 z WHERE z.municipality_id=_municipality_id AND z.map_id=m.id;
 IF feature_count=0 THEN RETURN result||jsonb_build_object('status','awaiting_verified_map'); END IF;
 IF feature_count>3000 OR points>1000000 THEN RETURN result||jsonb_build_object('status','layer_too_complex'); END IF;
 -- The simplification is for visualization only, never the V266 decision path.
 SELECT jsonb_agg(jsonb_build_object('zoneCode',z.zone_code,
  'geometry',ST_AsGeoJSON(ST_SimplifyPreserveTopology(z.footprint,0.000015),7)::jsonb) ORDER BY z.zone_code,z.id)
 INTO data FROM public.urban_zoning_zone_geometries_v1 z WHERE z.municipality_id=_municipality_id AND z.map_id=m.id;
 IF data IS NULL OR octet_length(data::text)>2000000 THEN
  RETURN result||jsonb_build_object('status','layer_too_complex');
 END IF;
 RETURN result||jsonb_build_object('status','verified_map_available','features',data,'featureCount',feature_count);
END $fn$;
REVOKE ALL ON FUNCTION public.urban_territorial_view_v267(uuid) FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION public.urban_territorial_view_v267(uuid) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
