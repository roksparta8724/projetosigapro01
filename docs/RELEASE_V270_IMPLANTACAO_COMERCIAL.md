# SIGAPRO V270 — oferta e implantação comercial

A plataforma pode ser apresentada comercialmente pelo portal institucional, com
proposta de módulos e contratação de acordo com a realidade municipal. **Oferta
comercial não é aceite operacional de uma Prefeitura específica.** Não prometer
arrecadação, assinatura qualificada ou validação urbanística real sem o aceite e
as integrações correspondentes.

## Correções de prontidão

- Cadastro novo começa em Implantação no Master e na RPC, inclusive quando
  efetuado por ID explícito. Bloqueia a criação diretamente como ativa e
  subdomínios reservados. A identidade UUID do formulário é reutilizada quando
  uma resposta é perdida; o contrato existente mantém sua chave por município.
- O cadastro comercial tem uma operação dedicada, atômica, autorizada
  exclusivamente à conta Master. Os campos de contato e de contrato são
  permitidos expressamente; a operação recusa qualquer campo operacional.
  Não grava taxas, PIX, banco, parâmetros, documentos, mapas, logos, prefixos,
  nem permissões de protocolo. O merge de configurações geral também bloqueia
  a linha antes de lê-la, para serializar atualizações concorrentes.
- Portais indisponíveis e endereços não encontrados mostram orientação clara,
  sem skeleton permanente, mensagens de depuração ou nomes de rotas internas.
- Roteiro de implantação no cadastro Master, sem inventar indicadores de aceite.

## Roteiro para apresentar e contratar

1. Apresentar o site, catálogo de soluções e proposta comercial do SIGAPRO.
   Utilizar ambiente isolado para demonstração funcional, sem documentos reais
   de cidadãos/servidores ou credenciais bancárias.
2. Definir módulos, limites do plano, condições comerciais, responsáveis,
   responsabilidades de suporte, implantação e proteção de dados conforme
   contratação; não presumir preço ou modalidade de contratação.
3. Criar o novo município em Implantação. Confirmar vínculo contratual, domínio
   institucional, identidade visual, administrador autorizado e perfis.
4. Parametrizar organograma, competência, serviços, documentos, legislação,
   zoneamento e tabela de taxas oficiais do município. Não transportar
   configurações fictícias de outra cidade.
5. Configurar arrecadação institucional, conforme o contrato com o banco.
   Pix pela chave exige conferência; API com baixa automática exige integração
   efetivamente homologada. Para assinatura externa, verificar a modalidade
   realmente contratada e a validade do documento.
6. Homologar com sessões autorizadas, guias reais quando aplicáveis, originais
   recuperados e hashes conferidos, tramitação, assinatura, certificação de
   emissão e recuperação de dados. Registrar provas conforme o manifesto de
   aceite comercial. Só então o responsável deve ativar a Prefeitura.
7. Treinamento, entrega de acesso, suporte, monitoramento e plano de recuperação
   definidos no contrato. Não qualificar a plataforma como integralmente
   homologada por uma Prefeitura apenas porque o Quality Gate passou.

## Evidência da V270

Em QA isolado, com contexto JWT sintético e transação revertida: criação ativa
negada, endereço reservado negado, criação em implantação confirmada, repetição
do mesmo UUID sem duplicidade, atualização de contrato confirmada, recusa de
campo Pix no comando comercial, preservação de valores e campos operacionais
(inclusive taxa, banco, ambiente de pagamento, mapa e protocolo presencial),
identidade não vinculada negada e execução anônima indisponível. Restaram os
mesmos 2 municípios, sem fixture temporária. Nenhum pagamento real. A definição
do merge geral foi verificada com bloqueio de linha. O teste dirigido e o
TypeScript passaram antes da publicação. A validação de ponta a ponta com
contas reais continua distinta da verificação SQL.
