import {commercialSolutions} from "./commercialSolutions";
const featureRoutes:Record<string,string>={
 "Projetos e protocolos":"aprovacao-de-projetos","Análise urbanística":"legislacao-urbanistica","Alvarás e habite-se":"habite-se","Comunicações oficiais":"comunicacoes-oficiais","Financeiro municipal":"financeiro","Governança e organograma":"administracao-municipal","Serviços e fiscalização":"servicos-e-fiscalizacao","Gestão documental":"gestao-documental","Legislação e zoneamento":"legislacao-urbanistica","Indicadores de gestão":"administracao-municipal","Identidade institucional":"administracao-municipal","Assinaturas e integrações":"gestao-documental"
};
export function commercialSolutionForFeature(title:string){const slug=featureRoutes[title];return slug&&commercialSolutions.some(solution=>solution.slug===slug)?"/solucoes/"+slug:"/solucoes";}
