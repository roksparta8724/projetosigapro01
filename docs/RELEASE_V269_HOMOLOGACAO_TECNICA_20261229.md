# V269 — Homologação técnica e comprovações financeiras (29/12/2026)

## Escopo e método

- Base de código: V268, validação de formulário sob demanda.
- Banco de homologação isolado do oficial. O roteiro existente `scripts/qa-48-departments-isolation.sql` foi executado em uma única transação; os dados sintéticos e as identidades foram revertidos antes da saída.
- Teste de regras de banco com contexto JWT simulado; não é um teste de login real, de interface em navegador, de assinatura pessoal nem dos bytes de documentos externos.

**48/48 unidades, 742 verificações aprovadas, nenhuma falha.**

| Unidade | Verificações | Resultado |
|---|---:|---|
| ADM | 17 | Aprovado |
| ANU | 15 | Aprovado |
| ARQ | 15 | Aprovado |
| COM | 15 | Aprovado |
| COMP | 15 | Aprovado |
| CONT | 15 | Aprovado |
| CONV | 15 | Aprovado |
| CULT | 15 | Aprovado |
| CULT-EVT | 15 | Aprovado |
| DCIV | 15 | Aprovado |
| DECO | 15 | Aprovado |
| DREN | 15 | Aprovado |
| EDU | 15 | Aprovado |
| ESP | 15 | Aprovado |
| FIN | 17 | Aprovado |
| FISC | 17 | Aprovado |
| FROT | 15 | Aprovado |
| GAB | 15 | Aprovado |
| GOV | 15 | Aprovado |
| HAB | 15 | Aprovado |
| ILUM | 15 | Aprovado |
| IPTU | 20 | Aprovado |
| JUS | 15 | Aprovado |
| LIC | 15 | Aprovado |
| MAMB | 15 | Aprovado |
| MOB | 15 | Aprovado |
| OBR | 15 | Aprovado |
| OUV | 15 | Aprovado |
| PAT | 15 | Aprovado |
| PCD | 15 | Aprovado |
| PGM | 15 | Aprovado |
| PLAN | 15 | Aprovado |
| PROT | 28 | Aprovado |
| RH | 15 | Aprovado |
| SADS | 15 | Aprovado |
| SAU | 15 | Aprovado |
| SEG | 15 | Aprovado |
| SERV | 15 | Aprovado |
| TI | 14 | Aprovado |
| TI-ACE | 14 | Aprovado |
| TI-INF | 14 | Aprovado |
| TI-SIS | 14 | Aprovado |
| TRIB | 17 | Aprovado |
| TUR | 15 | Aprovado |
| URB | 15 | Aprovado |
| VIGEPI | 15 | Aprovado |
| VISA | 15 | Aprovado |
| ZOON | 15 | Aprovado |

Cobertura: identidade e lotação, estrutura organizacional, isolamento de município, escopo de unidade, delegações de TI, comunicação e permissões; fluxos específicos de protocolo, fiscal e cadastro, incluindo metadados de numeração predial. 

Antes e depois da execução: homologação com 2 municípios, 13 perfis, 8 processos, 11 guias, 50 departamentos (48 unidades ativas da prefeitura de referência) e 5 imóveis; zero municípios e identidades temporários remanescentes. Produção: 2 municípios, 5 processos, 8 guias e 5 imóveis; nenhuma alteração de dados operacionais.

## Situação financeira observada (somente leitura)

| Indicador | Homologação | Produção |
|---|---:|---:|
| Conexão Mercado Pago ativa com último teste OK | 1 (teste) | 1 (produção) |
| Eventos de recebimento com assinatura e consulta ao provedor | 3 (teste) | 0 comprovados em produção |
| Liquidações do Mercado Pago com evidência de produção | 0 | 0 |
| Liquidações de sandbox com evidência | 1 | Não aplicável |
| Recebimentos Pix por API registrados | 0 | 0 |
| Recebimentos bancários de taxas específicas registrados | 0 | 0 |
| Guias Pix Caixa por chave pendentes com metadados do original | 0 | 1 |
| Duplicidades de guia inicial aberta (protocol/protocolo) | 0 | 0 |

Uma guia emitida ou status histórico não comprova compensação bancária; conexão ativa não comprova conta de titularidade municipal. A consulta não emitiu, pagou, cancelou, confirmou ou alterou guias. Nenhum dado pessoal ou credencial está neste relatório. A homologação possui prova de sandbox; ela não é aceitação financeira de produção.

## Melhoria V269

A função de prontidão continua somente leitura, com autorização por município, sem retorno de segredo ou autorização de liquidação. Agora exige vínculo exato entre guia, comprovante de crédito, evento assinado e reconsultado e metadados do original; separa Pix Caixa emitido, confirmado manualmente e liquidado por API. O painel não certifica automaticamente a venda ou arrecadação municipal. A ausência dos novos detalhes (versão antiga da API) não gera sinal verde para pagamentos.

Validação: 11 testes do painel aprovados, TypeScript aprovado; SQL aplicado em homologação, consulta com contexto sintético autorizado sem incorporar dados de sandbox ao indicador de produção, identidade não vinculada bloqueada, permissão de execução anônima negada. 

## Gates que permanecem

- Teste bancário real com conta arrecadadora autorizada pelo município, incluindo o crédito, o documento original, a baixa única e o encaminhamento automático do expediente. Mercado Pago e cada banco/API devem ser homologados conforme o contrato de integração. Pix por chave não fornece baixa automática sozinho.
- Jornada nova com sessões reais autorizadas, assinatura por seus titulares e emissão final; não equivale ao roteiro SQL de 48 unidades.
- Recuperação independente dos bytes dos originais no R2, verificação do SHA-256 e exercício de restauração completo; metadados não equivalem a recuperar o arquivo. As cópias Neon existentes ficam preservadas.
- Verificação oficial da legislação, mapas, valores, titularidade de conta, competência e aceite institucional na implantação da Prefeitura.

O manifesto comercial existente permanece com o estado oficial de cada gate, sem aprovação fictícia nem alteração de credenciais. Nenhum pagamento real se faz necessário nesta etapa.
