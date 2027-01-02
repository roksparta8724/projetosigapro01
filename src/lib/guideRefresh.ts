/** A falha de leitura da lista não desfaz a operação bancária já confirmada. */
export async function refreshAfterBankConfirmation(
  refresh: () => Promise<unknown>,
  confirmedMessage: string,
): Promise<string> {
  try {
    await refresh();
    return confirmedMessage;
  } catch {
    return confirmedMessage + " Não foi possível atualizar a lista. Atualize a página sem emitir outra cobrança.";
  }
}
