const DOMAIN="sigapromunicipal.com.br";
const RESERVED=new Set(["www","app","admin","api","support","docs","mail","root","status","auth","comercial","vendas"]);
export function municipalPortalUrl(value:string):string|null{
 const input=value.trim().toLowerCase();
 const bare=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
 const official=input.match(/^(?:https:\/\/)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.sigapromunicipal\.com\.br(?:\/acesso)?\/?$/);
 const slug=bare.test(input)?input:official?.[1];
 if(!slug||RESERVED.has(slug))return null;
 return "https://"+slug+"."+DOMAIN+"/acesso";
}
