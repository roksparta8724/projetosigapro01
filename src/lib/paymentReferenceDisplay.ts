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
