-- V251: recover the registered holder and correspondence data before issuing a
-- boleto. Never infer the owner's address from the construction site or another CPF.
ALTER TABLE public.process_party_private_data ADD COLUMN IF NOT EXISTS billing_contact jsonb;

CREATE OR REPLACE FUNCTION public.get_payment_guide_payer_v251(_municipality_id uuid, _guide_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off'
AS $payer$
DECLARE
 g public.payment_guides%rowtype;
 p public.processes%rowtype;
 party public.process_parties%rowtype;
 private_data public.process_party_private_data%rowtype;
 owner_profile public.profiles%rowtype;
 doc text; holder text; contact jsonb; draft jsonb; saved jsonb; matches integer;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code;
 PERFORM public.assert_dam_writer_v1(g);
 IF g.paid IS DISTINCT FROM false OR lower(coalesce(g.status,'')) NOT IN ('pendente','pending','aguardando_pagamento')
    OR g.bank_reference IS NOT NULL OR g.bank_payment_id IS NOT NULL OR g.original_pdf_key IS NOT NULL OR g.document_snapshot IS NOT NULL
 THEN RAISE EXCEPTION 'Esta guia já possui uma situação bancária ou documental registrada; consulte a guia existente'; END IF;
 SELECT * INTO STRICT p FROM public.processes WHERE id=g.process_id AND tenant_id=_municipality_id AND municipality_id=_municipality_id AND archived_at IS NULL;
 IF (SELECT count(*) FROM public.process_parties pp WHERE pp.process_id=p.id AND pp.tenant_id=_municipality_id AND pp.party_type='proprietario')<>1
 THEN RAISE EXCEPTION 'Confira o titular do processo antes da emissão bancária'; END IF;
 SELECT * INTO STRICT party FROM public.process_parties WHERE process_id=p.id AND tenant_id=_municipality_id AND party_type='proprietario';
 SELECT * INTO STRICT private_data FROM public.process_party_private_data WHERE party_id=party.id AND process_id=p.id AND tenant_id=_municipality_id;
 doc:=regexp_replace(coalesce(private_data.document_number,''),'[^0-9]','','g');
 IF length(doc) NOT IN (11,14) OR (nullif(btrim(g.owner_document_snapshot),'') IS NOT NULL AND regexp_replace(g.owner_document_snapshot,'[^0-9]','','g')<>doc)
 OR (nullif(btrim(g.contribuinte_cpf),'') IS NOT NULL AND regexp_replace(g.contribuinte_cpf,'[^0-9]','','g')<>doc)
 THEN RAISE EXCEPTION 'CPF/CNPJ do titular ausente ou divergente. Confira o cadastro do proprietário no processo'; END IF;
 holder:=coalesce(nullif(btrim(g.owner_name_snapshot),''),nullif(btrim(g.contribuinte_nome),''),nullif(btrim(party.display_name),''));
 IF holder IS NULL THEN RAISE EXCEPTION 'Nome do titular não cadastrado no processo'; END IF;
 -- An explicit linked owner profile wins; otherwise only an unambiguous
 -- active municipal profile with the exact same fiscal identity is reusable.
 SELECT * INTO owner_profile FROM public.profiles pr WHERE pr.id=party.profile_id AND pr.municipality_id=_municipality_id
   AND pr.account_status='active' AND pr.deleted_at IS NULL AND regexp_replace(coalesce(pr.cpf_cnpj,''),'[^0-9]','','g')=doc;
 IF owner_profile.id IS NULL THEN
   SELECT count(*) INTO matches FROM public.profiles pr WHERE pr.municipality_id=_municipality_id AND pr.account_status='active' AND pr.deleted_at IS NULL AND regexp_replace(coalesce(pr.cpf_cnpj,''),'[^0-9]','','g')=doc;
   IF matches=1 THEN SELECT * INTO owner_profile FROM public.profiles pr WHERE pr.municipality_id=_municipality_id AND pr.account_status='active' AND pr.deleted_at IS NULL AND regexp_replace(coalesce(pr.cpf_cnpj,''),'[^0-9]','','g')=doc; END IF;
 END IF;
 draft:=coalesce(p.preprotocol_payload->'draftForm','{}'::jsonb);
 IF regexp_replace(coalesce(draft->>'documento',''),'[^0-9]','','g')<>doc THEN draft:='{}'::jsonb; END IF;
 saved:=coalesce(private_data.billing_contact,'{}'::jsonb);
 IF saved->>'ownerDocument' IS DISTINCT FROM doc THEN saved:='{}'::jsonb; END IF;
 -- Keep each address as a unit; never mix street/number from two sources.
 IF nullif(btrim(saved->>'street_name'),'') IS NOT NULL THEN
   contact:=saved-'ownerDocument';
 ELSIF nullif(btrim(draft->>'proprietarioEnderecoCobranca'),'') IS NOT NULL THEN
   contact:=jsonb_build_object('street_name',draft->>'proprietarioEnderecoCobranca','street_number',draft->>'proprietarioNumeroCobranca','zip_code',draft->>'proprietarioCepCobranca','neighborhood',draft->>'proprietarioBairroCobranca','city',draft->>'proprietarioCidadeCobranca','state',draft->>'proprietarioUfCobranca');
 ELSE
   contact:=jsonb_build_object('street_name',owner_profile.address_line,'street_number',owner_profile.address_number,'zip_code',owner_profile.zip_code,'neighborhood',owner_profile.neighborhood,'city',owner_profile.city,'state',owner_profile.state);
 END IF;
 contact:=contact||jsonb_build_object('email',coalesce(nullif(btrim(saved->>'email'),''),nullif(btrim(private_data.email),''),nullif(btrim(draft->>'proprietarioEmail'),''),nullif(btrim(owner_profile.email),''),''));
 RETURN jsonb_build_object('payerName',holder,'payerDocument',doc,'contact',jsonb_strip_nulls(contact),
   'bankReady',EXISTS(SELECT 1 FROM public.municipal_payment_provider_connections c WHERE c.municipality_id=_municipality_id
     AND c.provider='mercado_pago' AND c.environment='production' AND c.status='active'
     AND c.credentials_ciphertext IS NOT NULL AND c.webhook_secret_ciphertext IS NOT NULL AND c.last_test_status='ok'));
END $payer$;
REVOKE ALL ON FUNCTION public.get_payment_guide_payer_v251(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_payment_guide_payer_v251(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.bind_payment_guide_payer_v251(_municipality_id uuid, _guide_code text, _contact jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off'
AS $bind$
DECLARE g public.payment_guides%rowtype; ctx jsonb; contact jsonb; k text; v text; target_party_id uuid;
BEGIN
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
NOTIFY pgrst,'reload schema';
