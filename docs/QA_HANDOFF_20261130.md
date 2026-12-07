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

## Novos módulos (30/11/2026)
- Comunicações: folha institucional compartilhada, busca de autor/destino, organograma, assinatura com reautenticação, conversas internas e externas vinculadas, PDFs privados. Ensaios de autorização SQL aprovados; não equivale à assinatura real com senha ou transferência R2.
- Serviços administrativos: numeração predial independente, Protocolo → Fiscalização → Cadastro/IPTU → retorno e conclusão. 12 verificações SQL reversíveis na migração original; não houve emissão de certidão assinada.
- Navegação integrada publicada em QA (commit ab90587, deployment dpl_AJPHgqzx5mcqLSWuTrsf3WoASq9A READY).
- Pacote de aceite adicional: lotação IPTU/FISC e contrato correto, proteção da exclusão genérica de anexos, contabilização conjunta de armazenamento, retificação auditada. Migração neon/migrations/20261130_zzzzzzzz_municipal_services_integrated_acceptance_v1.sql.
- FISC/IPTU existem na Prefeitura de teste, mas sem servidores ativos lotados. Não criar contas ou modificar lotações reais automaticamente.
- A homologação e produção continuam isoladas. Certidão predial assinada, envio/recebimento real de PDFs e login cronometrado em navegador permanecem critérios de aceite, além das integrações externas acima. Não confundir testes de SQL com percurso autenticado real.

## Pacote operacional posterior
- Fila com sequenciamento de consultas, falha explícita, pesquisa do número SA completo; visualização de PDF autorizado em nova aba e layout responsivo.
- Roteamento para unidades habilitadas por lotação atual ou alternável, com retorno justificado à triagem. Não criar lotações reais automaticamente. Migração `neon/migrations/20261130_zzzzzzzzz_service_routing_acceptance_v2.sql`.
- Gate comercial ampliado para 16 provas: inclui jornada autenticada, TI/memorando, certidão administrativa, gov.br/ICP, legislação e mobile/desempenho. Todas continuam pendentes até evidência revisada no SHA exato.

