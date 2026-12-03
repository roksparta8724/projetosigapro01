-- Group authorized pieces before pagination; independent personal view receipts.
BEGIN;
CREATE TABLE IF NOT EXISTS private.municipal_communication_views_v51(municipality_id uuid NOT NULL REFERENCES public.municipalities(id),profile_id uuid NOT NULL REFERENCES public.profiles(id),document_id uuid NOT NULL REFERENCES public.municipal_ti_documents(id) ON DELETE CASCADE,viewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(municipality_id,profile_id,document_id));

ALTER TABLE private.municipal_communication_views_v51 ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.municipal_communication_views_v51 FROM PUBLIC,authenticated;

DO $v51$
DECLARE source text; old_tail text:=$old$), page AS (SELECT * FROM filtered ORDER BY created_at DESC,id LIMIT 30 OFFSET off)
 SELECT (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]') FROM page q),(SELECT count(*) FROM filtered) INTO rows,total_rows;$old$;
new_tail text:=$new$), families AS (
 SELECT expediente_number,expediente_year,max(created_at) AS activity_at,count(*) AS piece_count,
 count(*) FILTER(WHERE status<>'draft' AND author_id<>p.id AND NOT EXISTS(SELECT 1 FROM private.municipal_communication_views_v51 v WHERE v.municipality_id=m AND v.profile_id=p.id AND v.document_id=filtered.id)) AS unread_count
 FROM filtered GROUP BY expediente_number,expediente_year
 ), page AS (SELECT * FROM families ORDER BY activity_at DESC,expediente_year DESC,expediente_number DESC LIMIT 30 OFFSET off),
 grouped AS (
 SELECT (SELECT to_jsonb(f) FROM filtered f WHERE f.expediente_number=g.expediente_number AND f.expediente_year=g.expediente_year ORDER BY f.expediente_sequence DESC,f.created_at DESC,f.id LIMIT 1)
 ||jsonb_build_object('expedient_piece_count',g.piece_count,'expedient_unread_count',g.unread_count,'expedient_activity_at',g.activity_at,'expedient_pieces',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.expediente_sequence,s.id),'[]') FROM (SELECT * FROM filtered f WHERE f.expediente_number=g.expediente_number AND f.expediente_year=g.expediente_year ORDER BY f.expediente_sequence DESC,f.id LIMIT 100) s)) AS item,g.activity_at,g.expediente_year,g.expediente_number FROM page g
 )
 SELECT (SELECT coalesce(jsonb_agg(item ORDER BY activity_at DESC,expediente_year DESC,expediente_number DESC),'[]') FROM grouped),(SELECT count(*) FROM families) INTO rows,total_rows;$new$;
BEGIN
 SELECT pg_get_functiondef('public.municipal_ti_workspace_v1(uuid,text,jsonb)'::regprocedure) INTO source;
 IF position('expedient_piece_count' in source)=0 THEN
 IF position(old_tail in source)=0 THEN RAISE EXCEPTION 'Contrato da caixa de comunicações divergente';END IF;
 source:=replace(source,old_tail,new_tail);
 END IF;
 IF position('IF a=''doc_mark_viewed'' THEN' in source)=0 THEN
 IF position('IF a=''doc_detail'' THEN' in source)=0 THEN RAISE EXCEPTION 'Contrato de detalhe divergente';END IF;
 source:=replace(source,'IF a=''doc_detail'' THEN', 'IF a=''doc_mark_viewed'' THEN
 IF d.status=''draft'' THEN RETURN jsonb_build_object(''ok'',true);END IF;
 INSERT INTO private.municipal_communication_views_v51(municipality_id,profile_id,document_id) VALUES(m,p.id,d.id) ON CONFLICT(municipality_id,profile_id,document_id) DO UPDATE SET viewed_at=clock_timestamp();
 RETURN jsonb_build_object(''ok'',true);
 END IF;
 IF a=''doc_detail'' THEN');
 source:=replace(source,'''doc_detail'',''doc_forward'',''doc_forward_batch''','''doc_detail'',''doc_mark_viewed'',''doc_forward'',''doc_forward_batch''');
 END IF;
 EXECUTE source;
END $v51$;
COMMIT;
