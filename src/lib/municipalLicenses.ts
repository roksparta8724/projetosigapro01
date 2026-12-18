// Catálogo referencial, não uma norma municipal. Habilitação e checklist são confirmados no servidor.
export const licenseTechnicalDocumentLabels:Record<string,string>={
  "art_estrutural": "ART/RRT/TRT — Estruturas",
  "art_eletrica": "ART/RRT/TRT — Instalações elétricas",
  "art_hidrossanitaria": "ART/RRT/TRT — Instalações hidrossanitárias",
  "art_incendio": "ART/RRT/TRT — Segurança contra incêndio",
  "art_execucao": "ART/RRT/TRT — Execução ou montagem",
  "art_infraestrutura": "ART/RRT/TRT — Infraestrutura e terraplenagem",
  "art_outros": "ART/RRT/TRT — Outras disciplinas",
  "projeto_estrutural": "Projeto estrutural",
  "projeto_eletrico": "Projeto elétrico",
  "projeto_hidrossanitario": "Projeto hidrossanitário",
  "projeto_incendio": "Projeto de prevenção de incêndio",
  "projeto_infraestrutura": "Projeto de infraestrutura",
  "projeto_outros": "Outras plantas e projetos técnicos",
  "memorial_tecnico": "Memorial técnico ou de cálculo"
};
export const licenseDocumentLabels:Record<string,string>={
  ...licenseTechnicalDocumentLabels,
  "identificacao": "Identificação pessoal ou CNPJ",
  "representacao": "Procuração ou representação legal",
  "endereco": "Comprovante de endereço",
  "empresa": "Contrato social, CCMEI ou registro empresarial",
  "inscricao": "Inscrição municipal",
  "anuencia": "Autorização do proprietário ou gestor do espaço",
  "plano_evento": "Descrição, programação, público e horários",
  "layout": "Croqui, planta ou mapa do local",
  "seguranca": "Plano de segurança, emergência e primeiros socorros",
  "bombeiros": "AVCB, CLCB ou manifestação do Corpo de Bombeiros",
  "art_rrt": "ART/RRT das instalações e estruturas",
  "transito": "Manifestação do órgão de trânsito",
  "sanitario": "Licença ou documentação sanitária",
  "ambiental": "Licença ou manifestação ambiental",
  "veiculo": "Documentação e condições do veículo/equipamento",
  "viabilidade": "Consulta de viabilidade e uso do solo",
  "projeto_habite": "Regularidade do imóvel e Habite-se, se exigido",
  "limpeza": "Plano ou termo de limpeza e resíduos",
  "ruido": "Plano de controle de ruído",
  "seguro": "Seguro ou responsabilidade civil",
  "alvara_anterior": "Licença anterior, se renovação",
  "complementar": "Documentação complementar",
  "iptu": "IPTU ou identificação cadastral do imóvel",
  "inscricao_estadual": "Inscrição estadual, quando exigida",
  "formacao": "Registro profissional ou habilitação da atividade",
  "licenca_assinada": "Licença oficial assinada"
};
export const licenseCatalogTemplates=[
  {
    "id": "evento",
    "title": "Eventos temporários",
    "category": "Eventos e reuniões",
    "description": "Shows, festas, festivais, congressos e eventos públicos.",
    "documents": [
      "identificacao",
      "plano_evento",
      "anuencia",
      "layout",
      "seguranca",
      "bombeiros",
      "art_rrt",
      "transito",
      "sanitario",
      "limpeza",
      "ruido",
      "seguro",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "plano_evento",
      "anuencia"
    ],
    "period": true
  },
  {
    "id": "ambulante",
    "title": "Comércio ambulante",
    "category": "Comércio e funcionamento",
    "description": "Venda e prestação de serviços em pontos ou vias autorizados.",
    "documents": [
      "identificacao",
      "endereco",
      "inscricao",
      "layout",
      "veiculo",
      "sanitario",
      "anuencia",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "endereco",
      "layout"
    ],
    "period": false
  },
  {
    "id": "comida_rua",
    "title": "Comida de rua / food truck",
    "category": "Comércio e funcionamento",
    "description": "Alimentos em veículos, barracas ou equipamentos móveis.",
    "documents": [
      "identificacao",
      "empresa",
      "inscricao",
      "layout",
      "veiculo",
      "sanitario",
      "anuencia",
      "limpeza",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "layout",
      "sanitario"
    ],
    "period": false
  },
  {
    "id": "comercio_eventual",
    "title": "Comércio eventual",
    "category": "Comércio e funcionamento",
    "description": "Atividade comercial por período determinado.",
    "documents": [
      "identificacao",
      "empresa",
      "inscricao",
      "anuencia",
      "layout",
      "sanitario",
      "representacao",
      "complementar",
      "inscricao_estadual"
    ],
    "suggested": [
      "identificacao",
      "anuencia"
    ],
    "period": true
  },
  {
    "id": "feira",
    "title": "Feiras e exposições",
    "category": "Eventos e reuniões",
    "description": "Feiras livres, artesanais, gastronômicas e exposições.",
    "documents": [
      "identificacao",
      "plano_evento",
      "layout",
      "anuencia",
      "seguranca",
      "sanitario",
      "bombeiros",
      "limpeza",
      "transito",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "plano_evento",
      "layout"
    ],
    "period": true
  },
  {
    "id": "circo_parque",
    "title": "Circos e parques de diversões",
    "category": "Eventos e reuniões",
    "description": "Instalação e funcionamento temporário de atrações.",
    "documents": [
      "identificacao",
      "empresa",
      "anuencia",
      "layout",
      "art_rrt",
      "bombeiros",
      "seguranca",
      "seguro",
      "sanitario",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "anuencia",
      "layout",
      "art_rrt"
    ],
    "period": true
  },
  {
    "id": "local_reuniao",
    "title": "Local de reunião de público",
    "category": "Eventos e reuniões",
    "description": "Casas de eventos, salões, teatros e espaços de reunião.",
    "documents": [
      "identificacao",
      "empresa",
      "viabilidade",
      "projeto_habite",
      "layout",
      "bombeiros",
      "art_rrt",
      "seguranca",
      "sanitario",
      "representacao",
      "complementar",
      "iptu"
    ],
    "suggested": [
      "identificacao",
      "viabilidade",
      "layout"
    ],
    "period": false
  },
  {
    "id": "funcionamento",
    "title": "Funcionamento e localização",
    "category": "Comércio e funcionamento",
    "description": "Estabelecimento comercial, industrial ou de serviços.",
    "documents": [
      "identificacao",
      "empresa",
      "inscricao",
      "viabilidade",
      "projeto_habite",
      "anuencia",
      "bombeiros",
      "sanitario",
      "ambiental",
      "representacao",
      "complementar",
      "iptu",
      "inscricao_estadual"
    ],
    "suggested": [
      "identificacao",
      "empresa",
      "viabilidade"
    ],
    "period": false
  },
  {
    "id": "renovacao",
    "title": "Renovação ou alteração de licença",
    "category": "Comércio e funcionamento",
    "description": "Renovação, alteração de endereço ou atividade licenciada.",
    "documents": [
      "identificacao",
      "empresa",
      "alvara_anterior",
      "viabilidade",
      "bombeiros",
      "sanitario",
      "ambiental",
      "anuencia",
      "representacao",
      "complementar",
      "iptu",
      "inscricao_estadual"
    ],
    "suggested": [
      "identificacao",
      "alvara_anterior"
    ],
    "period": false
  },
  {
    "id": "publicidade",
    "title": "Anúncios, placas e publicidade",
    "category": "Uso do espaço público",
    "description": "Anúncios indicativos, faixas e publicidade autorizável.",
    "documents": [
      "identificacao",
      "empresa",
      "layout",
      "anuencia",
      "art_rrt",
      "alvara_anterior",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "layout",
      "anuencia"
    ],
    "period": false
  },
  {
    "id": "area_publica",
    "title": "Uso de área ou logradouro público",
    "category": "Uso do espaço público",
    "description": "Ocupação temporária de praça, calçada ou espaço público.",
    "documents": [
      "identificacao",
      "layout",
      "anuencia",
      "plano_evento",
      "transito",
      "limpeza",
      "seguranca",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "layout"
    ],
    "period": true
  },
  {
    "id": "interdicao",
    "title": "Interdição temporária de via",
    "category": "Uso do espaço público",
    "description": "Solicitação de bloqueio, desvio ou reserva temporária.",
    "documents": [
      "identificacao",
      "layout",
      "plano_evento",
      "transito",
      "seguranca",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "layout",
      "plano_evento"
    ],
    "period": true
  },
  {
    "id": "mesas_calcada",
    "title": "Mesas, cadeiras e mobiliário",
    "category": "Uso do espaço público",
    "description": "Ocupação de passeio conforme acessibilidade e posturas.",
    "documents": [
      "identificacao",
      "alvara_anterior",
      "layout",
      "anuencia",
      "viabilidade",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "layout"
    ],
    "period": false
  },
  {
    "id": "cacamba",
    "title": "Caçamba e ocupação temporária",
    "category": "Uso do espaço público",
    "description": "Instalação de caçamba ou equipamento em via pública.",
    "documents": [
      "identificacao",
      "empresa",
      "layout",
      "veiculo",
      "transito",
      "limpeza",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "layout"
    ],
    "period": true
  },
  {
    "id": "sanitaria",
    "title": "Licença sanitária",
    "category": "Licenças especiais",
    "description": "Atividades sujeitas à vigilância sanitária municipal.",
    "documents": [
      "identificacao",
      "empresa",
      "inscricao",
      "viabilidade",
      "layout",
      "sanitario",
      "art_rrt",
      "bombeiros",
      "representacao",
      "complementar",
      "iptu"
    ],
    "suggested": [
      "identificacao",
      "empresa"
    ],
    "period": false
  },
  {
    "id": "ambiental",
    "title": "Licenciamento ambiental municipal",
    "category": "Licenças especiais",
    "description": "Atividades de impacto local, quando de competência municipal.",
    "documents": [
      "identificacao",
      "empresa",
      "viabilidade",
      "layout",
      "ambiental",
      "art_rrt",
      "anuencia",
      "representacao",
      "complementar",
      "iptu"
    ],
    "suggested": [
      "identificacao",
      "ambiental"
    ],
    "period": false
  },
  {
    "id": "sonoro",
    "title": "Autorização sonora",
    "category": "Licenças especiais",
    "description": "Som amplificado ou atividade sujeita ao controle de ruído.",
    "documents": [
      "identificacao",
      "anuencia",
      "layout",
      "ruido",
      "plano_evento",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "ruido"
    ],
    "period": true
  },
  {
    "id": "horario",
    "title": "Horário especial de funcionamento",
    "category": "Licenças especiais",
    "description": "Extensão de horário ou funcionamento excepcional.",
    "documents": [
      "identificacao",
      "alvara_anterior",
      "ruido",
      "anuencia",
      "seguranca",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "alvara_anterior"
    ],
    "period": false
  },
  {
    "id": "transporte",
    "title": "Transporte municipal especial",
    "category": "Licenças especiais",
    "description": "Táxi, escolar ou outra atividade de competência municipal.",
    "documents": [
      "identificacao",
      "empresa",
      "inscricao",
      "veiculo",
      "seguro",
      "complementar",
      "representacao"
    ],
    "suggested": [
      "identificacao",
      "veiculo"
    ],
    "period": false
  },
  {
    "id": "autonomo",
    "title": "Profissional autônomo sem estabelecimento",
    "category": "Comércio e funcionamento",
    "description": "Inscrição e licenciamento do profissional liberal ou autônomo.",
    "documents": [
      "identificacao",
      "endereco",
      "inscricao",
      "formacao",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "endereco"
    ],
    "period": false
  },
  {
    "id": "banca",
    "title": "Bancas, quiosques e equipamentos comerciais",
    "category": "Uso do espaço público",
    "description": "Permissão de uso para equipamentos em locais autorizados.",
    "documents": [
      "identificacao",
      "empresa",
      "inscricao",
      "layout",
      "anuencia",
      "alvara_anterior",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "layout"
    ],
    "period": false
  },
  {
    "id": "valet",
    "title": "Serviço de manobra e guarda de veículos",
    "category": "Uso do espaço público",
    "description": "Autorização para operação de valet e embarque/desembarque.",
    "documents": [
      "identificacao",
      "empresa",
      "inscricao",
      "layout",
      "transito",
      "seguro",
      "anuencia",
      "representacao",
      "complementar"
    ],
    "suggested": [
      "identificacao",
      "empresa",
      "layout"
    ],
    "period": false
  }
];
export const licenseStatusLabels:Record<string,string>={rascunho:"Rascunho",triagem:"Triagem",pendencia:"Pendência documental",fiscalizacao:"Em análise",retorno:"Aguardando decisão",deferido:"Deferido · emissão pendente",emitido:"Emitido",indeferido:"Indeferido"};
export const licenseModeLabels:Record<string,string>={admin:"Administração",protocolo:"Protocolo",fiscal:"Fiscalização",externo:"Requerente"};
export function missingLicenseDocuments(required:readonly string[],attachments:readonly {document_kind?:string}[]){return required.filter(id=>!attachments.some(a=>a.document_kind===id));}
export function licenseDate(value?:string|null){if(!value)return "—";if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value.split("-").reverse().join("/");const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleDateString("pt-BR"):"Data não informada";}

export function licenseDisplayStatus(row:{status:string;lifecycle_v99?:string;valid_until?:string;tax_required?:boolean;fee_review_status?:string|null;fee_review_v100?:{status?:string}|null}){
 if(row.status==="retorno" && row.tax_required===true){
  const review=row.fee_review_v100?.status??row.fee_review_status;
  if(review==="rejected")return "comprovante_recusado";
  if(review!=="documented_payment" && review!=="exempt")return "conferencia_financeira";
 }
 if(row.status!=="emitido")return row.status;if(row.lifecycle_v99==="revoked")return "cassado";if(row.lifecycle_v99==="suspended")return "suspenso";const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());return row.valid_until&&row.valid_until<today?"vencido":"emitido";}
Object.assign(licenseStatusLabels,{cassado:"Cassado",suspenso:"Suspenso",vencido:"Vencido"});
