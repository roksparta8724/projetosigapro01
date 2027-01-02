-- V266: read-only preliminary urban consultation, no protocol, tax, permit or
-- automatic declaration of legal conformity. A real verified parcel and map
-- and active evidence-backed regulations are required. No owner/address data.
BEGIN;
CREATE INDEX IF NOT EXISTS properties_viability_iptu_v266 ON public.properties(
 municipality_id, upper(regexp_replace(coalesce(iptu_code,''),'[^A-Za-z0-9]','','g'))
) WHERE municipality_id=tenant_id AND iptu_code IS NOT NULL;

-- Only normalized, fully supported versions for the exact municipality, zone
-- and use. Evidence must cover both the version's start and the current date.
CREATE OR REPLACE FUNCTION sigapro_private.urban_viability_rules_v266(
 _municipality_id uuid,_zone text,_as_of date,_use text DEFAULT NULL
) RETURNS TABLE(use_code text,version_number integer,effective_from date,parameters jsonb)
 LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $fn$
DECLARE v public.urban_regulation_versions%rowtype; rule jsonb; source record; valid boolean; items jsonb; n numeric;
BEGIN
 FOR v IN
  SELECT r.* FROM public.urban_regulation_versions r
  WHERE r.municipality_id=_municipality_id AND upper(btrim(r.zone_code))=upper(btrim(_zone))
   AND r.status='active' AND r.effective_from<=_as_of AND r.activated_by_profile_id IS NOT NULL AND r.activated_at IS NOT NULL
   AND r.zone_code !~* '^QA[-_ ]' AND r.use_code !~* '^QA[-_ ]'
   AND (_use IS NULL OR upper(btrim(r.use_code))=upper(btrim(_use)))
   AND NOT EXISTS (SELECT 1 FROM public.urban_regulation_versions other
    WHERE other.id<>r.id AND other.municipality_id=r.municipality_id AND other.status='active'
     AND upper(btrim(other.zone_code))=upper(btrim(r.zone_code)) AND upper(btrim(other.use_code))=upper(btrim(r.use_code))
     AND other.effective_from<=_as_of)
  ORDER BY r.use_code,r.version DESC LIMIT 200
 LOOP
   IF jsonb_typeof(v.rules) IS DISTINCT FROM 'array' THEN CONTINUE; END IF;
   IF jsonb_array_length(v.rules) NOT BETWEEN 1 AND 11 OR
      (SELECT count(DISTINCT x->>'metric') FROM jsonb_array_elements(v.rules) x)<>jsonb_array_length(v.rules) THEN CONTINUE; END IF;
   valid:=true; items:='[]'::jsonb;
   FOR rule IN SELECT value FROM jsonb_array_elements(v.rules) LOOP
    IF (rule->>'metric') IS NULL OR rule->>'metric' NOT IN ('front_setback_m','side_setback_m','rear_setback_m','permeability_percent','occupancy_percent','floor_area_ratio','floor_area_ratio_min','lot_area_m2','lot_frontage_m','height_m','floor_count')
     OR jsonb_typeof(rule->'limit') IS DISTINCT FROM 'number' OR length(btrim(coalesce(rule->>'reference',''))) NOT BETWEEN 6 AND 500
     OR rule->>'reference' ~* 'lei[[:space:]]+fict[ií]cia|simula[cç][aã]o|^QA[-_ ]' THEN valid:=false; EXIT; END IF;
    n:=(rule->>'limit')::numeric;
    IF n<0 OR n>100000 OR (rule->>'metric' IN ('permeability_percent','occupancy_percent') AND n>100)
      OR (rule->>'metric'='floor_count' AND n<>trunc(n)) THEN valid:=false; EXIT; END IF;
    SELECT e.document_title,e.document_sha256,e.page_number
     INTO source
     FROM public.urban_legal_evidence_scopes s
     JOIN public.urban_legal_evidence_catalog e ON e.id=s.evidence_id AND e.municipality_id=s.municipality_id
     WHERE s.municipality_id=_municipality_id AND upper(btrim(s.zone_code))=upper(btrim(v.zone_code))
      AND upper(btrim(s.use_code))=upper(btrim(v.use_code)) AND e.metric=rule->>'metric'
      AND s.effective_from<=v.effective_from AND (s.effective_until IS NULL OR s.effective_until>=_as_of)
      AND s.confirmed_by_profile_id IS NOT NULL AND e.confirmed_by_profile_id IS NOT NULL
      AND s.verification_method IN ('text_layer_verified','visual_double_transcription')
      AND e.document_sha256 ~ '^[a-f0-9]{64}$' AND e.page_number>0 AND length(btrim(e.excerpt))>=15
      AND e.document_title !~* 'lei[[:space:]]+fict[ií]cia|^QA[-_ ]'
     ORDER BY s.effective_from DESC,s.created_at DESC,e.id LIMIT 1;
    IF NOT FOUND THEN valid:=false; EXIT; END IF;
    items:=items||jsonb_build_array(jsonb_build_object('metric',rule->>'metric','limit',n,'reference',rule->>'reference',
      'documentTitle',source.document_title,'page',source.page_number,'documentSha256',source.document_sha256));
   END LOOP;
   IF valid THEN
    use_code:=v.use_code;version_number:=v.version;effective_from:=v.effective_from;parameters:=items; RETURN NEXT;
   END IF;
 END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION sigapro_private.urban_viability_rules_v266(uuid,text,date,text) FROM PUBLIC,anonymous,authenticated;

