import {beginActionFeedback} from "@/lib/actionFeedback";
import {useState} from "react";
import {InstitutionalSignatureFields} from "./InstitutionalSignatureFields";
import {databaseClient as db} from "@/integrations/backend/databaseClient";
import {Button} from "@/components/ui/button";
type Attachment={id:string;filename:string;document_kind:string;size_bytes:number;sha256:string};
export function CrfSignature({m,id,files,note,ready,disabled,download,run,refresh}:{
  m:string;id:string;files:Attachment[];note:string;ready:boolean;disabled:boolean;
  download:(doc:Attachment,save?:boolean)=>void;
  run:(task:()=>Promise<void>)=>Promise<void>;refresh:()=>Promise<void>;
}) {
  const [selection,select]=useState(files.length===1?files[0].id:"");
  const [external,setExternal]=useState(false);
  const [password,setPassword]=useState("");
  const [consent,setConsent]=useState(false);
  const file=files.find(x=>x.id===selection);
  function reset(){setConsent(false);setPassword("");}
  async function sign(){
    if(!ready||!file||disabled||!consent||!password)return;
    const feedback=beginActionFeedback(external?"Publicando CRF assinada…":"Confirmando assinatura e emissão da CRF…");
    let registered=false;
    try{
    reset();
    const session=(await db?.auth?.getSession?.())?.data?.session;
    const token=session?.access_token||session?.accessToken||session?.token;
    if(!token)throw Error("Sessão expirada.");
    const response=await fetch("/api/e-sign-artifact?action=municipal-reurb-crf",{
      method:"POST",cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
      body:JSON.stringify({municipalityId:m,documentId:id,attachmentId:file.id,documentHash:file.sha256,
        signatureMode:external?"external":"institutional",note,password,consent:true})
    }).catch(()=>null);
    const result=await response?.json().catch(()=>null);
    if(!response?.ok||result?.ok!==true){
      if(!response||response.status>=500||response.status===409||!result)await refresh();
      throw Error(result?.error||"Confira o histórico antes de repetir a operação.");
    }
    registered=true;
    await refresh();
    feedback.success(external?"Publicação da CRF confirmada":"Assinatura e emissão da CRF confirmadas");
    }catch(e){if(registered)feedback.warning("Registro confirmado","Atualize o expediente antes de repetir a operação.");else feedback.error("CRF não confirmada");throw e;}finally{feedback.dismiss();}
  }
  return <fieldset disabled={disabled} className="grid min-w-0 w-full gap-3 rounded-lg border border-border p-4 text-sm">
    <legend className="px-1 font-semibold">Assinatura da CRF</legend>
    <label className="grid gap-1">Modalidade
      <select value={external?"external":"institutional"} onChange={e=>{reset();setExternal(e.target.value==="external");}}>
        <option value="institutional">Assinar com senha institucional</option>
        <option value="external">Publicar PDF assinado externamente</option>
      </select>
    </label>
    <p>{external?"Baixe o PDF, assine fora do sistema e anexe a versão assinada como CRF. A senha confirma a publicação. O SIGAPRO não valida a assinatura externa.":"Anexe a CRF em PDF e confira a versão abaixo. Sua assinatura eletrônica ficará vinculada a esse arquivo, com comprovante separado."}</p>
    {files.length>0&&<label className="grid min-w-0 gap-1">Arquivo definitivo
      <select className="w-full min-w-0" value={selection} onChange={e=>{reset();select(e.target.value);}}>
        <option value="">Escolha a versão</option>
        {files.map(x=><option key={x.id} value={x.id}>{x.filename} · {x.sha256.slice(0,12)}</option>)}
      </select>
    </label>}
    {file&&<>
      <small className="break-all">SHA-256 · {file.sha256}</small>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={()=>download(file)}>Conferir PDF</Button>
        <Button type="button" variant="outline" onClick={()=>download(file,true)}>Baixar PDF</Button>
      </div>
      {!ready&&<p>Confira os documentos obrigatórios e preencha o fundamento antes de confirmar.</p>}
      <InstitutionalSignatureFields password={password} consent={consent} disabled={disabled||!ready} setPassword={setPassword} setConsent={setConsent} statement={external?"Conferi a assinatura externa e autorizo a publicação deste PDF.":"Conferi o PDF e assino eletronicamente esta CRF."}/>
      <Button type="button" disabled={!ready||!consent||!password} onClick={()=>void run(sign)}>{external?"Registrar CRF oficial assinada":"Assinar e emitir CRF"}</Button>
    </>}
  </fieldset>;
}
