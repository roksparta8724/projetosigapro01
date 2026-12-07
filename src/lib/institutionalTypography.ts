// Presentation only: never mutate registered names, protocol identifiers, routes or permissions.
const minorWords=new Set(["a","as","o","os","de","da","das","do","dos","e","em","no","na","nos","nas","por","para","com","ao","aos","à","às"]);
export function institutionalMenuLabel(label:string):string{
 let first=true;
 return label.replace(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*/gu,word=>{
  const initial=first;first=false;
  if(word===word.toLocaleUpperCase("pt-BR")&&word.length>1)return word;
  const lower=word.toLocaleLowerCase("pt-BR");
  if(!initial&&minorWords.has(lower))return lower;
  return lower.charAt(0).toLocaleUpperCase("pt-BR")+lower.slice(1);
 });
}
export const SIGAPRO_INSTITUTIONAL_NAME="SISTEMA INTEGRADO DE GESTÃO E APROVAÇÃO DE PROJETOS";
