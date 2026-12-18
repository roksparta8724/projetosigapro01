export type CommunicationUnitSnapshot={kind:"origin"|"destination"|"cc"|"forward";code?:string|null;organogram?:string|null;source?:string|null};
export const communicationUnitRoles={origin:"Origem",destination:"Destino",cc:"Cópia (CC)",forward:"Encaminhamento"} as const;
export function communicationUnits(snapshots:CommunicationUnitSnapshot[]){
 const rows=new Map<string,{key:string;code:string;label:string;roles:CommunicationUnitSnapshot["kind"][]}>();
 for(const s of snapshots){
  if(!s||!(s.kind in communicationUnitRoles)||s.source==="unlinked")continue;
  const code=s.code?.trim()||"",path=s.organogram?.trim()||"";
  if((!code&&!path)||/^lotação a regularizar/i.test(path))continue;
  const label=path||code,key=(path||code).normalize("NFC").toLocaleLowerCase("pt-BR");
  const current=rows.get(key);
  if(current){if(!current.roles.includes(s.kind))current.roles.push(s.kind);}
  else rows.set(key,{key,code,label,roles:[s.kind]});
 }
 return [...rows.values()];
}
export function recordedCommunicationUnits(origin?:{code?:string;organogram?:string},destination?:{code?:string;organogram?:string}):CommunicationUnitSnapshot[]{
 return [{kind:"origin",code:origin?.code,organogram:origin?.organogram},{kind:"destination",code:destination?.code,organogram:destination?.organogram}];
}
