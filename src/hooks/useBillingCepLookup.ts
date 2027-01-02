import {useRef,useState} from "react";
import {lookupCepAddress,type CepAddressLookupResult} from "@/lib/cep";

/** Only the explicitly entered CEP is sent to the existing public CEP
 * directory; the caller must re-check document and CEP before merging. */
export function useBillingCepLookup() {
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const request=useRef(0);
  async function lookup(cep:string,apply:(address:CepAddressLookupResult)=>void) {
    const id=++request.current;
    setMessage("");
    if(cep.replace(/\D/g,"").length!==8){setBusy(false);setMessage("Informe os 8 dígitos do CEP.");return;}
    setBusy(true);
    try {
      const result=await lookupCepAddress(cep);
      if(id!==request.current)return;
      if(result){apply(result);setMessage("Confira o endereço e informe o número.");}
      else setMessage("CEP não localizado. Preencha o endereço manualmente.");
    }catch{
      if(id===request.current)setMessage("Consulta de CEP indisponível. Preencha o endereço manualmente.");
    }finally{if(id===request.current)setBusy(false);}
  }
  function reset(){request.current++;setBusy(false);setMessage("");}
  return {lookup,busy,message,reset};
}
