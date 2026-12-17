# SIGAPRO — encerramento de escopo / candidato à entrega

Base funcional: V154 (commit eacda8a040778ac53edc202d32f78324d9ceab98). Homologação original, sem troca de domínio ou banco. Não é autorização de produção nem substitui o manifesto privado de aceite.

## Escopo congelado

Não adicionar novos módulos, refazer telas aprovadas ou mudar regras existentes por preferência estética. Correções posteriores ao candidato devem estar ligadas a uma falha reproduzível de um critério de aceite ou a uma vulnerabilidade confirmada. Melhorias opcionais entram no backlog pós-lançamento.

## Ordem obrigatória de encerramento

1. Executar toda a suíte de testes de aplicação e servidor, TypeScript, ESLint e build. Não suprimir regressões nem promover uma versão com falhas.
2. Comparar migrações do candidato com QA e cópia de produção; comprovar isolamento, preservação de registros e rollback/recovery. Não executar em produção a partir deste documento.
3. Validar jornadas autenticadas no mesmo SHA: master, administração municipal, protocolo/triagem, analista, diretoria, financeiro, fiscalização, TI, proprietário e profissional externo. Incluir F5, troca de perfil, mobile, anexos, assinatura, encaminhamento, alvará e habite-se.
4. Comprovar integrações reais com contas autorizadas, usando ambiente de teste para cobranças sintéticas; conferir original e SHA-256 dos documentos. Não substituir originais ausentes por arquivos reconstruídos.
5. Obter evidências institucionais (legislação vigente, aceite municipal, assinaturas externas quando contratadas) e preencher o manifesto privado de aceite do SHA testado. O validador existente `scripts/qa-commercial-acceptance.mjs --enforce` continua obrigatório para certificação integral.
6. Somente após os critérios aprovados e revisão do plano de migração, promover a versão oficial, com backup e procedimento de retorno.

## Distinção de entrega

- **Código aprovado**: suíte global e build aprovados, sem inferir funcionamento em conta externa.
- **Homologação funcional**: jornada autenticada com dados descartáveis e integrações isoladas, evidência do mesmo SHA.
- **Aceite comercial integral**: todos os 16 critérios exigidos no contrato de aceite existente, com evidências privadas verificadas.
- **Operação externa**: depende das credenciais, permissões, serviços contratados e atos municipais reais; nenhuma configuração deve ser fabricada.

O pagamento documental atual não depende da emissão automática de avulsos. A conciliação V154 possui guarda independente e permanece desligada até prova operacional; ela não substitui a emissão automática de uma cobrança e a confirmação de seu original. Não declarar o modo automático pronto por existir apenas código de conciliação.

A decisão de escopo e qualquer exclusão contratual de uma funcionalidade devem ser expressamente acordadas; não rebaixar um requisito do cliente para obter aprovação artificial. Não alterar o checklist pendente como prova de aceite.
