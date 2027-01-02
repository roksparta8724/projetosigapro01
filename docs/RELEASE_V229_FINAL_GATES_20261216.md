# SIGAPRO — relatório técnico de liberação V229 (16/12/2026)

**Não é autorização para produção.** Escopo fixo: base V229, commit `7fc61bb8668a5d1456c42358739bcbd3cdd6e310`, PR #199; oficial V133, commit `70ff5952dd43b75617f7ac351c611a640e26d17c`. PRs V230 (#212) e V231 (#214) continuam independentes.

## Saneamento autorizado do Neon e cópias verificadas

Projeto `red-sunset-21120522`, banco correto `sigapro_migration_stage_20260923`.

- Produção inalterada: `production` (`br-summer-surf-b4s88rv5`).
- Homologação inalterada: `qa-dam-original-isolado-20261021` (`br-solitary-sound-b4xlbvs6`).
- **Rehearsal novo:** `sigapro-v229-preprod-rehearsal-20261216` (`br-nameless-breeze-b4efx1cb`), originado da produção; READY, compute `ep-purple-fire-b4bzo809`.
- **Backup novo, intacto:** `sigapro-backup-pre-v229-20261216-fresh` (`br-sparkling-recipe-b4y69og5`), originado da produção, READY, **sem compute**. O plano atual não permite `protected:true`; nunca deletá-lo no saneamento.
- Branches antigas comprovadamente ociosas e removidas com autorização do proprietário: `pre-restore-arturerfarm2-20261009`, `predeploy-backup-20261009-final` e `sigapro-backup-pre-release-20261104` (arquivadas, sem filhos ou compute). As cópias V127, V174 e a recuperação específica de Arthur foram preservadas.
- **Restauração de teste do backup fresco:** `sigapro-v229-recovery-canonical-qa-20261216` (`br-weathered-king-b42d6yot`), filha do backup `br-sparkling-recipe-b4y69og5`, READY. Foi criada sem substituir nem modificar a origem ou a produção.

## Ensaios de migração e recuperação — sem alterar produção

**Primeiro ensaio:** realizado em cópia direta da produção, com 52 migrações completas, V154 com 8/9 instruções (a antiga redefinição V141 omitida por ter sido aplicado V216 antes) e patch de autorização. Serviu para identificar e proteger as dependências.

**Ensaio definitivo reproduzível:** foi criada uma segunda cópia **a partir do backup fresco**, antes de qualquer migração. Ela apresentou os mesmos totais da produção: **3 processos, 6 guias, 2 municípios e 0 alvarás**. Na cópia restaurada foram executados os **54 arquivos do manifesto abaixo, na ordem definida e com todas as instruções de V154, sem nenhuma falha**. A V216 foi executada depois da V154, como previsto, e o patch de autorização V229 ficou por último. Os scripts de QA e sandbox explicitamente excluídos não foram executados.

As instruções foram agrupadas em transações atômicas de lotes sequenciais. O resultado final reproduziu os objetos e as **16 definições críticas** da homologação por hash MD5. O resultado estrutural foi **29/29 + 14/14**. Não houve cópia de linhas fictícias, pagamento real ou mudança no ambiente oficial.

Esse ensaio demonstra recuperação de **dados estruturados do Neon via branch de backup** e aplicação sequencial do manifesto no clone. Não comprova sozinho recuperação de objetos Cloudflare R2, autenticação, funcionamento do navegador, webhook real nem plano completo de rollback operacional.

### Manifesto candidato, em ordem de dependências e versões (NÃO executável automaticamente)

