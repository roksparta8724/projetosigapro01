/** Shared presentation catalog. Codes are validated independently in the RPC.
 * A classification describes the report; it does not establish an infringement
 * or determine which public agency has legal competence. */
export const FISCAL_NATURES = [
 {code:"reclamacao",label:"Reclamação",description:"Relate um incômodo ou problema que precisa de atenção."},
 {code:"denuncia",label:"Denúncia",description:"Informe uma possível irregularidade para apuração."},
 {code:"vistoria",label:"Solicitação de vistoria",description:"Solicite avaliação da situação pela unidade responsável."},
] as const;
export const FISCAL_CATEGORIES = [
 {code:"ruido",label:"Som alto e perturbação do sossego",hint:"Informe a origem do ruído, o local, os dias e horários de maior ocorrência. Não é necessário realizar medição por conta própria."},
 {code:"obras",label:"Obra ou construção possivelmente irregular",hint:"Indique o endereço da obra, o que está sendo executado e a situação observada. Anexe fotos, se possuir."},
 {code:"ocupacao",label:"Ocupação, parcelamento ou uso irregular do solo",hint:"Informe a localização da área e descreva a ocupação ou alteração observada."},
 {code:"comercio",label:"Comércio, atividade ou licença de funcionamento",hint:"Informe o nome ou tipo da atividade, endereço e qual situação precisa ser verificada."},
 {code:"residuos",label:"Descarte irregular de lixo, entulho ou resíduos",hint:"Informe o ponto do descarte, tipo de material e se a ocorrência é recorrente."},
 {code:"esgoto",label:"Esgoto, lançamento de efluentes ou poluição da água",hint:"Informe o local do lançamento, possível origem, curso d’água atingido e frequência observada."},
 {code:"vegetacao",label:"Corte de árvores, vegetação ou área protegida",hint:"Informe o ponto da ocorrência e o que foi observado, sem entrar em áreas privadas."},
 {code:"ar",label:"Fumaça, poeira, queima ou poluição do ar",hint:"Informe a origem aparente, local, frequência e período da ocorrência."},
 {code:"passeios",label:"Obstrução de passeio ou uso irregular de espaço público",hint:"Informe a rua, número ou referência e como a passagem ou uso do espaço está sendo afetado."},
 {code:"terrenos",label:"Terreno sem manutenção ou imóvel em situação irregular",hint:"Localize o terreno ou imóvel e descreva a situação observada."},
 {code:"publicidade",label:"Publicidade, placas ou anúncios em situação irregular",hint:"Indique o local, o tipo de anúncio e o problema observado."},
 {code:"outros",label:"Outra ocorrência de fiscalização",hint:"Explique objetivamente o que ocorreu, onde e quando. A unidade fará a triagem da competência."},
] as const;
export type FiscalNatureCode=(typeof FISCAL_NATURES)[number]["code"];
export type FiscalCategoryCode=(typeof FISCAL_CATEGORIES)[number]["code"];
export const fiscalNatureLabel=(value?:string|null)=>FISCAL_NATURES.find(item=>item.code===value)?.label??"Não classificada";
export const fiscalCategoryLabel=(value?:string|null)=>FISCAL_CATEGORIES.find(item=>item.code===value)?.label??"Sem classificação";
export const fiscalCategoryHint=(value?:string|null)=>FISCAL_CATEGORIES.find(item=>item.code===value)?.hint??"Escolha o assunto que melhor descreve a ocorrência.";
export const validFiscalClassification=(nature?:string|null,category?:string|null)=>FISCAL_NATURES.some(x=>x.code===nature)&&FISCAL_CATEGORIES.some(x=>x.code===category);
export const fiscalClassificationLabel=(nature?:string|null,category?:string|null)=>validFiscalClassification(nature,category)?fiscalNatureLabel(nature)+" · "+fiscalCategoryLabel(category):"Sem classificação";
