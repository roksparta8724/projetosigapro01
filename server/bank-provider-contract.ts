/** Provider money must be explicitly returned, not substituted from a local guide. */
export function exactProviderCents(value:unknown):number|null{
 const text=typeof value==="string"||typeof value==="number"?String(value):"";
 if(!/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(text))return null;
 const [major,minor=""]=text.split(".");
 const cents=Number(major)*100+Number(minor.padEnd(2,"0"));
 return Number.isSafeInteger(cents)&&cents>0?cents:null;
}
export function isProviderId(value:unknown):value is string{
 return typeof value==="string"&&/^[A-Za-z0-9_-]{6,100}$/.test(value);
}

/** Shared capability interpretation for setup, health and read-only evidence.
 * Explicitly inactive methods must not authorize an issuance. The provider may
 * omit status for a legacy method; never interpret an unrelated ID as PIX. */
export function parseMercadoPagoMethods(payload:unknown){
 if(!Array.isArray(payload))throw Error("O provedor retornou um formato de resposta inválido.");
 const methods=payload.flatMap(row=>{
  if(!row||typeof row!=="object")return [];
  const r=row as Record<string,unknown>;
  if(typeof r.id!=="string"||!r.id.trim())return [];
  if(r.status!=null&&(typeof r.status!=="string"||r.status.trim().toLowerCase()!=="active"))return [];
  const id=r.id.trim();
  return [{id,name:typeof r.name==="string"?r.name:id,type:typeof r.payment_type_id==="string"?r.payment_type_id:""}];
 });
 const boletoAvailable=methods.some(m=>m.id.toLowerCase()==="boleto"||(m.type.toLowerCase()==="ticket"&&(/boleto/i.test(m.name)||m.id.toLowerCase()==="bolbradesco")));
 const pixAvailable=methods.some(m=>m.id.toLowerCase()==="pix"&&(!m.type||m.type.toLowerCase()==="bank_transfer"));
 return {methods,boletoAvailable,pixAvailable};
}
