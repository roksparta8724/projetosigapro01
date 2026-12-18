export type RegistryImportRow={inscription:string;address:string;registryCode:string;lot:string;block:string};
// RFC-style quoted fields, escaped quotes and CRLF. Require explicit canonical headers.
export function parseMunicipalRegistryCsv(text:string):RegistryImportRow[]{
 const clean=text.replace(/^\uFEFF/,"");const first=clean.split(/\r?\n/,1)[0];const delimiter=first.includes(";")?";":",";const rows:string[][]=[];let row:string[]=[],field="",quoted=false,closed=false;
 const push=()=>{row.push(field);field="";closed=false;};const line=()=>{push();if(row.some(x=>x.trim()))rows.push(row);row=[];};
 for(let i=0;i<clean.length;i++){const c=clean[i];if(quoted){if(c==='"'){if(clean[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}if(c==='"'&&!field&&!closed){quoted=true;continue;}if(c===delimiter){push();continue;}if(c==="\r"||c==="\n"){if(c==="\r"&&clean[i+1]==="\n")i++;line();continue;}if(closed||c==='"')throw Error("CSV com aspas inválidas.");field+=c;}
 if(quoted)throw Error("CSV com campo não encerrado.");if(field||row.length)line();
 const header=rows.shift()?.map(x=>x.trim().toLowerCase())??[];const fields=["inscricao","endereco","matricula","lote","quadra"];if(header.length!==5||fields.some((x,i)=>header[i]!==x))throw Error("Use o cabeçalho: inscricao;endereco;matricula;lote;quadra.");
 if(!rows.length||rows.length>50000)throw Error("Importe de 1 a 50.000 inscrições por arquivo.");
 const seen=new Set<string>();return rows.map((r,i)=>{const [inscription,address,registryCode,lot,block]=r.map(x=>x.trim());if(r.length!==5||!inscription||inscription.length<2||inscription.length>100||!address||address.length<5||address.length>500||[registryCode,lot,block].some(x=>x.length>100))throw Error("Confira os dados da linha "+(i+2)+".");const key=inscription.toLowerCase();if(seen.has(key))throw Error("Inscrição duplicada no arquivo, linha "+(i+2)+".");seen.add(key);return {inscription,address,registryCode,lot,block};});
}

/** Canonical JSON export from a municipal provider; numeric identifiers are rejected to preserve leading zeros. */
export function parseMunicipalRegistryJson(text:string):RegistryImportRow[]{
 let raw:unknown;try{raw=JSON.parse(text.replace(/^\uFEFF/,""));}catch{throw Error("JSON inválido.");}
 if(!Array.isArray(raw)||raw.length<1||raw.length>50000)throw Error("Use uma lista JSON de 1 a 50.000 inscrições.");
 const seen=new Set<string>();return raw.map((item:unknown,i:number)=>{if(!item||typeof item!=="object"||Array.isArray(item))throw Error("Registro inválido na posição "+(i+1)+".");const row=item as Record<string,unknown>;const fields=["inscricao","endereco","matricula","lote","quadra"] as const;const values=fields.map((key,n)=>{const v=row[key];if(n>1&&(v===null||v===undefined))return "";if(typeof v!=="string")throw Error("Use texto no campo "+key+" do registro "+(i+1)+".");return v.trim();});const [inscription,address,registryCode,lot,block]=values;if(inscription.length<2||inscription.length>100||address.length<5||address.length>500||[registryCode,lot,block].some(v=>v.length>100))throw Error("Confira os dados do registro "+(i+1)+".");const key=inscription.toLowerCase();if(seen.has(key))throw Error("Inscrição duplicada no arquivo, registro "+(i+1)+".");seen.add(key);return {inscription,address,registryCode,lot,block};});
}
