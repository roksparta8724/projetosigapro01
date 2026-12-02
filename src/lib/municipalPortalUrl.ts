const DOMAIN="sigapromunicipal.com.br";
const RESERVED=new Set(["www","app","admin","api","support","docs","mail","root","status","auth","comercial","vendas"]);
export function municipalPortalUrl(value:string):string|null{
 const input=value.trim().toLowerCase();
 const match=input.match(/^(?:https:\/\/)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.sigapromunicipal\.com\.br)?\/?$/);
 if(!match||RESERVED.has(match[1]))return null;
 return "https://"+match[1]+"."+DOMAIN+"/acesso";
}
