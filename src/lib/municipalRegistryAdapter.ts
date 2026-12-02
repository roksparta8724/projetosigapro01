import type {RegistryImportRow} from "./municipalRegistryImport";
export type ExternalRegistryRow=RegistryImportRow&{zoneCode?:string;usageType?:string;areaM2?:string;constructionStandard?:string;workType?:string;buildingType?:string};
export type RegistryDiagnostic={row:number;message:string};
const aliases={inscription:["inscricao","inscricao municipal","inscricao imobiliaria","iptu_code","codigo imovel","cadastro imobiliario","inscription"],address:["endereco","address","endereco completo"],registryCode:["matricula","registry_code","registryCode","matricula imovel"],lot:["lote","lot"],block:["quadra","block"],zoneCode:["zona","zoneamento","zone_code","zoneCode"],usageType:["uso","tipo uso","usage_type","usageType"],areaM2:["area_m2","area terreno","area total","areaM2"],constructionStandard:["padrao construtivo","construction_standard","constructionStandard"],workType:["tipo obra","work_type","workType"],buildingType:["tipo edificacao","building_type","buildingType"],street:["logradouro","rua","street"],number:["numero","number"],district:["bairro","district"],city:["municipio","cidade","city"],state:["uf","estado","state"],cep:["cep","postal_code"]};
const normalize=(x:string)=>x.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const known=new Set(Object.values(aliases).flat().map(normalize));
export function decodeRegistryFile(bytes:ArrayBuffer):string{try{return new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{return new TextDecoder("windows-1252").decode(bytes);}}
function csvRecords(text:string):Record<string,unknown>[]{
 const clean=text.replace(/^\uFEFF/,"");const first=clean.split(/\r?\n/,1)[0];const delimiter=first.includes(";")?";":first.includes("\t")?"\t":",";
 const rows:string[][]=[];let row:string[]=[],field="",quoted=false,closed=false;
 const push=()=>{row.push(field);field="";closed=false;};const line=()=>{push();if(row.some(x=>x.trim()))rows.push(row);row=[];};
 for(let i=0;i<clean.length;i++){const c=clean[i];if(quoted){if(c==='"'){if(clean[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}if(c==='"'&&!field&&!closed){quoted=true;continue;}if(c===delimiter){push();continue;}if(c==="\r"||c==="\n"){if(c==="\r"&&clean[i+1]==="\n")i++;line();continue;}if(closed||c==='"')throw Error("CSV com aspas inválidas.");field+=c;}
 if(quoted)throw Error("CSV com campo não encerrado.");if(field||row.length)line();
 const header=rows.shift()?.map(x=>x.trim())??[];if(!header.length||header.some(x=>!x)||new Set(header.map(normalize)).size!==header.length)throw Error("Cabeçalho ausente ou duplicado.");
 return rows.map(r=>r.length===header.length?Object.fromEntries(header.map((key,i)=>[key,r[i]])):{"__invalid_row":true});
}
function jsonRecords(text:string):unknown[]{let raw:unknown;try{raw=JSON.parse(text.replace(/^\uFEFF/,""));}catch{throw Error("JSON inválido.");}if(Array.isArray(raw))return raw;if(raw&&typeof raw==="object"){const x=raw as Record<string,unknown>;if(x.type==="FeatureCollection"&&Array.isArray(x.features))return x.features.map(f=>f&&typeof f==="object"&&f.type==="Feature"&&f.properties&&typeof f.properties==="object"?{...f.properties,...(f.geometry?{geometry:f.geometry}:{})}:null);for(const key of ["data","records","results","items"])if(Array.isArray(x[key]))return x[key] as unknown[];}throw Error("Use uma lista JSON, coleção GeoJSON ou envelope data/records/results/items.");}
export function adaptRegistryFile(text:string,format:"csv"|"json"):{rows:ExternalRegistryRow[];issues:RegistryDiagnostic[];unmapped:string[];total:number}{
 const records=format==="csv"?csvRecords(text):jsonRecords(text);if(!records.length||records.length>50000)throw Error("Use arquivos de 1 a 50.000 registros.");
 const rows:ExternalRegistryRow[]=[],issues:RegistryDiagnostic[]=[],unmapped=new Set<string>(),seen=new Map<string,number>(),duplicates=new Set<string>();
 records.forEach((raw,i)=>{try{
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||"__invalid_row" in raw)throw Error("Estrutura de registro inválida.");
 const fields=Object.entries(raw);for(const [key] of fields)if(!known.has(normalize(key)))unmapped.add(key);
 const get=(name:keyof typeof aliases,limit=100,numberAllowed=false)=>{const keys=new Set(aliases[name].map(normalize));const matched=fields.filter(([k,v])=>keys.has(normalize(k))&&v!==null&&v!==undefined&&v!=="");const values=matched.map(([,v])=>{if(typeof v==="string")return v.trim();if(numberAllowed&&typeof v==="number"&&Number.isFinite(v))return String(v);throw Error("Campo "+name+" deve ser texto para preservar o dado original.");});if(new Set(values).size>1)throw Error("Campos de origem conflitantes: "+name+".");const value=values[0]??"";if(value.length>limit)throw Error("Campo "+name+" excede o limite.");return value;};
 const inscription=get("inscription");const street=get("street",300);const number=get("number",30,true);const directAddress=get("address",500);const address=directAddress||(street?[ [street,number].filter(Boolean).join(", "),get("district"),[get("city"),get("state")].filter(Boolean).join("/"),get("cep")].filter(Boolean).join(" - "):"");
 if(inscription.length<2||address.length<5||address.length>500)throw Error("Inscrição ou endereço ausente/inválido.");
 const key=inscription.toLowerCase();if(seen.has(key)){if(!duplicates.has(key))issues.push({row:seen.get(key)!,message:"Inscrição repetida no arquivo; todos os registros desta inscrição foram separados."});duplicates.add(key);throw Error("Inscrição repetida no arquivo; conferir antes de importar.");}
 const area=get("areaM2",40,true).replace(",",".");if(area&&(!/^\d+(\.\d+)?$/.test(area)||!Number.isFinite(Number(area))||Number(area)>1000000000000))throw Error("Área em m² inválida.");
 const row={inscription,address,registryCode:get("registryCode"),lot:get("lot"),block:get("block"),zoneCode:get("zoneCode"),usageType:get("usageType"),areaM2:area,constructionStandard:get("constructionStandard"),workType:get("workType"),buildingType:get("buildingType")};
 seen.set(key,i+1);rows.push(row);
 }catch(e){issues.push({row:i+1,message:e instanceof Error?e.message:"Registro inválido."});}});
 return {rows:rows.filter(row=>!duplicates.has(row.inscription.toLowerCase())),issues:issues.sort((a,b)=>a.row-b.row),unmapped:[...unmapped].sort(),total:records.length};
}
