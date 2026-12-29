# V271 — Notificações comerciais

- O fluxo de cadastro público continua gravando a solicitação e o protocolo antes de disparar o e-mail. Falhas de transporte não anulam o registro.
- O serviço usa a mesma Data API fixa da produção; a homologação permanece isolada e só envia ao destinatário de QA explicitamente configurado.
- A fila existente é processada imediatamente ao registrar um contato e diariamente por agendamento protegido (12h UTC). A rotina é limitada a dez registros por chamada; o Master mantém a tentativa manual. Após migração para o plano comercial, aumentar a frequência de acordo com o volume e os limites do plano.
- O endpoint de agendamento requer CRON_SECRET, aceita apenas produção/main e retorna exclusivamente contadores. O segredo do worker é independente, com hash SHA-256 no banco e valor secreto exclusivamente no ambiente de produção.
- Reutiliza RESEND_API_KEY existente; nenhum segredo é versionado. Resend precisa ter o domínio remetente verificado. O aceite pelo provedor não é comprovante de entrega.
- A configuração dos dois destinatários ocorre pelo Master ou pela administração autorizada do banco. Não se cria demanda comercial fictícia em produção.
- Antes da contratação municipal: revisar plano de hospedagem apto a uso comercial, custos operacionais, conciliação bancária e aceite institucional.
