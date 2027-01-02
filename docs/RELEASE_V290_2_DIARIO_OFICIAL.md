# V290.2 — Resiliência do monitor do Diário Oficial
- Na V290.1 foram restauradas as rotas de armazenamento e os logotipos. A consulta ao Diário Oficial iniciou normalmente, mas a busca ao portal externo retornou indisponibilidade.
- O monitor passa a usar a URL canônica pública do editor e somente aceita redirecionamentos HTTPS entre os dois hostnames oficiais para o mesmo caminho municipal. Não tenta contornar bloqueios HTTP 403. Diagnóstico de falha em código fixo, sem dados de sessão, conteúdo do diário ou credenciais.
- Leitura de entidades HTML numéricas e nomeadas, identificação de edições extraordinárias (ex.: 676A), rejeição de retrocessos e consistência de datas.
- Quando ainda não há consulta automática confirmada, a edição 682 de 30/12/2026, conferida no portal e no PDF oficial em 02/01/2027, fica disponível como referência documental datada. Não é gravada como observação automática nem apresentada como edição atualizada em tempo real.
- A importação do acervo, as permissões e o controle de vigência continuam independentes. Nenhum dado municipal, regra urbanística, processo ou pagamento foi alterado.
