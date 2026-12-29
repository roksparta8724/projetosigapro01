export const externalTabs = [
  { value: "controle", label: "Processos", helper: "Seus processos protocolados", route: "/externo/controle" },
  { value: "viabilidade", label: "Consulta prévia", helper: "Parâmetros do imóvel", route: "/externo/viabilidade" },
  { value: "protocolar", label: "Protocolar", helper: "Novo protocolo", route: "/externo/protocolar" },
  { value: "habite-se", label: "Habite-se", helper: "Novo protocolo independente", route: "/externo/habite-se" },
  { value: "numeracao", label: "Numeração predial", helper: "Solicitações administrativas", route: "/externo/servicos" },
  { value: "alvaras", label: "Alvarás e licenças", helper: "Eventos, comércio e autorizações", route: "/externo/alvaras" },
  { value: "habitacao", label: "Regularização fundiária", helper: "REURB e acompanhamento", route: "/externo/habitacao" },
  { value: "pagamentos", label: "Pagamentos", helper: "Guias e pendências", route: "/externo/pagamentos" },
  { value: "historico", label: "Histórico", helper: "Movimentações", route: "/externo/historico" },
  { value: "mensagens", label: "Mensagens", helper: "Proprietários vinculados", route: "/externo/mensagens" },
  { value: "visao", label: "Resumo", helper: "Visão geral da conta", route: "/externo" },
];

export function getExternalTabByPath(pathname: string) {
  return (
    [...externalTabs]
      .sort((a, b) => b.route.length - a.route.length)
      .find((tab) => pathname === tab.route || pathname.startsWith(`${tab.route}/`)) ??
    externalTabs[0]
  );
}
