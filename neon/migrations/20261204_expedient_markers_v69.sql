BEGIN;
CREATE TABLE IF NOT EXISTS private.municipal_expedient_markers_v69(municipality_id uuid NOT NULL REFERENCES public.municipalities(id),expedient_number bigint NOT NULL,expedient_year integer NOT NULL,owner_id uuid NOT NULL,slot integer NOT NULL,label text NOT NULL CHECK(length(label) BETWEEN 1 AND 50),color text NOT NULL CHECK(color IN ('blue','emerald','violet','orange','red','green','cyan','indigo','magenta','gold','graphite','royal')),icon text NOT NULL CHECK(icon IN ('tag','flag','clock','alert','check')),changed_by uuid NOT NULL REFERENCES public.profiles(id),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(municipality_id,expedient_year,expedient_number,owner_id,slot),CHECK((slot=0 AND owner_id='00000000-0000-0000-0000-000000000000') OR (slot BETWEEN 1 AND 3 AND owner_id<>'00000000-0000-0000-0000-000000000000')));
ALTER TABLE private.municipal_expedient_markers_v69 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.municipal_expedient_markers_v69 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.expedient_markers_v69(m uuid,n bigint,y integer,actor uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public,private AS $fn$ SELECT coalesce(jsonb_agg(jsonb_build_object('slot',v.slot,'label',v.label,'color',v.color,'icon',v.icon) ORDER BY v.slot),'[]'::jsonb) FROM private.municipal_expedient_markers_v69 v WHERE v.municipality_id=m AND v.expedient_number=n AND v.expedient_year=y AND v.owner_id IN (actor,'00000000-0000-0000-0000-000000000000'::uuid) $fn$;
REVOKE ALL ON FUNCTION private.expedient_markers_v69(uuid,bigint,integer,uuid) FROM PUBLIC,authenticated;
DO $patch$
DECLARE s text;BEGIN SELECT pg_get_functiondef('public.municipal_ti_workspace_v1(uuid,text,jsonb)'::regprocedure) INTO s;IF position('doc_marker_set' in s)>0 THEN RETURN; END IF;
IF position('''expedient_piece_count'',g.piece_count' in s)=0 OR position('IF a IN (''doc_archive'',''doc_unarchive'') THEN' in s)=0 OR position('''doc_detail'',''doc_mark_viewed'',''doc_forward''' in s)=0 OR position('''doc_list'',''doc_detail'',''recipients''' in s)=0 THEN RAISE EXCEPTION 'Contrato de expediente incompatível'; END IF;
s:=replace(s,'''expedient_piece_count'',g.piece_count','''expedient_markers'',private.expedient_markers_v69(m,g.expediente_number,g.expediente_year,p.id),''expedient_piece_count'',g.piece_count');
s:=replace(s,'''doc_list'',''doc_detail'',''recipients''','''doc_list'',''doc_detail'',''doc_marker_set'',''recipients''');
s:=replace(s,'''doc_detail'',''doc_mark_viewed'',''doc_forward''','''doc_detail'',''doc_marker_set'',''doc_mark_viewed'',''doc_forward''');
s:=replace(s,'IF a IN (''doc_archive'',''doc_unarchive'') THEN',$action$IF a='doc_marker_set' THEN
 DECLARE marker_slot integer:= (payload->>'slot')::int; marker_owner uuid; marker_label text:=btrim(coalesce(payload->>'label','')); marker_color text:=payload->>'color'; marker_icon text:=payload->>'icon'; BEGIN
 IF f<>'comunicacoes' OR marker_slot IS NULL OR marker_slot NOT BETWEEN 0 AND 3 THEN RAISE EXCEPTION 'Marcador inválido.' USING ERRCODE='42501'; END IF;
 IF marker_slot=0 AND (d.status='draft' OR (ti_member AND NOT admin AND NOT can_write) OR NOT (d.author_id=p.id OR coalesce(d.recipient_id=p.id,false) OR private.communication_forward_operational_v39(m,d.id,p.id))) THEN RAISE EXCEPTION 'Marcador oficial não autorizado.' USING ERRCODE='42501';END IF;
 marker_owner:=CASE WHEN marker_slot=0 THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE p.id END;
 IF coalesce((payload->>'remove')::boolean,false) THEN DELETE FROM private.municipal_expedient_markers_v69 WHERE municipality_id=m AND expedient_number=d.expediente_number AND expedient_year=d.expediente_year AND owner_id=marker_owner AND slot=marker_slot;
 ELSE INSERT INTO private.municipal_expedient_markers_v69(municipality_id,expedient_number,expedient_year,owner_id,slot,label,color,icon,changed_by) VALUES(m,d.expediente_number,d.expediente_year,marker_owner,marker_slot,marker_label,marker_color,marker_icon,p.id) ON CONFLICT(municipality_id,expedient_year,expedient_number,owner_id,slot) DO UPDATE SET label=excluded.label,color=excluded.color,icon=excluded.icon,changed_by=p.id,updated_at=now(); END IF;
 IF marker_slot=0 THEN PERFORM public.municipal_ti_log_v1(m,'comunicacoes','doc_marker_set',d.id::text,jsonb_build_object('slot',marker_slot,'label',marker_label,'remove',coalesce((payload->>'remove')::boolean,false))); END IF;
 RETURN jsonb_build_object('ok',true,'markers',private.expedient_markers_v69(m,d.expediente_number,d.expediente_year,p.id));END;
 END IF;
 IF a IN ('doc_archive','doc_unarchive') THEN$action$);
EXECUTE s;END $patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