```text
neon/migrations/20261208_municipal_license_workspace_v137.sql
neon/migrations/20261208_zz_municipal_predial_finance_v140.sql
neon/migrations/20261208_zzz_unified_protocol_fee_v141.sql
neon/migrations/20261208_zzzz_prod_receipt_reconciliation_v147.sql
neon/migrations/20261208_zzzzz_protocol_fee_proof_once_v149.sql
neon/migrations/20261208_zzzzzz_protocol_fee_notifications_v150.sql
neon/migrations/20261208_zzzzzzzz_protocol_fee_routing_v153.sql
neon/migrations/20261208_zzzzzzzzz_protocol_fee_bank_settlement_v154.sql
neon/migrations/20261208_zzzzzzzzzz_protocol_fee_bank_receipt_guard_v154.sql
neon/migrations/20261208_zzzzzzzzzzz_protocol_fee_staff_assignments_v155.sql
neon/migrations/20261208_zzzzzzzzzzzz_reurb_workspace_v157.sql
neon/migrations/20261209_reurb_document_limit_v157.sql
neon/migrations/20261209_zz_municipal_product_scope_v158.sql
neon/migrations/20261209_zzz_institutional_unit_scope_v160.sql
neon/migrations/20261209_zzzz_documental_addon_v161.sql
neon/migrations/20261209_zzzzz_case_manifestation_v163.sql
neon/migrations/20261209_zzzzzz_issuance_dependency_v164.sql
neon/migrations/20261209_zzzzzzz_verified_document_review_v170.sql
neon/migrations/20261209_zzzzzzz_commercial_copy_refresh_v171.sql
neon/migrations/20261209_zzzzzzzz_historical_plan_guard_v172.sql
neon/migrations/20261209_zzzzzzzzz_citizen_fiscal_scope_v173.sql
neon/migrations/20261209_zzzzzzzzzz_fiscal_readiness_v174.sql
neon/migrations/20261210_finance_policy_readiness_v175.sql
neon/migrations/20261210_protocol_draft_read_v176.sql
neon/migrations/20261211_payment_resolver_test_status_v178.sql
neon/migrations/20261211_zz_urbanism_license_authority_v182.sql
neon/migrations/20261211_zzz_predial_certificate_v184.sql
neon/migrations/20261211_zzzz_bank_instrument_integrity_v185.sql
neon/migrations/20261214_zz_department_leadership_v191.sql
neon/migrations/20261214_zzz_registry_department_links_v192.sql
neon/migrations/20261214_zzzz_leadership_adjunct_v193.sql
neon/migrations/20261214_zzzzz_organogram_live_labels_v194.sql
neon/migrations/20261214_zzzzzz_leadership_self_read_v198.sql
neon/migrations/20261214_zzzzzzz_leadership_operational_v200.sql
neon/migrations/20261214_zzzzzzzz_leadership_context_exact_v202.sql
neon/migrations/20261214_zzzzzzzzz_mixed_management_v203.sql
neon/migrations/20261214_zzzzzzzzzz_leadership_single_authorization_v205.sql
neon/migrations/20261214_zzzzzzzzzzz_license_institutional_succession_v209.sql
neon/migrations/20261214_zzzzzzzzzzzz_license_succession_queue_v210.sql
neon/migrations/20261214_zzzzzzzzzzzzz_license_ti_succession_v211.sql
neon/migrations/20261214_zzzzzzzzzzzzzz_license_administrative_origin_v212.sql
neon/migrations/20261214_zzzzzzzzzzzzzzz_license_unit_confirmation_v213.sql
neon/migrations/20261214_zzzzzzzzzzzzzzzz_license_unit_context_v214.sql
neon/migrations/20261214_zzzzzzzzzzzzzzzzz_municipal_fee_treatment_v216.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzz_license_direct_signature_v217.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzzz_case_unit_workspace_v217.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzzzz_license_queue_finance_v219.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzzzzz_predial_counter_review_v220.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzzzzzz_unified_signatures_v221.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzzzzzzz_reurb_handover_v224.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzzzzzzzz_housing_status_v225.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzzzzzzzzz_crf_copy_v226.sql
neon/migrations/20261216_verify_license_publication_v228.sql
neon/migrations/20261216_v229_payment_manual_confirmation_guard.sql
```

### Excluídos da proposta de produção

```text
neon/migrations/20261208_zzzzzzz_protocol_fee_sandbox_v152.sql
neon/migrations/20261210_qa_boleto_webhook_settlement_v177.sql
neon/migrations/20261215_zzzzzzzzzzzzzzzzzzzzzzzzzz_qa_pending_settlement_v227.sql
```

V152 é um ledger explicitamente sandbox; V177/V227 são scripts de QA. **V178** foi incluída após confirmar que preserva o resolvedor e adiciona o status do teste do provedor; **V228** foi incluída após confirmar que atualiza a verificação pública assinada do alvará, não sendo apenas SELECT. As duas foram aplicadas no ensaio e suas definições MD5 coincidem com QA. Não copiar dados de QA.

## Evidências objetivas

| Controle | QA | Cópia de ensaio | Produção atual |
| --- | ---: | ---: | ---: |
| Preflight existente `municipal-release-schema-preflight.sql` | 29/29 | 29/29 | 29/29 |
| Preflight novo `release-v229-new-modules-preflight.sql` | 14/14 | 14/14 | 0/14 |

