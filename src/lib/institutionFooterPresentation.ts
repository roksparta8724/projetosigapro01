/** Presentation-only helpers for municipality footer. Never mutate official records. */
export function formatInstitutionPhone(raw: string): string {
  const value = raw.trim();
  if (!value || /não informado|nao informado|não cadastrado|nao cadastrado/i.test(value)) return value;
  const digits = value.replace(/\D/g, "");
  // Non-geographic numbers do not have a two-digit area code.
  if (/^(0800|0300|0500|0900)/.test(digits)) return value;
  const national = digits.startsWith("55") && (digits.length === 12 || digits.length === 13)
    ? digits.slice(2)
    : digits;
  if (national.length !== 10 && national.length !== 11) return value;
  const areaCode = national.slice(0, 2);
  const subscriber = national.slice(2);
  const formatted = subscriber.length === 9
    ? `${subscriber.slice(0, 5)}-${subscriber.slice(5)}`
    : `${subscriber.slice(0, 4)}-${subscriber.slice(4)}`;
  return `${digits.length > 11 ? "+55 " : ""}(${areaCode}) ${formatted}`;
}

function normalizePlace(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
}

/** Avoid printing Campo Limpo Paulista/SP a second time after the full address. */
export function shouldRepeatInstitutionLocality(address: string, city: string): boolean {
  if (!city.trim()) return false;
  return !normalizePlace(address).includes(normalizePlace(city));
}

export function hasInstitutionEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** Split only explicit address separators; preserve the registered address and avoid inventing a neighborhood. */
export function formatInstitutionAddress(address: string, city: string, state?: string): { street: string; locality: string } {
  const value = address.trim();
  const parts = value.split(/\s+[-–—]\s+|\r?\n/).map(part => part.trim()).filter(Boolean);
  const place = city.trim();
  const knownPlace = place && !/não informado|nao informado/i.test(place) ? place : "";
  const cityState = knownPlace ? knownPlace + (state?.trim() ? "/" + state.trim() : "") : "";
  if (parts.length < 2) {
    return {street: value, locality: shouldRepeatInstitutionLocality(value, knownPlace) ? cityState : ""};
  }
  const [street, ...remainder] = parts;
  const registeredLocality = remainder.join(" - ");
  const locality = shouldRepeatInstitutionLocality(registeredLocality, knownPlace) && cityState
    ? registeredLocality + " - " + cityState
    : registeredLocality;
  return {street, locality};
}

/** Keep official names intact; break long labels at a balanced phrase boundary.
 * The browser may wrap further on narrow devices instead of clipping text. */
export function splitInstitutionTitle(raw: string): string[] {
  const value = raw.trim().replace(/\s+/g, " ");
  if (!value) return [];
  const words = value.split(" ");
  if (value.length <= 44 || words.length < 4) return [value];
  const connectors = /^(?:de|da|do|das|dos|e|em|com|para|a|o|as|os)$/i;
  let best = 0;
  let bestScore = Infinity;
  for (let i = 2; i <= words.length - 2; i++) {
    const left = words.slice(0, i).join(" ");
    const right = words.slice(i).join(" ");
    if (connectors.test(words[i - 1]) || connectors.test(words[i])) continue;
    const imbalance = Math.abs(left.length - right.length);
    const punctuationBonus = /[,;:]$/.test(left) ? 12 : 0;
    const score = imbalance - punctuationBonus;
    if (score < bestScore) { best = i; bestScore = score; }
  }
  return best ? [words.slice(0, best).join(" "), words.slice(best).join(" ")] : [value];
}
