// The URL carries only navigation identifiers. Every document is re-read through
// the authenticated municipal RPC; no credentials, body, attachments or access
// decisions are persisted in browser storage.
export const communicationBoxes=["all","in","out","draft","sign","archive"] as const;
export type CommunicationBox=typeof communicationBoxes[number];
export type CommunicationKind="memorando"|"oficio"|"despacho";
export function communicationId(value:string|null|undefined):string|null{return value&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value.toLowerCase():null;}
export function readCommunicationRoute(params:URLSearchParams){
 const documentId=communicationId(params.get("documento"));
 const rawKind=params.get("novo");
 const kind:CommunicationKind|null=!documentId&&(rawKind==="memorando"||rawKind==="oficio"||rawKind==="despacho")?rawKind:null;
 const rawBox=params.get("caixa");
 const box:CommunicationBox=communicationBoxes.includes(rawBox as CommunicationBox)?rawBox as CommunicationBox:"all";
 const rawPage=Number(params.get("pagina")??"1");
 const offset=Number.isSafeInteger(rawPage)&&rawPage>=1&&rawPage<=100000?30*(rawPage-1):0;
 return {documentId,kind,parentId:kind?communicationId(params.get("vinculo")):null,municipalityId:documentId?communicationId(params.get("municipio")):null,box,offset};
}
export function communicationRoute(params:URLSearchParams,change:{documentId?:string|null;kind?:CommunicationKind|null;parentId?:string|null;municipalityId?:string|null;box?:string;offset?:number}){
 const next=new URLSearchParams(params);
 if("documentId" in change||"kind" in change){
  for(const key of ["documento","novo","vinculo","municipio"])next.delete(key);
  const id=communicationId(change.documentId);
  if(id){next.set("documento",id);const m=communicationId(change.municipalityId);if(m)next.set("municipio",m);}
  else if(change.kind){next.set("novo",change.kind);const parent=communicationId(change.parentId);if(parent)next.set("vinculo",parent);}
 }
 if(change.box!==undefined){if(communicationBoxes.includes(change.box as CommunicationBox)&&change.box!=="all")next.set("caixa",change.box);else next.delete("caixa");}
 if(change.offset!==undefined){const page=Math.max(1,Math.min(100000,Math.floor(change.offset/30)+1));if(page>1)next.set("pagina",String(page));else next.delete("pagina");}
 return next;
}

// Reading mode follows the canonical URL, including F5 and linked manifestations.
// Navigation preferences outside the expediente remain independent.
export function isCommunicationReadingRoute(pathname:string,search:string){
 if(pathname.replace(/\/+$/,"")!=="/prefeitura/comunicacoes")return false;
 const route=readCommunicationRoute(new URLSearchParams(search));
 return Boolean(route.documentId||route.parentId);
}
export function communicationSidebarExpanded(preferred:boolean,reading:boolean,readingExpanded:boolean){
 return reading?readingExpanded:preferred;
}
