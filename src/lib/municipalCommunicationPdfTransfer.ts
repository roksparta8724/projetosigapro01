/** Authenticated communication PDF contract. This route is independent of the
 * service/license module selector. Do not infer or send a module identifier.
 */
const attachmentIdPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function transferMunicipalCommunicationPdfWithToken(token:string,municipalityId:string,documentId:string,operation:"upload"|"read",fileOrId:File|string){
 if(!token)throw Error("Sessão expirada.");
 if((operation==="upload"&&typeof fileOrId==="string")||(operation==="read"&&typeof fileOrId!=="string"))throw Error("Documento inválido para a operação.");
 let extra:Record<string,unknown>;
 if(operation==="upload"&&typeof fileOrId!=="string"){
  if(fileOrId.size<6||fileOrId.size>3000000||!fileOrId.name.toLowerCase().endsWith(".pdf"))throw Error("Selecione um PDF de até 3 MB.");
  const bytes=new Uint8Array(await fileOrId.arrayBuffer());let raw="";
  for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
  extra={filename:fileOrId.name,base64:btoa(raw)};
 }else extra={attachmentId:fileOrId};
 const response=await fetch("/api/r2?action=communication-pdf",{method:"POST",signal:AbortSignal.timeout(60000),cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({municipalityId,documentId,operation,...extra})});
 if(!response.ok){const e=await response.json().catch(()=>null);throw Error(e?.error||"Não foi possível acessar o PDF.");}
 if(operation==="upload"){
  const confirmation=await response.json().catch(()=>null);
  if(confirmation?.ok!==true||typeof confirmation.id!=="string"||!attachmentIdPattern.test(confirmation.id))throw Error("Envio não confirmado. Consulte os anexos antes de repetir.");
  return confirmation;
 }
 const contentType=response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
 if(contentType!=="application/pdf")throw Error("O servidor não retornou o PDF original.");
 const blob=await response.blob();
 if(blob.size<6||blob.size>3000000)throw Error("PDF original inválido.");
 const [head,tail]=await Promise.all([blob.slice(0,5).text(),blob.slice(Math.max(0,blob.size-2048)).text()]);
 if(head!=="%PDF-"||!tail.includes("%%EOF"))throw Error("PDF original inválido ou incompleto.");
 return blob;
}
