# SIGAPRO — contrato de ingestão cadastral V43

Escopo: Cadastro Imobiliário/IPTU. A recepção autenticada aceita lotes normalizados de até 250 inscrições. A conexão automática ao sistema fornecedor depende de sua especificação, autorização e homologação. Nenhum token deve ser enviado por e-mail, salvo em planilha ou exposto em código frontend.

## Entrada
POST /rest/v1/rpc/municipal_registry_ingest_v43 na Data API do ambiente municipal autorizado, com token válido de perfil lotado em IPTU. Corpo JSON:
```json
{"m":"UUID_DO_MUNICIPIO","a":"ingest","p":{"source":"Sistema oficial / exportação 2026-12","rows":[{"inscription":"000123","address":"Rua Central, 12","registryCode":"00045","lot":"01","block":"A","zoneCode":"ZR2","usageType":"Residencial","areaM2":"120.50","constructionStandard":"Normal","workType":"Nova","buildingType":"Casa"}]}}
```
Inscrição e endereço obrigatórios; demais campos opcionais, em texto. Identificadores conservam zeros. Área decimal sem separador de milhares. A unidade autorizada não pode gravar em outro município. O administrador municipal pode consultar e configurar fontes, mas não gravar pelo endpoint de ingestão.

## Resultado
Contadores inserted, existing, conflicts e lista conflict_codes. A gravação de cada lote é transacional. Reenvio idêntico não duplica registros. Divergências não sobrescrevem o cadastro existente; devem ser conferidas pelo responsável. A fonte declarada e o ator são auditados nos novos registros.

## Importação por arquivo
CSV, TSV, JSON e propriedades de GeoJSON, UTF-8 e Windows-1252. Limites de 20 MB e 50.000 registros por arquivo. A pré-validação apresenta inconsistências e campos não reconhecidos antes da confirmação. Campos extras, geometrias e identificadores CIB ainda não são persistidos pela V43. Preservar o arquivo original. Não confundir importação de propriedades GeoJSON com integração cartográfica.

## Homologação externa
A prefeitura e o fornecedor devem pactuar autenticação apropriada para integração automatizada, escopo, contrato de campos, paginação, limites e amostras fictícias. Testar em ambiente isolado antes de configurar produção. Esta versão não realiza chamadas a URLs externas e não simula conexão ativa. O endpoint autenticado não constitui, por si só, um conector automático específico de fornecedor.
