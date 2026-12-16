# SIGAPRO — relatório técnico de liberação V229 (16/12/2026)

**Não é autorização para produção.** Escopo fixo: base V229, commit `7fc61bb8668a5d1456c42358739bcbd3cdd6e310`, PR #199; oficial V133, commit `70ff5952dd43b75617f7ac351c611a640e26d17c`. PRs V230 (#212) e V231 (#214) continuam independentes.

## Saneamento autorizado do Neon e cópias verificadas

Projeto `red-sunset-21120522`, banco correto `sigapro_migration_stage_20260923`.

- Produção inalterada: `production` (`br-summer-surf-b4s88rv5`).
- Homologação inalterada: `qa-dam-original-isolado-20261021` (`br-solitary-sound-b4xlbvs6`).
- **Rehearsal novo:** `sigapro-v229-preprod-rehearsal-20261216` (`br-nameless-breeze-b4efx1cb`), originado da produção; READY, compute `ep-purple-fire-b4bzo809`.
- **Backup novo, intacto:** `sigapro-backup-pre-v229-20261216-fresh` (`br-sparkling-recipe-b4y69og5`), originado da produção, READY, **sem compute**. O plano atual não permite `protected:true`; nunca deletá-lo no saneamento.
- Branches antigos comprovadamente ociosos e removidos com autorização do proprietário: `pre-restore-arturerfarm2-20261009` (archived, sem filhos/compute) e `predeploy-backup-20261009-final` (archived, sem filhos/compute). As cópias V127, V174 e a recuperação específica de Arthur foram preservadas.

## Ensaio de migrações na cópia, sem alterar produção

Das 56 entradas da pasta `neon/migrations` entre V137 e V228, **52 scripts originais completos**, **8/9 instruções do V154** e **um patch adicional de autorização (V229)** foram executados sem falhas na branch isolada. A função antiga `public.municipal_protocol_fee_v141` incluída no V154 foi omitida no ensaio tardio para **não sobrescrever a definição mais recente V216**, já aplicada. O resultado dessa definição coincidiu com QA via MD5. Os scripts bancários V147, V149, V150, V153, V154, seu guard e V155 foram ensaiados sem habilitar provedores reais.

**Atenção à reprodução:** o ensaio foi realizado por lotes e com ordenação parcial distinta da ordem canônica. Para a operação oficial, usar o conjunto sequencial **revisado**, ensaiar a ordem final numa cópia nova ou restaurada do estado de produção, e não executar o V154 sobre a V216 sem o tratamento de versão. Este relatório registra sucesso da *estrutura final ensaiada*, não valida uma receita de deploy ainda não ensaiada ponta a ponta.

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

- **11/11 definições críticas** comparadas por MD5 idênticas entre ensaio e QA: alvarás, assinaturas, REURB, serviços, taxas, consolidação bancária, recebedores e controle de recibos.
- **Dados preexistentes preservados no ensaio:** processos 3/3, guias 6/6, alvarás 0/0, serviços 0/0 e municípios 2/2 em relação à produção, na consulta de verificação. Nenhuma linha fictícia foi transplantada da QA.
- Tabelas com RLS do REURB e do recibo bancário, e ausência de permissões diretas `authenticated`/`anonymous` nas tabelas privadas críticas, verificadas. Tabelas privadas sem RLS permanecem no schema privado com acesso direto negado.
- O ensaio possui **zero conexões ativas de provedores bancários (produção ou teste)** e nenhum comprovante bancário V154. O ensaio não prova conciliação real ou emissão automática de guia.
- Análise ampla de 1.302 rotinas QA vs 1.270 na cópia: **33 rotinas presentes só em QA**, majoritariamente teste/sandbox; uma função antiga só na cópia; **8 definições comuns divergentes**, incluindo permissões legadas de guia original, assinaturas e leitura de legislação; quatro diferenças relevantes foram eliminadas com V178, V228 e a correção seletiva das duas funções de baixa manual de guias. Essas diferenças **ainda exigem revisão de causa e impacto**. Não copiar automaticamente funções de QA.

## Correção de autorização de baixa manual, apenas em ensaio

Havia duas funções antigas de confirmação manual com acesso mais amplo que o da QA e sem todos os bloqueios de guia vinculada ao banco. Foi criado `neon/migrations/20261216_v229_payment_manual_confirmation_guard.sql` (código versionado, com **fingerprints de versão obrigatórios**): mantém a confirmação de guia inicial dentro do Setor de Protocolo e a baixa da outra guia restrita ao Financeiro, além de impedir baixa manual de cobrança vinculada a banco. As definições foram verificadas sem referências `qa_*`.

O patch foi aplicado e **reaplicado com sucesso somente na branch de ensaio**; SHA MD5 das duas funções agora igual à QA. Nenhuma guia, pagamento, processo ou permissão em produção foi modificada. O manifesto candidato inclui o patch por último, não para execução antecipada no banco oficial.

## Pendências estritamente necessárias para publicar

1. Rever as 8 definições legadas ainda divergentes e a integração financeira, com atenção à impossibilidade de conciliação real sem credenciais/instrumento contratado. Nenhuma ativação bancária fictícia.
2. Validar a **ordem reprodutível** de execução das migrações no esquema de produção atual, com rollback planejado; confirmar restauração do backup Neon e dos originais no R2. A cópia de backup criada não substitui **teste de restauração**.
3. Validar somente as jornadas autenticadas críticas que ainda não tenham evidência aprovada para o mesmo SHA: competência Urbanismo/TI/Admin, troca de perfil, assinatura institucional, documentos, protocolo, REURB e emissão.
4. Atender aos 16 controles e evidências privadas em `scripts/qa-commercial-acceptance.mjs --enforce`; não considerar CI/build equivalente a homologação real.
5. Somente depois fazer migração oficial coordenada com deploy Vercel de produção, healthcheck, verificação de domínio e estratégia de retorno.

**Proibido até aceite:** publicar V229 no domínio oficial, aplicar DDL em produção, copiar registros QA para produção, habilitar cobranças reais sem acordo bancário e inventar prova de restauração/assinatura.
