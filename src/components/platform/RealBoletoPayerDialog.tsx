import {useEffect,useRef,useState,type FormEvent} from "react";
import {Loader2,ShieldCheck,CheckCircle2,Pencil} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {
  Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle,
} from "@/components/ui/dialog";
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
  if(key==="email")return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  if(key==="zip_code")return /^\d{8}$/.test(v.replace(/\D/g,""));
  if(key==="state")return /^[A-Z]{2}$/.test(v.toUpperCase());
  return true;
}
export function RealBoletoPayerDialog(props:{
  open:boolean;
  onOpenChange:(open:boolean)=>void;
  guideCode:string;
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
}){
  const [form,setForm]=useState<BoletoPayerForm>(blank);
  const [editing,setEditing]=useState(false);
  const submitting=useRef(false);
  useEffect(()=>{setForm({...blank,...props.initialValues});setEditing(false);},[props.open,props.guideCode,props.initialValues]);
  const requiredFields=props.method==="pix"?fields.filter(field=>field.key==="email"):fields;
  const missing=requiredFields.filter(({key})=>!validField(key,form[key]));
  const displayedFields=editing||!props.initialValues?requiredFields:requiredFields.filter(({key})=>!validField(key,props.initialValues?.[key]));
  const update=(key:Field,value:string)=>{
    setForm(current=>({...current,[key]:key==="state"?value.toUpperCase().slice(0,2):value}));
  };
  const submit=(event:FormEvent)=>{
    event.preventDefault();
    if(props.busy||props.loading||props.loadError||submitting.current||missing.length>0)return;
    submitting.current=true;
    void props.onConfirm({...form}).finally(()=>{submitting.current=false;});
  };
  return <Dialog open={props.open} onOpenChange={open=>{if(!props.busy)props.onOpenChange(open);}}>
    <DialogContent className="max-h-[92dvh] max-w-xl overflow-y-auto border-slate-200 bg-white text-slate-950 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-50">
      <DialogHeader>
        <DialogTitle className="text-xl">{props.method==="pix"?"Gerar Pix oficial":"Emitir boleto oficial"}</DialogTitle>
        <DialogDescription className="leading-relaxed">
          Guia {props.guideCode} · Titular cadastrado: {props.payerName||"Confira o cadastro"}.
          {props.method==="pix"?"Confira o e-mail do titular para gerar o Pix.":"Confira os dados de correspondência do titular."} A cobrança bancária só será criada após sua confirmação.
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
        <ShieldCheck className="mt-0.5 size-4 shrink-0"/>
        {props.method==="pix"?"O titular e seu CPF/CNPJ vêm do processo. O Pix não exige endereço de correspondência.":"O titular e seu CPF/CNPJ vêm do processo, e os dados já cadastrados são reaproveitados. Não utilize o endereço da obra se ele não for o endereço do titular."}
      </div>
      {typeof props.amount==="number" && Number.isFinite(props.amount) ? <div className="flex items-center justify-between gap-2 rounded-xl border bg-slate-50 p-3 dark:bg-slate-900"><span className="text-sm font-medium">Valor da guia</span><strong className="text-lg tabular-nums">{props.amount.toLocaleString("pt-BR",{style:"currency",currency:"BRL"})}</strong></div>:null}
      {props.loading ? <div role="status" className="flex items-center gap-2 rounded-xl border p-4 text-sm"><Loader2 className="size-4 animate-spin"/>Consultando cadastro do titular…</div> : props.loadError ? <div role="alert" className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100"><p>{props.loadError}</p><Button type="button" variant="outline" onClick={props.onRetry}>Tentar novamente</Button></div> :
      <form onSubmit={submit} className="space-y-4" data-real-boleto-payer-form="true">
        {props.initialValues && !editing && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="size-4 text-emerald-600"/>Dados recuperados do cadastro</p>
              <Button type="button" variant="ghost" size="sm" onClick={()=>setEditing(true)}><Pencil className="mr-1 size-3.5"/>Editar</Button>
            </div>
            {form.email&&<p className="mt-1 text-sm break-all">{form.email}</p>}
            {props.method!=="pix"&&form.street_name&&<p className="mt-1 text-sm">{[form.street_name,form.street_number,form.neighborhood,form.city,form.state,form.zip_code].filter(Boolean).join(" · ")}</p>}
            {missing.length>0&&<p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-200">Somente os dados abaixo ainda faltam no cadastro do titular.</p>}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {displayedFields.map(({key,label,placeholder,autocomplete})=>(
            <div key={key} className={key==="street_name"||key==="email"?"sm:col-span-2":""}>
              <Label htmlFor={"boleto-payer-"+key} className="mb-1.5 block font-semibold">{label}</Label>
              <Input id={"boleto-payer-"+key} required type={key==="email"?"email":"text"} inputMode={key==="zip_code"?"numeric":undefined}
                value={form[key]} onChange={e=>update(key,e.target.value)}
                placeholder={placeholder} autoComplete={autocomplete}
                maxLength={key==="zip_code"?9:key==="state"?2:key==="street_number"?16:key==="email"?120:key==="city"||key==="neighborhood"?100:150}
                className="border-slate-300 bg-white text-slate-950 placeholder:text-slate-500 dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                disabled={props.busy}/>
            </div>
          ))}
        </div>
        {props.error?<p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm font-medium text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-100">{props.error}</p>:null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={props.busy} onClick={()=>props.onOpenChange(false)}>Cancelar</Button>
          <Button type="submit" disabled={props.busy||missing.length>0} className="bg-sky-700 text-white hover:bg-sky-800">
            {props.busy?<Loader2 className="mr-2 size-4 animate-spin"/>:null}
            Confirmar emissão bancária
          </Button>
        </DialogFooter>
      </form>}
    </DialogContent>
  </Dialog>;
}
