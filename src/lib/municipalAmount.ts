export function parseMunicipalAmount(text: string, max = 100000000) {
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(text.trim()))
    throw Error("Use um valor não negativo com até duas casas decimais.");
  const n = Number(text.replace(",", "."));
  if (n > max)
    throw Error(
      max === 100
        ? "A alíquota não pode ultrapassar 100%."
        : "Valor acima do limite permitido.",
    );
  return n;
}