CREATE OR REPLACE FUNCTION public.urban_viability_v266(_municipality_id uuid,_iptu text DEFAULT NULL,_use text DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog','public','sigapro_private' SET row_security TO 'off' AS $fn$
DECLARE actor uuid:=public.current_profile_id(); role_code text:=public.current_role_code();
 as_of date:=(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date;
 map_row public.urban_zoning_map_versions_v1%rowtype; parcel_row public.urban_zoning_parcel_geometries_v1%rowtype;
 map_count integer; parcel_count integer; normalized text; zone text; covered boolean; zone_count integer;
 base jsonb; uses jsonb; chosen record; ready_parcels boolean; ready_rules boolean;
BEGIN
 -- Exact tenant and active membership; even platform master cannot consult another municipal scope here.
 IF actor IS NULL OR _municipality_id IS NULL OR coalesce(role_code,'') NOT IN ('profissional_externo','professional_external','professional','profissional','prefeitura_admin','admin_prefeitura','admin_municipality','prefeitura_supervisor','analista','analyst')
  OR NOT coalesce(public.has_tenant_access(_municipality_id),false)
  OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=actor AND p.municipality_id=_municipality_id AND p.account_status='active' AND p.deleted_at IS NULL)
 THEN RETURN jsonb_build_object('status','access_denied'); END IF;

 SELECT count(*) INTO map_count FROM public.urban_zoning_map_versions_v1 m
 WHERE m.municipality_id=_municipality_id AND m.status='verified' AND m.effective_from<=as_of
   AND (m.effective_until IS NULL OR m.effective_until>=as_of);
 SELECT EXISTS(SELECT 1 FROM public.urban_zoning_parcel_geometries_v1 p WHERE p.municipality_id=_municipality_id AND p.status='verified') INTO ready_parcels;
 SELECT EXISTS(SELECT 1 FROM public.urban_regulation_versions r WHERE r.municipality_id=_municipality_id AND r.status='active'
  AND r.effective_from<=as_of AND r.activated_at IS NOT NULL AND r.zone_code !~* '^QA[-_ ]'
  AND r.activated_by_profile_id IS NOT NULL) INTO ready_rules;
 base:=jsonb_build_object('municipalityId',_municipality_id,'asOf',as_of,'mapReady',map_count=1,
  'parcelsReady',ready_parcels,'rulesRegistered',ready_rules,'legalConformity','not_evaluated');
 IF _iptu IS NULL THEN RETURN base||jsonb_build_object('status','readiness'); END IF;

 IF length(btrim(_iptu)) NOT BETWEEN 4 AND 64 OR _iptu !~ '^[A-Za-z0-9. /-]+$'
   OR (_use IS NOT NULL AND length(btrim(_use)) NOT BETWEEN 1 AND 100) THEN
  RETURN base||jsonb_build_object('status','invalid_input');
 END IF;
 normalized:=upper(regexp_replace(btrim(_iptu),'[^A-Za-z0-9]','','g'));
 IF length(normalized) NOT BETWEEN 4 AND 40 THEN RETURN base||jsonb_build_object('status','invalid_input'); END IF;
 IF map_count<>1 OR NOT ready_parcels THEN RETURN base||jsonb_build_object('status','base_pending'); END IF;

 SELECT * INTO map_row FROM public.urban_zoning_map_versions_v1 m
 WHERE m.municipality_id=_municipality_id AND m.status='verified' AND m.effective_from<=as_of
   AND (m.effective_until IS NULL OR m.effective_until>=as_of);
 -- No partial search, no addresses, names, owner IDs, cadastral values,
 -- geometry or cadastral existence leak from unverified properties.
 SELECT count(*) INTO parcel_count
 FROM public.properties p JOIN public.urban_zoning_parcel_geometries_v1 g ON g.property_id=p.id AND g.municipality_id=p.municipality_id AND g.status='verified'
 WHERE p.municipality_id=_municipality_id AND p.tenant_id=_municipality_id AND p.iptu_code IS NOT NULL
   AND upper(regexp_replace(coalesce(p.iptu_code,''),'[^A-Za-z0-9]','','g'))=normalized;
 IF parcel_count<>1 THEN RETURN base||jsonb_build_object('status','parcel_unverified_or_ambiguous'); END IF;
 SELECT g.* INTO parcel_row
 FROM public.properties p JOIN public.urban_zoning_parcel_geometries_v1 g ON g.property_id=p.id AND g.municipality_id=p.municipality_id AND g.status='verified'
 WHERE p.municipality_id=_municipality_id AND p.tenant_id=_municipality_id AND p.iptu_code IS NOT NULL
  AND upper(regexp_replace(coalesce(p.iptu_code,''),'[^A-Za-z0-9]','','g'))=normalized;

 SELECT count(DISTINCT z.zone_code) INTO zone_count FROM public.urban_zoning_zone_geometries_v1 z
 WHERE z.map_id=map_row.id AND z.municipality_id=_municipality_id AND ST_Intersects(z.footprint,parcel_row.footprint);
 IF zone_count<>1 THEN RETURN base||jsonb_build_object('status','zone_unverified_or_boundary'); END IF;
 SELECT z.zone_code,ST_CoveredBy(parcel_row.footprint,ST_UnaryUnion(ST_Collect(z.footprint))) INTO zone,covered
 FROM public.urban_zoning_zone_geometries_v1 z WHERE z.map_id=map_row.id AND z.municipality_id=_municipality_id
 AND ST_Intersects(z.footprint,parcel_row.footprint) GROUP BY z.zone_code;
 IF NOT coalesce(covered,false) THEN RETURN base||jsonb_build_object('status','zone_unverified_or_boundary'); END IF;

 base:=base||jsonb_build_object('zoneCode',zone,'mapVersion',map_row.version_label,'mapLegalReference',map_row.legal_reference,
  'mapSha256',map_row.official_source_sha256,'parcelSha256',parcel_row.source_sha256);
 SELECT coalesce(jsonb_agg(r.use_code ORDER BY r.use_code),'[]'::jsonb) INTO uses
 FROM sigapro_private.urban_viability_rules_v266(_municipality_id,zone,as_of,NULL) r;
 IF uses='[]'::jsonb THEN RETURN base||jsonb_build_object('status','zone_only','uses',uses); END IF;
 IF _use IS NULL THEN RETURN base||jsonb_build_object('status','uses_available','uses',uses); END IF;
 SELECT * INTO chosen FROM sigapro_private.urban_viability_rules_v266(_municipality_id,zone,as_of,_use);
 IF NOT FOUND THEN RETURN base||jsonb_build_object('status','use_unavailable','uses',uses); END IF;
 RETURN base||jsonb_build_object('status','parameters_available','uses',uses,'selectedUse',chosen.use_code,
  'version',chosen.version_number,'effectiveFrom',chosen.effective_from,'parameters',chosen.parameters);
END $fn$;
REVOKE ALL ON FUNCTION public.urban_viability_v266(uuid,text,text) FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION public.urban_viability_v266(uuid,text,text) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
