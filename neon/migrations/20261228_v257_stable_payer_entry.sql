-- V257: reuse the existing HTTP RPC for both instruments. No guide issuance or data backfill.
BEGIN;
CREATE OR REPLACE FUNCTION public.bind_payment_guide_payer_v251(_municipality_id uuid, _guide_code text, _contact jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off'
AS $bind$
DECLARE g public.payment_guides%rowtype; ctx jsonb; contact jsonb; k text; v text; target_party_id uuid;
BEGIN
 -- Keep the existing Data API RPC signature stable. The Pix helper is
 -- called within PostgreSQL, so recent functions cannot be hidden by
 -- an out-of-date HTTP schema cache.
 IF _contact->>'paymentMethod'='pix' THEN
   RETURN public.bind_payment_guide_pix_payer_v256(_municipality_id,_guide_code,_contact->>'email');
 END IF;
 IF _contact ? 'paymentMethod' AND _contact->>'paymentMethod' IS DISTINCT FROM 'boleto' THEN
   RAISE EXCEPTION 'Modalidade bancária inválida';
 END IF;
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code FOR UPDATE;
 -- This validates the exact tenant/process, permissions, status and owner;
 -- the browser can never supply or replace the taxpayer's name or document.
 ctx:=public.get_payment_guide_payer_v251(_municipality_id,_guide_code);
 IF jsonb_typeof(_contact) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Dados de correspondência do titular ausentes'; END IF;
 contact:='{}'::jsonb;
 FOREACH k IN ARRAY ARRAY['email','street_name','street_number','zip_code','neighborhood','city','state'] LOOP
   v:=btrim(coalesce(_contact->>k,''));
   IF v='' OR length(v)>150 OR v ~ '[<>[:cntrl:]]' THEN RAISE EXCEPTION 'Dados de correspondência do titular incompletos'; END IF;
   contact:=contact||jsonb_build_object(k,v);
 END LOOP;
 IF contact->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 OR regexp_replace(contact->>'zip_code','[^0-9]','','g') !~ '^[0-9]{8}$'
 OR upper(contact->>'state') !~ '^[A-Z]{2}$'
 THEN RAISE EXCEPTION 'Confira e-mail, CEP e UF do titular'; END IF;
 SELECT pp.id INTO STRICT target_party_id FROM public.process_parties pp WHERE pp.process_id=g.process_id AND pp.tenant_id=_municipality_id AND pp.party_type='proprietario';
 -- Persist only the missing trusted identity and the explicitly confirmed
 -- correspondence data. This is not a bank request, settlement or new guide.
 UPDATE public.payment_guides SET owner_name_snapshot=coalesce(nullif(btrim(owner_name_snapshot),''),ctx->>'payerName'),
   owner_document_snapshot=coalesce(nullif(btrim(owner_document_snapshot),''),ctx->>'payerDocument')
 WHERE id=g.id RETURNING * INTO g;
 UPDATE public.process_party_private_data SET billing_contact=contact||jsonb_build_object('ownerDocument',ctx->>'payerDocument'),updated_at=now()
 WHERE process_party_private_data.party_id=target_party_id AND process_id=g.process_id AND tenant_id=_municipality_id;
 RETURN to_jsonb(g);
END $bind$;
REVOKE ALL ON FUNCTION public.bind_payment_guide_payer_v251(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bind_payment_guide_payer_v251(uuid,text,jsonb) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
