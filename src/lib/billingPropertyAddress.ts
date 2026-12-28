/** The property is NOT automatically the owner's correspondence address.
 * Offer it only with the owner's explicit confirmation, and look up the CEP
 * using just the public street/city; never send the number or payer identity. */
export function parsePropertyStreet(value:string|undefined){
 const match=(value||"").trim().match(/^(.+?),?\s*,\s*(\d+[A-Za-z]?|S\/?N)(?:\s*(?:,|\s+-\s+).*)?$/i);
 if(!match||match[1].trim().length<3||match[1].length>100)return null;
 return {street:match[1].trim().replace(/,$/,""),number:match[2].toUpperCase()};
}
export type BillingStreetResult={zip_code:string;street_name:string;neighborhood:string;city:string;state:string};
const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\b(r|av|avda|trav)\.?\s+/g,v=>v.trim().startsWith("av")?"avenida ":v.trim().startsWith("trav")?"travessa ":"rua ").replace(/[^a-z0-9]/g,"");
export async function findPropertyStreetCep(street:string,city:string,state:string):Promise<BillingStreetResult[]>{
 if(!/^[A-Z]{2}$/.test(state)||street.length<3||city.length<3)return [];
 const url="https://viacep.com.br/ws/"+state+"/"+encodeURIComponent(city)+"/"+encodeURIComponent(street)+"/json/";
 const response=await fetch(url,{headers:{Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error("Consulta de endereço indisponível.");
 const payload:unknown=await response.json();
 if(!Array.isArray(payload))return [];
 const valid=payload.flatMap((item)=>{
  if(!item||typeof item!=="object")return [];
  const r=item as Record<string,unknown>;
  const read=(k:string)=>typeof r[k]==="string"?String(r[k]).trim():"";
  const zip_code=read("cep"),street_name=read("logradouro"),neighborhood=read("bairro"),locality=read("localidade"),uf=read("uf");
  if(!/^\d{5}-?\d{3}$/.test(zip_code)||!neighborhood||uf!==state||normalize(locality)!==normalize(city)||normalize(street_name)!==normalize(street))return [];
  return [{zip_code,street_name,neighborhood,city:locality,state:uf}];
 });
 return [...new Map(valid.map(v=>[v.zip_code,v])).values()].slice(0,20);
}
