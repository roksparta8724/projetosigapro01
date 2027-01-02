# V272 — Autenticação da fila comercial

A execução manual em produção da V271 registrou HTTP 503 ao acessar a Data API. A credencial exclusiva no banco estava correta e a rotina SQL funcionava como role anonymous; o cliente HTTP não apresentava o JWT anônimo emitido pelo Neon Auth, utilizado pelo SDK oficial no portal.

A V272 emite um JWT anônimo pelo endpoint da mesma branch, envia-o apenas à Data API fixada, mantém a segunda autorização pelo segredo exclusivo do worker e não utiliza sessão de usuário. Em caso de falha, os logs internos registram apenas categoria e código HTTP, nunca token, credencial, conteúdo ou destinatário.

O agendamento, os destinatários e a persistência do protocolo permanecem inalterados.
