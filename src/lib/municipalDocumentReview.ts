export function licenseDateToday(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(now);
}

export function validityError(value: string, end?: string | null, today = licenseDateToday()) {
  if (end && end < today) return "O período autorizado já terminou. Confira a decisão antes de emitir.";
  if (!value) return "";
  if (value < today) return "A validade deve ser hoje ou uma data futura.";
  if (end && value > end) return "A validade não pode ultrapassar " + end.split("-").reverse().join("/") + ".";
  return "";
}

export function documentMatches(query: string, filename: string, label: string) {
  const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const text = fold(filename + " " + label);
  return fold(query.trim()).split(/\s+/).every(word => text.includes(word));
}