## Numeração predial — documentação e sequência oficial
- Modelo inicial: Manual de Campo Limpo Paulista, item 11, p. 19 (https://ecrie.com.br/sistema/conteudos/arquivo/a_167_2_14_22012024101724.pdf). Seis grupos obrigatórios, procuração e complementos por aplicabilidade. Administrador municipal pode configurar checklist e fonte; IPTU obrigatório.
- Novo número utiliza contador municipal oficial, mesmo prefixo e ano, no envio completo; preserva SA legados. Taxa, assinatura e certidão ainda não integradas a este fluxo.
- Migração: neon/migrations/20261130_zzzzzzzzzz_predial_documents_shared_protocol_v3.sql.

## Anexos no formulário inicial (30/11)
- O checklist é renderizado antes da gravação, com seleção e remoção de PDFs por categoria. Envio somente após criação do rascunho, recuperação parcial pelo identificador salvo e deduplicação por categoria e SHA-256. Teste de interação React incluído no gate de preview; não substitui teste de navegador autenticado com R2 real.

## Retentativas e checklist histórico
- Chave idempotente por município/autor para criar minuta; evita duplicidade em reenvio da mesma operação. Política de documentação gravada no primeiro protocolo e mantida na reapresentação; alterações de política auditadas. Registros anteriores sem snapshot não recebem histórico fabricado.
- Migração neon/migrations/20261130_zzzzzzzzzzz_service_idempotency_policy_snapshot_v4.sql. A promoção continua condicionada às evidências reais e migrações compatíveis com produção.

- Retomada R2: identificador determinístico por município, requerimento, categoria e SHA, com verificação dos bytes e confirmação da referência no banco. Não sobrescreve PDFs já existentes. Teste real de armazenamento ainda exigido.
- A migração v4 foi preparada, mas a execução no Neon foi bloqueada pela ferramenta. O cliente envia uma chave opcional que a versão v3 ignora; a idempotência de criação e o snapshot só estarão ativos após aplicar e testar v4. Nenhuma publicação oficial autorizada pelo gate enquanto houver pendências.

## Validação local de PDFs e isolamento das comunicações
- Conferência de marcadores PDF antes de iniciar gravação/envio em lote. Retentativa só remove arquivo local após confirmação do servidor, inclusive duplicatas. Anexos de expediente isolados por município/documento e protegidos contra ações concorrentes. Novos testes adicionados ao gate existente.

## Revisão de contraste e preflight de publicação (30/11)
- Contrato compartilhado de contraste, foco de teclado, estados selecionados e ações móveis para serviços municipais, TI e comunicações. Testes numéricos WCAG de pares fixos e verificações de integração no gate de homologação; não equivalem a inspeção visual em navegador.
- Checklist exibe a fonte histórica quando o banco a devolve; troca de aba não descarta seleção; datas inválidas tratadas na folha institucional.
- Preflight de catálogo em docs/municipal-release-schema-preflight.sql, sem dados pessoais nem mutações. A consulta anterior confirmou 10 tabelas com RLS e 5 RPCs protegidas em QA, contra 3 tabelas e 2 RPCs em produção. A v4 não foi aplicada. Não mesclar PR #168 até validação e aplicação das migrações.

## Aceite SQL real e proteção de produção
- Migração v4 aplicada com sucesso no Neon QA; preflight 26/26. Ensaio transacional com cinco perfis fictícios: idempotência, bloqueio de protocolo sem PDF, autorização de anexos, protocolo oficial, snapshot após alteração normativa, fiscalização, cadastro, retorno, conclusão e seis eventos de auditoria. Dados de teste revertidos, zero resíduos de perfis, requerimentos e política. Não houve upload real ao R2 nem assinatura de certidão.
- Preview cbad863 READY. Produção permanece anterior: snapshot recusado por branch não raiz, cópia de segurança recusada por limite de branches. Janela de recuperação do projeto: 21600 segundos; nenhum snapshot listado. Sem alteração de produção nesta rodada.

## Pente-fino de cards no tema escuro
- Paleta explícita local para o layout institucional inverse-main e tema dark, com superfícies, texto secundário, campos, anexos, avisos, estados ativos e botões. Revisão de navegação, numeração predial, TI, comunicações e cards de servidores; tratamento de modal portado e preservação da impressão. Testes numéricos de texto e controles adicionados. Validação visual autenticada ainda necessária.

## Pós-publicação PR 168 e prevenção de regressão
- Merge oficial 81119ac, 11 migrações aplicadas, 26/26 catálogo, 14/14 funções idênticas QA/prod. Cache Data API de produção atualizado após PGRST202; manter refresh explícito após toda migração. Não alterar grants para resolver cache.
- Recuperação limitada de leituras municipais, sem repetir gravações; ação manual de consulta na tela predial, timeout e mensagem institucional no servidor. Testes locais e smoke HTTP real somente com token dedicado; ausência de token é NOT_VERIFIED, nunca PASS. Para bloquear release por ausência de evidência configure SIGAPRO_REQUIRE_RPC_SMOKE=true com credencial dedicada em ambiente protegido. Não utilizar conta de cliente nem expor tokens.

## Atendimento presencial municipal
- Corrige divergência Administração/Protocolo: lotação ativa de área protocolar, papel autorizado e exclusão explícita de TI/FISC/IPTU. Origem balcao/digital derivada no servidor; registros anteriores ficam sem origem inventada. Rascunho e auditoria pertencem ao servidor, requerente é o cidadão. Nova migração v5 e ensaio transacional específico.

## 01/12 — Continuidade pós PR 169
- Site oficial confirmado READY em f79f1bd (dpl_6eXY6vJqj6eWe2jSwJVAmMa7D6YJ). Disponibilidade de destinos atualizável na interface; abertura no balcão não depende da disponibilidade de destino. Origem exibida sem inventar dados históricos. Movimentação confirmada seguida de falha de leitura bloqueia nova ação até reconsulta, sem repetir gravação. Testes de interação adicionados ao arquivo já incluído no gate. Não altera permissões nem lotações.

## Consolidação de retentativas sem novos builds por ajuste
- Base e4fec05 READY; alterações em lote sem migração adicional. Criação incerta mantém dados e chave idempotente até confirmação explícita; saída avisa para conferir fila. Tramitação, retificação e anexos bloqueiam novas ações se resultado/consulta não estiverem confirmados. Comunicação confere anexo ativo existente por nome, hash e tamanho e valida bytes R2 antes de reconhecer retentativa; reconcilia registro após falha de resposta, não promete unicidade entre uploads concorrentes. Lista indisponível desabilita edição e oferece reconsulta; downloads não provocam recarga da lista. Timeout nos dois endpoints de transferência. Testes de interação e regressão incluídos nos arquivos existentes do gate. Não cria permissões nem simula aceite externo.

## 01/12 — lote de integridade das comunicações
- Rascunho de comunicação idempotente por município/autor/chave (v6); preserva os dados e arquivos não confirmados, valida lote antes de enviar, bloqueia ações concorrentes e assinatura com lista de anexos indisponível; consulta o resultado antes de repetir assinatura. Pré-flight inclui origem do atendimento e chave de comunicação. Sem mudanças de lotações ou integração externa.

## 01/12 — estabilização visual de carregamento
- Vídeo oficial mostra troca intermediária do painel de Comunicações por texto de permissões e posterior montagem, e fila de Serviços em duas etapas. Renderização inicial com estrutura final reservada, sem animação/pulso, sem falsos estados vazios e sem liberar ações antes da autorização. Consulta de documentos e acesso em paralelo (servidor continua autorizando cada RPC). Fila não reinicia por simples atualização do objeto de contexto, consultas de mesma página preservam linhas com ações desabilitadas, pesquisa/paginação invalidam respostas antigas. TI, caixa externa e conversa também revisados. Testes adicionados ao gate existente; verificação de navegador após build permanece necessária.

## 01/12 — tipografia e hierarquia institucional
- Referência visual: gravação SIGAPRO/SEI Cidades, com contraste da descrição da marca degradado no hover e capitalização divergente dos menus. Aplica Title Case em rótulos de navegação e busca de páginas, preservando preposições, siglas e rotas. Marca completa em caixa alta, tamanho responsivo e contraste explícito inclusive em hover; nome de conta em caixa alta no painel. Fonte local Segoe UI/Arial sem dependência de download. Revisão de peso, espaçamento e quebra de texto no menu e guias. Não altera dados, permissões, rotas ou PDFs arquivados. Testes adicionados ao gate existente; inspeção visual após compilação pendente.

## Correção do gate ESLint
- Reproduzido no sandbox isolado com versões do package-lock: PortalFrame.tsx linha 2, no-irregular-whitespace, BOM U+FEFF deslocado pelo import de tipografia. Removido somente o BOM. ESLint --quiet sobre os arquivos TS/TSX modificados passou sem erros. Gate completo e publicação ainda exigem compilação.

## Validação da tipografia
- Build dbd119e: TypeScript e ESLint aprovados (0 erros, 71 avisos). Regressões: 632/637; cinco falhas em três arquivos por expectativas de capitalização antiga. Atualizadas exclusivamente as asserções de rótulos renderizados Visão Geral, Todos os Protocolos e Administração Municipal. Mantidos dados de entrada, verificações de rotas, cliques, ordenação e atributos de seleção. Revalidar gate completo antes de mesclar.

## 01/12 — Separação de departamentos e cadastro imobiliário
- Numeração Predial exclusiva em /prefeitura/servicos, sem cards de disponibilidade na fila e sem abertura de vistoria no formulário. Fiscalização /prefeitura/fiscalizacao e Cadastro Imobiliário/IPTU /prefeitura/cadastro-imobiliario com landing e navegação próprios. Base paginada de inscrições, compartilhada pelo vínculo predial; importação CSV controlada em lotes de 250, sem alterar existentes, com auditoria e escopo municipal. Não equivale a integração automática com ERP; depende de documentação/credenciais oficiais. Migração v7 em QA e teste de regressão. Não concede lotações.

## TI — páginas administrativas independentes e delegação granular
- Central, solicitações de acesso, comunicações, servidores, organograma, equipe, histórico e permissões em rotas próprias. Menu e página usam a mesma matriz de autorização; acesso direto sem autorização não monta a pasta. Mantém `municipal_ti_folder_grants` e as RPCs existentes; v8 expõe capacidades no comando access/list, sem criar papéis nem ampliar grants. Cadastro/lotação por memorando autorizado; manutenção de dados não equivale a poder de alterar funções privilegiadas, contrato ou delegação. Nenhum servidor real recebeu acesso automaticamente. Testes de matriz adicionados; build e aceite autenticado pendentes.

## Correção do direcionamento após vídeo de 01/12
- Alias de QA ainda apontava para 3ac44b9, anterior à divisão das páginas TI. Identificada também rota inicial indevida de prefeitura_admin para /prefeitura/ti; corrigida para /prefeitura. Suporte conserva /prefeitura/ti, com atalho do topbar condicionado às permissões. Títulos da central distinguem gestão administrativa e área técnica. Testes de landing atualizados. Compilação consolidada no mesmo alias necessária para disponibilizar a alteração.

## TI operacional — delegação padrão v9
- A autorização geral de TI existente agora inicializa pastas operacionais padrão: servidores, organograma, comunicações em operação e histórico em consulta, apenas para delegações ativas concedidas pelo ADM da mesma prefeitura e lotação TI confirmada. ON CONFLICT DO NOTHING preserva restrições explícitas. Novas liberações pelo administrador inicializam o mesmo conjunto; revogações preservadas. Registro de migração identificado como sistema, sem atribuir ação fictícia a pessoa. Busca paginada de servidores/unidades no cadastro real. Mantidas restrições de perfis privilegiados, contratos, identidade e lotações sensíveis; criação de servidor por memorando autorizado. QA antes de qualquer produção.

## TI — administração compartilhada V10
- Reutiliza a página oficial de usuários e organograma, sem perfil administrativo artificial. Cadastros novos seguem memorando assinado. Perfis privilegiados, autoedição, delegação e árvore TI permanecem protegidos. Outras áreas não recebem autorização implícita. Validar migração e sessão autenticada antes de produção.

- V11: autorização de rota e página compartilhada por contexto React nativo, sem novo provedor global; preserva os testes de montagem Master. Normaliza níveis legados 'Nivel 3' e bloqueia sua edição pelo suporte. A migração não modifica os dados históricos.

- V12: rotas antigas de cadastro, organograma, expediente e histórico agora encaminham para as páginas canônicas conforme delegação validada. O administrador conserva seu acesso integral; o suporte usa o menu administrativo, e somente atendimento e equipe permanecem na pasta TI. Corrigido agrupamento booleano da guarda de papéis (mantém roleAllowed obrigatório inclusive para TI). A consulta de usuários não renderiza uma lista vazia durante validação. Não altera permissões de legislação, contrato ou finanças.

- V13: revisão de contraste do organograma (linhas, legenda, ações, estados desabilitados) em .dark e inverse-main; faixa de unidades, tabela, formulários e ações administrativas com superfície explícita. Autorização TI mantida na moldura persistente da sessão, revalidação em foco e intervalo sem esvaziar o cadastro confirmado da mesma identidade, sem aceitar outro escopo. Cabeçalho administrativo estável, progressão estática e teste de regressão. Não altera dados nem amplia permissões.

- V14: histórico administrativo legível, com título da movimentação, pasta, responsável, data local, alterações antes/depois quando registradas e referências recolhidas nos detalhes. Sem JSON cru; valores desconhecidos não são inventados. O ADM também consulta a auditoria administrativa sem perder o histórico dos processos. Sem migração, alterações de permissões ou dados históricos.

- V15: modelos TI-INF/TI-SIS/TI-ACE/coordenação, novos acessos iniciais conforme lotação, concessões existentes preservadas; administrador pode aplicar modelo integral explicitamente e personalizar. Novas subguias de Cadastro e Gestão compartilhadas: diagnóstico somente leitura de estados de conexão, contatos oficiais e paleta institucional com escrita limitada por RPC e auditoria. Não delega credenciais, ativos R2, contratos, taxas, publicação de leis ou assinaturas. Validar migração e sessões de cada competência antes de produção.

- V16: permissões efetivas são interseção da competência da lotação ativa (perfil oficial no banco) com a delegação individual. Rota inicial especializada; APIs de cadastro, memorandos, comunicações e configurações usam a mesma guarda. Novas pastas técnicas concedidas apenas a delegações ativas existentes com autorizador municipal válido e lotação correspondente; restrições explícitas não sobrescritas. Corrige BOM fora do início de ConfiguracoesPage, causa do bloqueio ESLint anterior.

- V17: vídeo de QA mostra TI-INF restrito ao Histórico porque o agrupador comparava URLs completas (com query) contra caminhos puros. Normaliza classificação, mantém seleção exata, cria links técnicos diretos por setor, separa Integrações e APIs de Dados e armazenamento, com navegação interna e contraste nos temas. Não altera autorização, dados ou lotações; diagnóstico continua somente consulta de estados oficiais. 

- V18: infraestrutura operacional com diagnóstico registrado, inventário de documentos de processo (não uso físico do bucket), eventos agrupados em 7 dias e incidentes manuais com prioridade, responsável, resolução, revisão e auditoria. Permissão de incidentes própria e restrita à coordenação/infraestrutura; novas concessões somente para delegações válidas que já têm diagnóstico. Sem alteração de credenciais, sem simular disponibilidade ao vivo, sem prometer backup ou teste externo.

- V19: preflight funcional de produção identificou que mp_webhook_order_events_v1 é uma fonte opcional de homologação. Diagnóstico consulta a tabela apenas se existir, com SQL parametrizado e mesma autorização municipal; não cria tabela ou rotina de PIX de teste em produção. O retorno explicita disponibilidade da fonte. Demais fontes permanecem operacionais.

- V20: identificação de todos os servidores internos na consulta institucional, ADM-PREF para perfil administrador, prioridade da designação/lotação oficial e identificação do perfil com aviso de regularização quando faltar sigla oficial. Externos continuam excluídos. Leitura em lote por TI apenas quando a competência ativa permite leitura de servidores. Nenhuma alteração de cadastro, lotação, cargo ou permissões de escrita.

- V21: folha de memorando/ofício/despacho sempre branca, texto escuro e contraste independente da interface, marcadores de superfície fixa, remoção dos estilos escuros conflitantes na origem. Brasão proporcional em área 192×116px (156×94 no mobile) e 42×26mm na impressão. Sem mudanças no conteúdo, assinatura, histórico, anexos ou banco; impressão/PDF via navegador. 

- V22: cabeçalho de processo compartilhado com paleta adaptativa explícita nos dois sinais de tema, ações de marcador/saída e reabertura com contraste local, ícones de cabeçalhos e métricas compartilhados com par fundo/traço e tons semânticos, botões brancos de cabeçalhos com tinta escura. Testes de pares de cores e sintaxe CSS. Sem alterações de fluxo, documento, dados ou permissões. Validação visual autenticada geral ainda necessária.

- V23: QR de comunicação aponta ao verificador do ambiente, hash completo com prefixo MC, verifica snapshot persistido e metadados sem publicar corpo/anexos; registro interno/histórico não é certificado ICP. Solicitação de primeira assinatura em minuta, caixa pendente, seleção de servidor, bloqueio de anexos e cancelamento auditado; assinatura pelo signatário autorizado com reautenticação existente. Não modifica expediente já emitido nem implementa múltiplas assinaturas no mesmo documento.

- V24: apresentação institucional de assinatura em memorandos, ofícios e despachos, interna e externa, sem ressalvas repetidas na folha. QR permanece vinculado ao hash original; link com rótulo legível. Modalidade interna, ausência de certificação ICP-Brasil e limites da consulta continuam explícitos no verificador. Nenhuma alteração de evidência, banco ou fluxo.

- V25: ações Assinar e Solicitar assinatura de outra pessoa visíveis imediatamente abaixo da folha na elaboração e na minuta salva. Salvamento idempotente e transferência dos PDFs selecionados precedem a abertura da confirmação, que depende da leitura autorizada do documento e dos anexos. Não assina automaticamente nem altera o banco, hash, histórico ou política de autorização V23.

- V26: continuidade de rota F5 em Comunicações Oficiais internas e externas: documento, caixa, página e tipo de nova minuta na URL; somente identificadores de navegação, sem armazenar conteúdo, credenciais ou autorização. Documento reconsultado pelo RPC com autorização; erros permanecem na rota com opção de tentar novamente. Aviso de saída em minuta não salva. Guardas de lotação aguardam confirmação e ignoram marcador de redirecionamento de login/switch em navegação POP (incluindo F5). Sem alteração de banco. 

- V27: busca de destinatários e signatários utiliza designação principal, identidade fixada válida, lotação ativa ou correspondência única de lotação cadastrada no mesmo município. ADM-PREF identifica perfil administrativo; lotação legada sem correspondência permanece explícita como vínculo a regularizar. Sigla antes do nome e hierarquia completa no seletor. Não altera lotações/permissões, snapshots de documentos assinados ou dados históricos. Testes V23–V27 explicitamente incluídos no gate QA.

- V28: corrigidas chaves React duplicadas dos irmãos folha/anexos/conversa, causa compatível com nós órfãos repetidos no vídeo após atualização. Um contêiner de detalhe por município e expediente; painel de anexos único, com contador e estado vazio compacto. Auditoria QA: 1 expediente, 0 anexos ativos, 0 grupos duplicados; sem alterações de banco. Teste de reconciliação com 16 alternâncias e troca de documento incluído no gate.

- V29: expediente em conversa institucional única por documento e participantes autorizados, com origem/destino, documento original branco, comandos de assinatura, anexos compactos e linha do tempo de respostas/movimentações. Acesso externo utiliza mesma apresentação sem eventos administrativos internos. Chaves distintas V28 preservadas; teste de 16 atualizações do componente de conversa. Sem migração ou exclusão de dados; não agrupa documentos distintos de uma pessoa, preservando seus limites de acesso.

- V30: histórico compacto com três registros recentes, expansão explícita e paginação preservada. Ações Responder e Novo despacho abaixo do histórico; editor único sob demanda com identificação do servidor, preservação de texto ao recolher e descarte explícito. Resposta permanece no mesmo expediente; despacho formal mantém fluxo vinculado já autorizado. Sem migração, alteração de assinaturas ou anexos. Testes de expansão, composição e consulta sem escrita adicionados ao gate V29.

- V31: manifestação formal dentro do expediente, reutilizando o editor completo e mantendo original acima. F5 restaura vínculo; cancelamento retorna ao original. Manifestações relacionadas consultadas pelo doc_detail, somente documentos individualmente autorizados no município/processo (até 100). Cada documento preserva número, assinatura e anexos próprios; seleção abre sua folha na mesma área. Profissional externo mantém resposta simples autorizada.

- V32–V35: histórico oficial sem criação de rascunho, assunto herdado, folhas vinculadas em sequência, PDF textual consolidado e seleção na caixa. PDF não incorpora os arquivos anexados. O V35 exigiu correção de teste de estado vazio antes de publicar.
- V36: encaminhamento independente do editor, autorização individual no original, anexos acessíveis ao destinatário, idempotência e auditoria. Ensaio transacional QA aprovado; V36 READY no alias fixo.
- V37: profissional externo somente recebe/consulta ofícios e baixa anexos autorizados; bloqueio de redação, criação e upload no RPC, com orientação ao processo oficial. Ensaio transacional aprovado, sem registros residuais.
- V38: pesquisa e filtro no servidor antes de paginar; total real por caixa, encaminhamentos enviados e recebidos, ciência individual com timestamp e auditoria, preservando o original. Ensaio QA de 31 expedientes, duas páginas, minuta isolada, encaminhamento, ciência repetida, bloqueio de terceiro e ausência de resíduos aprovado após correção de alias SQL ambíguo. Auditoria QA: 11 tabelas com RLS ativa e sem restrições inválidas; 1 documento existente com assinatura/hash íntegros e zero vínculos inconsistentes entre documentos, anexos e encaminhamentos. Gate inclui V37–V38. Ainda não equivale ao aceite em sessão autenticada; CC, prazos, arquivamento por unidade, PDF com arquivos anexos e demais provas comerciais continuam pendentes. Produção preservada.

- V39 — lote integrado: encaminhamento atômico a responsável e até 10 cópias, acesso de CC para consulta/ciência sem nova tramitação, prazo opcional para ciência e controle do remetente; arquivamento/desarquivamento reversível por departamento ativo cadastrado, sem ampliar acesso documental e sem alterar o original. Assunto e processo da manifestação validados no servidor. Ensaios transacionais QA aprovados: rollback de lote inválido, idempotência, CC, prazo, ciência, isolamento de arquivo entre duas unidades, desarquivamento, rastreamento pelo remetente e bloqueio de assunto divergente; registros fictícios revertidos. PDF integral: fonte A4, respostas e eventos oficiais, anexos obtidos via autorização existente e SHA-256 conferido, páginas copiadas para um único PDF, limite de 60 MB e 1000 páginas, rejeição de anexos inválidos/criptografados; originais e assinaturas preservados separadamente. Biblioteca pdf-lib fixada no manifest e lockfile; teste de duas páginas de anexo e rejeição de hash divergente incluído no gate. Build e teste autenticado no navegador/R2 real ainda necessários. Prazo nesta versão é de ciência (não de conclusão de projeto); arquivo usa lotação oficial ativa do perfil, não concede acesso coletivo a expedientes privados. Produção não alterada. APIs de pagamento/assinatura externa, homologação comercial e testes reais continuam dependentes de evidência/credenciais autorizadas.
