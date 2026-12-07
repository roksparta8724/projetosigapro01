/** Decimal SI units: storage is measured in bytes, not binary MiB/GiB. */
export function formatMunicipalStorageBytes(value:number):string {
  if (!Number.isFinite(value) || value < 0) return "Não informado";
  const units = ["bytes", "KB", "MB", "GB", "TB", "PB"] as const;
  let index = 0;
  let amount = value;
  while (amount >= 1000 && index < units.length - 1) {
    amount /= 1000;
    index++;
  }
  if (index < units.length - 1 && Math.round(amount * 100) / 100 >= 1000) {
    amount /= 1000;
    index++;
  }
  return new Intl.NumberFormat("pt-BR", {minimumFractionDigits:index >= 2 ? 2 : 0, maximumFractionDigits:index === 0 ? 0 : 2}).format(amount) + " " + units[index];
}
