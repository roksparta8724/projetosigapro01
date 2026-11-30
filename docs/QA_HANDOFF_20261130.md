# SIGAPRO — continuidade de homologação

Branch: `fix/homologacao-geral-sei-dashboard-bank-20261113`. Produção preservada em `7d1f861`.

## Evidência consolidada
- TI: delegações, permissões, memorandos, provisionamento de identidade sintética real e limpeza de teste verificados no banco.
- Reabertura de documentos, conciliação sandbox, conclusão Habite-se, proteção de alvará, revisão e ativação urbanística: ensaios transacionais revertidos.
- Novo controle: status/flag de pagamento vinculados coerentes e documentos invalidados excluídos da triagem automática e despacho. Quatro verificações diretas aprovadas nesta migração.
- R2: investigação por SHA dos bytes, distinção de falha de acesso; nenhum arquivo histórico substituído.
- Não promover produção automaticamente. As migrações desta branch ainda não estão na produção.

## Aceite restante — não equivale a testes simulados
| Dependência | Evidência exigida |
|---|---|
| Banco | PIX disponível, boleto liquidado e webhook autenticado; sem cobrança real sem autorização |
| PDF histórico | SHA-256 dos bytes originais, não regenerar |
| Backup R2/Neon | Bucket dedicado, credenciais limitadas, restauração isolada |
| Gov.br / ICP-Brasil | PDF certificado e validado com integração autorizada |
| IA externa | Autorização explícita, provedor e projeto sintético representativo |
| Legislação | Fonte oficial revisada e ativada pelo município |
| Navegador | Sessões autenticadas e percurso completo em perfis distintos, desktop/mobile |

Não há aprovação comercial integral. A próxima auditoria deve verificar o HEAD e o deployment READY correspondente, os logs do gate e as evidências acima, sem repetir ensaios já aprovados ou fabricar aceite.
