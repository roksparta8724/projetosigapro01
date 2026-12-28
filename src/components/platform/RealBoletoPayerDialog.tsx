import {useEffect,useRef,useState,type FormEvent} from "react";
import {Loader2,CheckCircle2,Pencil,Search} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {
  Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle,
} from "@/components/ui/dialog";
import {formatCep,lookupCepAddress} from "@/lib/cep";
import {useBillingCepLookup} from "@/hooks/useBillingCepLookup";
import {parsePropertyStreet,findPropertyStreetCep,type BillingStreetResult} from "@/lib/billingPropertyAddress";
import {formatPendingGuideReference} from "@/lib/paymentReferenceDisplay";
import type {BoletoPayerForm} from "@/lib/mercadoPagoGuide";

const blank: BoletoPayerForm = {
  email:"",street_name:"",street_number:"",zip_code:"",
  neighborhood:"",city:"",state:"",
};
type Field=keyof BoletoPayerForm;
const fields: Array<{key:Field,label:string,placeholder:string,autocomplete?:string}> = [
  {key:"email",label:"E-mail do pagador",placeholder:"contato@exemplo.com",autocomplete:"email"},
  {key:"zip_code",label:"CEP",placeholder:"00000-000",autocomplete:"postal-code"},
  {key:"street_name",label:"Rua ou avenida",placeholder:"Endereço do pagador",autocomplete:"address-line1"},
  {key:"street_number",label:"Número",placeholder:"S/N"},
  {key:"neighborhood",label:"Bairro",placeholder:"Bairro"},
  {key:"city",label:"Cidade",placeholder:"Município",autocomplete:"address-level2"},
  {key:"state",label:"UF",placeholder:"SP",autocomplete:"address-level1"},
];
function validField(key:Field,value:string|undefined){
  const v=(value||"").trim();
  if(!v)return false;
  if(key==="email")return v.length<=120&&/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  if(key==="zip_code")return /^\d{8}$/.test(v.replace(/\D/g,""));
  if(key==="state")return /^[A-Z]{2}$/.test(v.toUpperCase());
  if(key==="street_name")return v.length<=100;
  if(key==="street_number")return v.length<=10;
  if(key==="neighborhood")return v.length<=55;
  if(key==="city")return v.length<=40;
  return true;
}
export function RealBoletoPayerDialog(props:{
  open:boolean;
  onOpenChange:(open:boolean)=>void;
  guideCode:string;
  displayNumber?:string;
  amount?:number;
  method?: "boleto" | "pix";
  payerName:string;
  busy:boolean;
  onConfirm:(fields:BoletoPayerForm)=>Promise<void>;
  error?:string;
  initialValues?:Partial<BoletoPayerForm>;
  loading?:boolean;
  loadError?:string;
  onRetry?:()=>void;
  onReview?:()=>void;
  propertyAddress?:string;
  municipalityCity?:string;
  municipalityState?:string;
}){
  const [form,setForm]=useState<BoletoPayerForm>(blank);
  const [editing,setEditing]=useState(false);
  const submitting=useRef(false);
  const [streetBusy,setStreetBusy]=useState(false);
  const [streetChoices,setStreetChoices]=useState<BillingStreetResult[]>([]);
  const [streetMessage,setStreetMessage]=useState("");
  const [propertySuggested,setPropertySuggested]=useState(false);
  const streetRequest=useRef(0);
  const property=parsePropertyStreet(props.propertyAddress);

  const cepLookup=useBillingCepLookup();
  const guideIdentity=useRef(props.guideCode);guideIdentity.current=props.guideCode;
  useEffect(()=>{
    const base={...blank,...props.initialValues};
    setEditing(false);setStreetChoices([]);setStreetMessage("");setPropertySuggested(false);
    const id=++streetRequest.current;
    setStreetBusy(false);setForm(base);
    if(!props.open||props.loading||props.loadError||props.method==="pix"||!props.initialValues)return;
    const addressFields=fields.filter(f=>f.key!=="email");
    if(addressFields.every(f=>validField(f.key,base[f.key])))return;
    // Prefer the saved taxpayer address. Resolve its existing CEP without
    // retyping any value. Never combine it with a different property address.
    if(validField("zip_code",base.zip_code)){
      setStreetBusy(true);
      void lookupCepAddress(base.zip_code).then(address=>{
        if(streetRequest.current!==id||!address)return;
        setForm(current=>({...current,street_name:current.street_name||address.street,neighborhood:current.neighborhood||address.neighborhood,city:current.city||address.city,state:current.state||address.state}));
      }).catch(()=>{}).finally(()=>{if(streetRequest.current===id)setStreetBusy(false);});
      return;
    }
    const hasSavedAddress=addressFields.some(f=>Boolean(base[f.key]?.trim()));
    const parsed=parsePropertyStreet(props.propertyAddress);
    const city=props.municipalityCity,state=props.municipalityState?.toUpperCase();
    if(hasSavedAddress||!parsed||!city||!state)return;
    // Proposed address from this very pre-protocol. The taxpayer confirms
    // correspondence on the final issuance button; no silent identity change.
    setPropertySuggested(true);setStreetBusy(true);
    setForm({...base,street_name:parsed.street,street_number:parsed.number,city,state});
    void findPropertyStreetCep(parsed.street,city,state).then(matches=>{
      if(streetRequest.current!==id)return;
      if(matches.length===1){setForm(current=>({...current,...matches[0]}));}
      else if(matches.length>1){setStreetChoices(matches);setStreetMessage("Selecione o CEP correspondente ao endereço cadastrado.");}
      else setStreetMessage("Endereço recuperado. Informe apenas o CEP que não consta do cadastro.");
    }).catch(()=>{if(streetRequest.current===id)setStreetMessage("Consulta de CEP indisponível. Informe apenas os dados faltantes.");})
      .finally(()=>{if(streetRequest.current===id)setStreetBusy(false);});
  },[props.open,props.guideCode,props.initialValues,props.loading,props.loadError,props.method,props.propertyAddress,props.municipalityCity,props.municipalityState]);
  const requiredFields=props.method==="pix"?fields.filter(field=>field.key==="email"):fields;
  const missing=requiredFields.filter(({key})=>!validField(key,form[key]));
  const displayedFields=editing||!props.initialValues?requiredFields:requiredFields.filter(({key})=>!validField(key,form[key]));
  const update=(key:Field,value:string)=>{
    setForm(current=>({...current,[key]:key==="state"?value.toUpperCase().slice(0,2):key==="zip_code"?formatCep(value):value}));
  };
  const searchCep=()=>{
    const requested=form.zip_code,code=props.guideCode;
    void cepLookup.lookup(requested,address=>setForm(current=>{
      if(guideIdentity.current!==code||current.zip_code.replace(/\D/g,"")!==requested.replace(/\D/g,""))return current;
      return {...current,street_name:address.street||current.street_name,neighborhood:address.neighborhood||current.neighborhood,city:address.city||current.city,state:address.state||current.state};
    }));
  };
  const fillPropertyAddress=async()=>{
    if(!property||!props.municipalityCity||!props.municipalityState)return;
    const id=++streetRequest.current,city=props.municipalityCity,state=props.municipalityState.toUpperCase();
    setEditing(true);setPropertySuggested(true);setStreetBusy(true);setStreetChoices([]);setStreetMessage("");
    setForm(current=>({...current,street_name:property.street,street_number:property.number,city,state,zip_code:"",neighborhood:""}));
    try{
      const matches=await findPropertyStreetCep(property.street,city,state);
      if(streetRequest.current!==id)return;
      if(matches.length===1){setForm(current=>({...current,...matches[0]}));setStreetMessage("Endereço do imóvel preenchido. Confira se corresponde ao endereço do titular.");}
      else if(matches.length>1){setStreetChoices(matches);setStreetMessage("Selecione o CEP correto do imóvel.");}
      else setStreetMessage("Rua e número preenchidos. Não foi possível confirmar um CEP único; informe o CEP correto.");
    }catch{if(streetRequest.current===id)setStreetMessage("Rua e número preenchidos. Informe o CEP para completar o endereço.");}
    finally{if(streetRequest.current===id)setStreetBusy(false);}
  };
  const submit=(event:FormEvent)=>{
    event.preventDefault();
    if(props.busy||props.loading||props.loadError||submitting.current||missing.length>0||streetBusy)return;
    submitting.current=true;
    void props.onConfirm({...form}).finally(()=>{submitting.current=false;});
  };
  return <Dialog open={props.open} onOpenChange={open=>{if(!props.busy)props.onOpenChange(open);}}>
    <DialogContent data-bank-payer-dialog="true" className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-950 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50">
      <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6 sm:pr-12">
        <DialogTitle className="text-xl">{props.method==="pix"?"Gerar Pix oficial":"Emitir boleto oficial"}</DialogTitle>
        <DialogDescription className="leading-relaxed">
          <span title={props.guideCode}>{props.displayNumber||formatPendingGuideReference(props.guideCode)}</span> · Nenhuma cobrança é criada antes da confirmação.
        </DialogDescription>
      </DialogHeader>
      {props.loading ? <div role="status" className="m-5 flex items-center gap-2 rounded-xl border p-4 text-sm"><Loader2 className="size-4 animate-spin"/>Consultando cadastro do titular…</div> : props.loadError ? <div role="alert" className="m-5 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"><p>{props.loadError}</p><Button type="button" variant="outline" onClick={props.onRetry}>Tentar novamente</Button></div> :
      <form onSubmit={submit} className="flex min-h-0 flex-col" data-real-boleto-payer-form="true">
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          <div className="grid gap-2 rounded-xl border bg-slate-50 p-3 dark:bg-slate-900 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0"><p className="text-xs text-muted-foreground">Titular da guia</p><p className="break-words text-sm font-semibold">{props.payerName||"Confira o cadastro"}</p></div>
            {typeof props.amount==="number" && Number.isFinite(props.amount) ? <div className="sm:text-right"><p className="text-xs text-muted-foreground">Valor da guia</p><strong className="text-xl tabular-nums">{props.amount.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>:null}
          </div>
          {props.initialValues && !editing && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="size-4 shrink-0 text-emerald-600"/>{propertySuggested?"Dados recuperados do pré-protocolo":"Dados recuperados do cadastro"}</p>
                <Button type="button" variant="ghost" size="sm" onClick={()=>setEditing(true)}><Pencil className="mr-1 size-3.5"/>Editar</Button>
              </div>
              {form.email&&<p className="mt-1 break-all text-sm">{form.email}</p>}
              {props.method!=="pix"&&form.street_name&&<p className="mt-1 text-sm">{[form.street_name,form.street_number,form.neighborhood,form.city,form.state,form.zip_code].filter(Boolean).join(" · ")}</p>}
              {streetBusy&&<p role="status" className="mt-2 flex items-center gap-2 text-xs"><Loader2 className="size-4 animate-spin"/>Completando dados do endereço…</p>}
              {propertySuggested&&<p className="mt-2 text-xs font-medium">Confira se o endereço do imóvel indicado acima é também o endereço de correspondência do titular. Use Editar se for diferente.</p>}
              {!streetBusy&&missing.length>0&&<p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-200">{props.method==="pix"?"Confirme o e-mail do titular.":"O endereço de correspondência ainda não foi cadastrado por completo. Informe o CEP para preenchimento automático."}</p>}
            </div>
          )}
          {props.method!=="pix"&&!propertySuggested&&!streetBusy&&missing.some(f=>f.key!=="email")&&property&&props.municipalityCity&&props.municipalityState&&<div className="space-y-2 rounded-xl border bg-slate-50 p-3 dark:bg-slate-900">
            <p className="text-sm font-semibold">O endereço de correspondência é o mesmo do imóvel?</p>
            <p className="text-xs text-muted-foreground">{props.propertyAddress} · {props.municipalityCity}/{props.municipalityState}</p>
            <Button type="button" size="sm" variant="outline" disabled={streetBusy||props.busy} onClick={()=>void fillPropertyAddress()}>{streetBusy?<Loader2 className="mr-2 size-4 animate-spin"/>:<CheckCircle2 className="mr-2 size-4"/>}Sim, preencher endereço do imóvel</Button>
            {streetMessage&&<p role="status" className="text-xs">{streetMessage}</p>}
            {streetChoices.length>1&&<div className="space-y-1">{streetChoices.map(choice=><Button key={choice.zip_code} type="button" size="sm" variant="outline" className="w-full justify-start" onClick={()=>{setForm(current=>({...current,...choice}));setStreetChoices([]);setStreetMessage("Endereço selecionado. Confira os dados.");}}>{choice.zip_code} · {choice.neighborhood}</Button>)}</div>}
          </div>}
          {propertySuggested&&streetMessage&&<p role="status" className="text-xs text-muted-foreground">{streetMessage}</p>}
          {propertySuggested&&streetChoices.length>1&&<div className="space-y-2">{streetChoices.map(choice=><Button key={choice.zip_code} type="button" size="sm" variant="outline" className="w-full justify-start" onClick={()=>{setForm(current=>({...current,...choice}));setStreetChoices([]);setStreetMessage("");}}>{choice.zip_code} · {choice.neighborhood}</Button>)}</div>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
            {displayedFields.map(({key,label,placeholder,autocomplete})=>(
              <div key={key} className={key==="email"||key==="zip_code"?"sm:col-span-6":key==="street_name"?"sm:col-span-4":key==="street_number"||key==="state"?"sm:col-span-2":"sm:col-span-3"}>
                <Label htmlFor={"boleto-payer-"+key} className="mb-1.5 block font-semibold">{label}</Label>
                <div className="flex min-w-0 gap-2">
                  <Input id={"boleto-payer-"+key} required type={key==="email"?"email":"text"} inputMode={key==="zip_code"?"numeric":undefined}
                    value={form[key]} onChange={e=>{if(key==="zip_code")cepLookup.reset();streetRequest.current++;setStreetBusy(false);setStreetChoices([]);setStreetMessage("");setEditing(true);update(key,e.target.value);}}
                    placeholder={placeholder} autoComplete={autocomplete}
                    maxLength={key==="zip_code"?9:key==="state"?2:key==="street_number"?10:key==="email"?120:key==="city"?40:key==="neighborhood"?55:100}
                    className="min-w-0 border-slate-300 bg-white text-slate-950 placeholder:text-slate-500 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                    disabled={props.busy||streetBusy}/>
                  {key==="zip_code"&&<Button type="button" variant="outline" disabled={props.busy||cepLookup.busy||form.zip_code.replace(/\D/g,"").length!==8} onClick={searchCep}>{cepLookup.busy?<Loader2 className="size-4 animate-spin"/>:<Search className="size-4"/>}Buscar CEP</Button>}
                </div>
                {key==="zip_code"&&cepLookup.message&&<p role="status" className="mt-1 text-xs text-muted-foreground">{cepLookup.message}</p>}
              </div>
            ))}
          </div>
          {props.error?<div role="alert" className="space-y-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm font-medium text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-100"><p>{props.error}</p>{props.onReview&&<Button type="button" size="sm" variant="outline" disabled={props.busy} onClick={props.onReview}>Conferir tentativa anterior no banco</Button>}</div>:null}
        </div>
        <DialogFooter className="shrink-0 border-t bg-white px-5 py-3 dark:bg-slate-950 sm:px-6">
          <Button type="button" variant="outline" disabled={props.busy} onClick={()=>props.onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" disabled={props.busy||missing.length>0||cepLookup.busy||streetBusy} className="bg-sky-700 text-white hover:bg-sky-800">
            {props.busy?<Loader2 className="mr-2 size-4 animate-spin"/>:null}
            Confirmar emissão bancária
          </Button>
        </DialogFooter>
      </form>}
    </DialogContent>
  </Dialog>;
}
