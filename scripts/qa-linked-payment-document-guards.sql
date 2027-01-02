-- QA only: execute against isolated database in a transaction; all test writes rolled back.
DO $qa$ DECLARE pid uuid; gid uuid; m uuid; tid uuid; pending_id uuid; j jsonb; rejected boolean; n int:=0; BEGIN
 SELECT g.id,g.process_id INTO gid,pending_id FROM public.payment_guides g WHERE g.process_id IS NOT NULL AND g.status='pendente' AND g.paid IS NOT TRUE AND g.payment_provider IS NULL LIMIT 1;
 SELECT p.id,p.municipality_id,p.tenant_id INTO pid,m,tid FROM public.processes p WHERE p.status='pendencia_documental' AND p.officialized_at IS NOT NULL AND p.process_type ILIKE '%comercial%' AND NOT EXISTS(SELECT 1 FROM public.process_documents d WHERE d.process_id=p.id) LIMIT 1;
 IF gid IS NULL OR pid IS NULL THEN RAISE EXCEPTION 'Fixture QA ausente'; END IF;
 BEGIN
 rejected:=false;BEGIN UPDATE public.payment_guides SET status='confirmed' WHERE id=gid;EXCEPTION WHEN check_violation THEN IF SQLERRM LIKE '%payment_guides_linked_settlement_consistent_v1%' THEN rejected:=true;ELSE RAISE;END IF;END;IF NOT rejected THEN RAISE EXCEPTION 'Status sem baixa aceito';END IF;n:=n+1;
 rejected:=false;BEGIN UPDATE public.payment_guides SET paid=true WHERE id=gid;EXCEPTION WHEN check_violation THEN IF SQLERRM LIKE '%payment_guides_linked_settlement_consistent_v1%' THEN rejected:=true;ELSE RAISE;END IF;END;IF NOT rejected THEN RAISE EXCEPTION 'Baixa sem status aceito';END IF;n:=n+1;
 INSERT INTO public.process_documents(tenant_id,municipality_id,process_id,title,file_path,file_hash,source,is_required,is_valid,invalidated_at,file_size_bytes) VALUES(tid,m,pid,'Projeto Arquitetônico','qa-synthetic-only/not-an-actual-upload.pdf',repeat('a',64),'profissional',true,true,clock_timestamp(),100);
 j:=public.evaluate_automatic_protocol_triage_v1(pid);IF j->>'status' IS DISTINCT FROM 'waiting_correction' OR NOT (j->'missing' @> '["Anexe o Projeto Arquitetônico."]'::jsonb) THEN RAISE EXCEPTION 'Documento invalidado foi aceito';END IF;n:=n+1;
 IF EXISTS(SELECT 1 FROM public.interdepartmental_dispatches WHERE process_id=pid AND public.operational_area_from_label(to_department)='analise') THEN RAISE EXCEPTION 'Encaminhamento indevido';END IF;n:=n+1;
 RAISE EXCEPTION USING ERRCODE='PZZ01',MESSAGE='rollback QA';
 EXCEPTION WHEN SQLSTATE 'PZZ01' THEN PERFORM set_config('sigapro.qa_consolidated_guard_checks',n::text,true);END;
 END $qa$;
SELECT current_setting('sigapro.qa_consolidated_guard_checks',true) AS checks;
