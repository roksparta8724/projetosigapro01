import {backendClient} from "@/integrations/backend/databaseClient";
export const fiscalAttachmentAccept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
export type FiscalAttachment={id:string;filename:string;content_type:string;size_bytes:number;sha256:string;created_at:string;actor:string};
export function validateFiscalFiles(files:File[],existing:number){
 if(existing+files.length>20)return "Limite de 20 anexos por protocolo.";
 for(const file of files){if(!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)||file.size<1||file.size>3000000||file.name.length>180)return "Selecione fotos JPEG, PNG, WebP ou PDFs de até 3 MB por arquivo.";}
 return "";
}
export async function transferFiscalAttachment(municipalityId:string,caseId:string,operation:"upload"|"read",fileOrId:File|string){
 const result=await backendClient?.auth?.getSession?.();const session=result?.data?.session as {access_token?:string;accessToken?:string;token?:string}|null|undefined;
 const token=session?.access_token||session?.accessToken||session?.token;if(!token)throw Error("Sessão expirada.");
 let extra:Record<string,unknown>;
 if(operation==="upload"&&typeof fileOrId!=="string"){const problem=validateFiscalFiles([fileOrId],0);if(problem)throw Error(problem);const bytes=new Uint8Array(await fileOrId.arrayBuffer());let raw="";for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));extra={filename:fileOrId.name,base64:btoa(raw)};}else if(operation==="read"&&typeof fileOrId==="string")extra={attachmentId:fileOrId};else throw Error("Operação inválida.");
 const response=await fetch("/api/r2?action=citizen-fiscal",{method:"POST",signal:AbortSignal.timeout(60000),cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({municipalityId,caseId,operation,...extra})});
 if(!response.ok){const e=await response.json().catch(()=>null);throw Error(e?.error||"Anexo indisponível.");}
 return operation==="read"?response.blob():response.json();
}
