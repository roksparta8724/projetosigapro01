# SIGAPRO — liberação controlada V229 (16/12/2026)

Este registro é um **diagnóstico de bloqueios**, não uma autorização de produção.
Escopo congelado: nenhuma mudança estética, nenhum dado de homologação em produção
e nenhum pagamento de teste no ambiente oficial.

## Origem e destino confirmados

- Produção Vercel: `sigapromunicipal.com.br`, `main`, V133, SHA `70ff5952dd43b75617f7ac351c611a640e26d17c`; último deploy de produção confirmado READY.
- Candidato da homologação: V229, SHA `7fc61bb8668a5d1456c42358739bcbd3cdd6e310`, PR #199 em rascunho.
- Projeto Neon: `red-sunset-21120522`; banco **`sigapro_migration_stage_20260923`**, não `neondb`.
- Branch Neon PROD: `br-summer-surf-b4s88rv5`; QA: `br-solitary-sound-b4xlbvs6`. Não trocar endpoints.
- PRs V230 (Excel, #212) e V231 (listas, #214) são mudanças independentes; não incluí-las silenciosamente na V229.

## Evidências read-only verificadas em 16/12

| Verificação | QA | Produção |
| --- | ---: | ---: |
| Preflight legado `docs/municipal-release-schema-preflight.sql` | 29/29 | 29/29 |
| Preflight V229 `docs/release-v229-new-modules-preflight.sql` | 14/14 | 0/14 |
| Tabelas/views listadas em todos os schemas não sistêmicos | 273 | 231 |
| Rotinas públicas (funções + procedures) | 1199 | 1147 |
| Rotinas privadas (funções + procedures) | 103 | 51 |

Diferenças: **42 objetos de tabela/view exclusivos de QA** e **1 objeto de
backup interno exclusivo da produção**. Isso NÃO significa executar 42
`CREATE TABLE`: as migrações possuem dependências, alterações de funções,
políticas, triggers e ajustes de autorização. Nem todas as diferenças devem ser
replicadas: existem objetos explícitos de QA e dados fictícios.

O acesso inicial à QA via SQL teve falha de autenticação no endpoint implícito;
o diagnóstico **read-only** funcionou com o compute específico da QA,
`ep-misty-breeze-b4ri8ig0`. Não houve rotação de chaves nem alteração da QA.

## Bloqueio de ensaio

A tentativa de criar **uma cópia nova da produção**, denominada
`sigapro-v229-preprod-rehearsal-20261216`, foi recusada pelo Neon
com **HTTP 422: branches limit exceeded**. A cópia NÃO foi criada.
Não apagar, restaurar por cima, reaproveitar nem modificar backups/branches
históricas para liberar espaço sem decisão expressa do proprietário.
Não ensaiar DDL ou migrações na produção.

## Sequência estritamente necessária para liberar

1. Disponibilizar **uma branch nova e isolada criada a partir da produção atual**
   mediante ampliação temporária de limite ou escolha expressa de branch
   descartável que possa ser removida. Preservar todos os backups ainda necessários.
2. Criar backup fresco da produção, com verificação de recuperação, inclusive
   arquivos originais em R2; registrar identificadores sem expor segredos.
3. Examinar e aplicar na **cópia isolada**, em ordem de dependências e transações
   revisadas, SOMENTE migrações aprovadas para produção. Não executar cegamente
   a pasta inteira; revisar especialmente mudanças de taxas institucionais V216,
   assinaturas V217/V221, REURB V157/V224/V226 e rotinas financeiras.
4. Executar ambos os preflights no banco de ensaio. Corrigir somente erros
   reproduzidos; preservar histórico, índices, vínculos e dados originais. Validar
   competências de Urbanismo e vedar emissão automática por TI/Admin.
5. Confirmar ensaio autenticado com a mesma versão e perfis críticos, assinatura
   e documento original com SHA; obter as evidências privadas dos 16 controles
   em `scripts/qa-commercial-acceptance.mjs --enforce`.
6. Só então programar a migração oficial revisada, conferir permissões e guias
   reais com operadores autorizados, publicar **build de produção** e testar os
   fluxos críticos. Manter backup e rollback coordenado de app + banco.

**Bloqueios atuais:** branch de ensaio indisponível; migrações da V229 não
ensaiadas em cópia da produção atual; aceite privado e visual autenticado
incompletos. **Nenhum deploy ou migração oficial autorizado por este documento.**
