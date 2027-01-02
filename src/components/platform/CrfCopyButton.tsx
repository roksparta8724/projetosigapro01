import {useRef,useState} from "react";
import {Download} from "lucide-react";
import {Button} from "@/components/ui/button";
import {databaseClient as db} from "@/integrations/backend/databaseClient";

type Props={m:string;id:string;receiptId:string;protocol:string;disabled:boolean};
export function CrfCopyButton({m,id,receiptId,protocol,disabled}:Props){
 const lock=useRef(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 async function download(){
  if(lock.current||disabled)return;
  lock.current=true;setBusy(true);setError("");
  try{
   const session=(await db?.auth?.getSession?.())?.data?.session;
   const token=session?.access_token||session?.accessToken||session?.token;
   if(!token){setError("Entre novamente para baixar a CRF.");return;}
   const response=await fetch("/api/e-sign-artifact?action=municipal-reurb-copy",{
    method:"POST",cache:"no-store",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({municipalityId:m,documentId:id,receiptId})
   });
   if(!response.ok||!response.headers.get("Content-Type")?.startsWith("application/pdf")){
    const result=await response.json().catch(()=>null);
    setError(result?.error||"Via assinada indisponível. Confira o acesso ao processo.");return;
   }
   const bytes=await response.arrayBuffer();
   const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
   if(digest!==response.headers.get("X-Sigapro-SHA256")||new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")throw Error();
   const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
   const link=document.createElement("a");link.href=url;link.download="CRF-"+protocol.replace(/[^A-Za-z0-9_-]/g,"-")+"-assinada.pdf";
   link.click();window.setTimeout(()=>URL.revokeObjectURL(url),60000);
  } catch {setError("Download não confirmado. Tente novamente ou consulte o original e o comprovante.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className="my-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
  <div><strong>CRF assinada</strong><p className="text-sm text-muted-foreground">Documento e folha de assinatura com QR Code no mesmo PDF.</p></div>
  <Button type="button" disabled={busy||disabled} onClick={()=>void download()}><Download size={16}/>{busy?"Gerando via…":"Baixar CRF assinada"}</Button>
  {error&&<p className="w-full text-sm" role="alert">{error}</p>}
 </div>;
}
