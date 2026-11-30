import {validateMunicipalPdfBatch} from "./municipalServiceQueue";
import type {PendingPdf,StoredPdf} from "@/pages/saas/MunicipalDraftDocuments";
export async function sendMunicipalDraftFiles(pending:readonly PendingPdf[],stored:readonly StoredPdf[],upload:(item:PendingPdf)=>Promise<unknown>,confirmed:(item:PendingPdf)=>void,hash=async(file:File)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("")){
 const remaining:PendingPdf[]=[];
 const existing=new Set(stored.filter(p=>p.sha256).map(p=>p.document_kind+"|"+p.sha256));
 const groups=new Map<string,PendingPdf[]>();
 for(const item of pending){const key=item.kind+"|"+await hash(item.file);const group=groups.get(key);if(group)group.push(item);else{groups.set(key,[item]);if(!existing.has(key))remaining.push(item);}}
 const problem=validateMunicipalPdfBatch(remaining.map(p=>p.file),stored.length);if(problem)throw Error(problem);
 // The server revalidates registered bytes. Only then remove the whole duplicate group.
 for(const group of groups.values()){await upload(group[0]);for(const item of group)confirmed(item);}
}
