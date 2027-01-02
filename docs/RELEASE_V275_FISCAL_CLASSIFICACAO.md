# V275 — Canal de manifestações e fiscalização operacional

## Fluxos distintos
- Cidadão: tipo (reclamação, denúncia ou solicitação de vistoria), assunto, resumo, local, descrição, período opcional, fotos/PDFs opcionais; protocolo, acompanhamento e resposta.
- Servidor: fila de manifestações, filtros por tipo e assunto, triagem e classificação motivada com auditoria, sem reescrever a manifestação original; fila operacional separada para vistorias/pareceres/pedidos administrativos.
- Catálogo inicial: ruído, obras, ocupação/uso do solo, comércio/licenciamento, resíduos, esgoto/água, vegetação, ar, passeio/espaço público, terrenos, publicidade e outras ocorrências. Cada assunto tem orientação de preenchimento.
- O canal exige identificação. Não é canal de emergência. A classificação registra fatos para apuração, não caracteriza infração nem presume competência legal ou encaminhamento automático. Atribuições municipais devem ser parametrizadas conforme a organização real.
- Registros antigos não recebem classificação presumida; a unidade pode classificar os ativos. Comprovantes mantêm a classificação original e o período informado. Conclusão, marcadores, arquivo por unidade, numeração, anexos e autorização existentes são preservados.

## Referências municipais
- São Paulo: PSIU, orientação de endereço, origem e horários de ruído.
- Curitiba: Central 156, classificação dos serviços e acompanhamento, fiscalização ambiental e de obras.
- A taxonomia é própria do SIGAPRO; nenhuma regra específica de competência ou limite acústico foi transplantada.

## Implantação
Migração aditiva `20261229_zzzzz_fiscal_classification_v275.sql`, com proteção contra alterações divergentes da função-base, controles de escopo e auditoria privada. Executar antes do frontend. Versões anteriores continuam aceitando solicitações legadas sem classificação; o novo formulário exige tipo e assunto. Não apagar campos na reversão de frontend.

## Verificação
- QA SQL isolado: `scripts/qa-fiscal-classification-v275.sql`: 13 verificações aprovadas, incluindo idempotência, filtros, permissões, justificativa, histórico, comprovante e conclusão; transações fictícias revertidas. 1 registro original preservado, zero municípios e auditorias de QA remanescentes, sem acesso direto de authenticated à auditoria.
- 31 testes de interface, contrato e PDF aprovados nos seis arquivos direcionados.