- **16/16 definições críticas** comparadas por MD5 idênticas entre a cópia restaurada em ordem canônica e QA: alvarás, assinaturas, REURB, serviços, taxas, consolidação bancária, recebedores, validação pública e autorização de baixa manual.
- **Dados preexistentes preservados no ensaio:** processos 3/3, guias 6/6, alvarás 0/0, serviços 0/0 e municípios 2/2 em relação à produção, na consulta de verificação. Nenhuma linha fictícia foi transplantada da QA.
- Tabelas com RLS do REURB e do recibo bancário, e ausência de permissões diretas `authenticated`/`anonymous` nas tabelas privadas críticas, verificadas. Tabelas privadas sem RLS permanecem no schema privado com acesso direto negado.
- O ensaio possui **zero conexões ativas de provedores bancários (produção ou teste)** e nenhum comprovante bancário V154. O ensaio não prova conciliação real ou emissão automática de guia.
- Análise ampla de 1.302 rotinas QA vs 1.270 na cópia: **33 rotinas presentes só em QA**, majoritariamente teste/sandbox; uma função antiga só na cópia; **8 definições comuns divergentes**, incluindo permissões legadas de guia original, assinaturas e leitura de legislação; quatro diferenças relevantes foram eliminadas com V178, V228 e a correção seletiva das duas funções de baixa manual de guias. Essas oito diferenças foram **revisadas e classificadas**; ver seção abaixo. Não copiar automaticamente funções de QA.


## Revisão das oito divergências legadas — decisão de menor risco

1. `assert_dam_document_archiver_v2`: QA admite bypass auxiliar `qa_pending_dam_municipal_staff_access_v1`; cópia oficial exige permissão real de processo. **Manter variante oficial**.
2. `get_payment_guide_original_v1`: mesmo bypass explícito somente de QA. **Manter variante oficial**.
3. `get_signature_context_v1`: QA permite perfis administrativos extras assinar; cópia oficial não permite administradores sem competência. **Manter variante oficial**.
4. `snapshot_payment_guide_collection_v1`: cópia oficial rejeita parâmetros bancários predefinidos pelo solicitante se não existir configuração ativa; QA é menos restritiva. **Manter variante oficial**.
5. `freeze_payment_guide_document_v1`: regex PIX com comparação de maiúsculas/minúsculas distinta. A variante oficial é mais estrita; **não ampliar aceitação sem evidência de PIX legítimo rejeitado**.
6. `list_visible_dispatch_authors_v1`: mesma filtragem de identidade e autorização, diferença textual/aliases. **Sem alteração necessária**.
7. `list_visible_process_event_authors_v1`: mesma composição de eventos, autorização e filtro, diferença de redação SQL. **Sem alteração necessária**.
8. `register_urban_legislation_document_v1`: diferença apenas na frase da mensagem de erro, não na condição de acesso. **Sem alteração necessária**.

**Resultado:** nenhuma das oito exige copiar código da QA para produção; não são oito defeitos pendentes. Para segurança máxima, preservar o comportamento restritivo da produção e validar as jornadas reais na versão candidata.

## Correção de autorização de baixa manual, apenas em ensaio

Havia duas funções antigas de confirmação manual com acesso mais amplo que o da QA e sem todos os bloqueios de guia vinculada ao banco. Foi criado `neon/migrations/20261216_v229_payment_manual_confirmation_guard.sql` (código versionado, com **fingerprints de versão obrigatórios**): mantém a confirmação de guia inicial dentro do Setor de Protocolo e a baixa da outra guia restrita ao Financeiro, além de impedir baixa manual de cobrança vinculada a banco. As definições foram verificadas sem referências `qa_*`.

O patch foi aplicado e **reaplicado com sucesso somente na branch de ensaio**; SHA MD5 das duas funções agora igual à QA. Nenhuma guia, pagamento, processo ou permissão em produção foi modificada. O manifesto candidato inclui o patch por último, não para execução antecipada no banco oficial.

## Pendências estritamente necessárias para publicar

1. **Aceite financeiro e documental real:** verificar banco/guia/webhook, PDFs originais, assinaturas, R2 e recuperação dos arquivos. Não ativar conexão bancária fictícia: o clone possui **zero conexões live**.
2. **Jornadas autenticadas ainda sem evidência por SHA:** competência Urbanismo/TI/Admin, login, troca de perfil, assinatura institucional, documentos, protocolo e REURB. Reutilizar as aprovações anteriores que sejam válidas.
3. **Controle institucional:** preencher evidências privadas dos 16 itens de `scripts/qa-commercial-acceptance.mjs --enforce`, com aprovação do responsável habilitado; CI/build não substitui este aceite.
4. **Publicação coordenada somente após aceite:** confirmar backup/R2/rollback completos, aplicar no Neon PROD o manifesto **na ordem ensaiada**, fazer build Vercel com variáveis de produção, conferir domínio, permissões e saúde; reverter se qualquer gate falhar.

**Proibido até aceite:** publicar V229 no domínio oficial, aplicar DDL em produção, copiar registros QA para produção, habilitar cobranças reais sem acordo bancário e inventar prova de restauração/assinatura.
