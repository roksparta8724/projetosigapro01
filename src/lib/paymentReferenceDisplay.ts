/** Presentation only: legacy references stay immutable in URLs, bank
 * external_reference and database. Never present a draft as an official number. */
export function formatPreProtocolReference(raw: string, display?: string): string {
  if (display && /^\d{5,}\/\d{4}$/.test(display)) return display;
  const match = raw.match(/^PRE-(?:PM-)?(\d{4})(?:\d{4})?-([A-Z0-9]+)$/i);
  return match ? `${match[2].toUpperCase()}/${match[1]}` : raw;
}
export function formatPendingGuideReference(raw: string, display?: string): string {
  if (display && /^\d{5,}\/\d{4}$/.test(display)) return "DAM "+display;
  if (!/^DAM-PRE-/i.test(raw)) return raw;
  const reference = formatPreProtocolReference(raw.replace(/^DAM-/i, ""));
  return reference.startsWith("PRE-") ? raw : `DAM ${reference}`;
}

/** Only links returned by the verified provider and stored against a live
 * guide are eligible. No guessed URLs, test tickets or third-party redirects. */
export function officialBankTicketUrl(value: string|undefined): string|null {
  if(!value)return null;
  try {
    const url=new URL(value);
    if(url.protocol!=="https:"||url.username||url.password||url.port||
       !["mercadopago.com.br","www.mercadopago.com.br","mercadopago.com","www.mercadopago.com","mercadopago.com.ar","www.mercadopago.com.ar"].includes(url.hostname)||
       !/^\/payments\/[A-Za-z0-9_-]+\/ticket\/?$/.test(url.pathname))return null;
    return url.href;
  }catch{return null;}
}

/** Compare civil dates in São Paulo (a DAM is valid through its due day). */
export function isGuideOverdue(dueDate:string|undefined,now=new Date()):boolean {
  if(!dueDate)return false;
  const br=dueDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const iso=br ? `${br[3]}-${br[2]}-${br[1]}` : dueDate.slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))return false;
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const get=(type:string)=>parts.find(part=>part.type===type)?.value;
  return iso < `${get("year")}-${get("month")}-${get("day")}`;
}
