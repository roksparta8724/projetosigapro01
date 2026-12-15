import {Input} from "@/components/ui/input";

type Props = {
  password:string;
  consent:boolean;
  disabled:boolean;
  setPassword:(value:string)=>void;
  setConsent:(value:boolean)=>void;
  statement:string;
};

export function InstitutionalSignatureFields({password,consent,disabled,setPassword,setConsent,statement}:Props) {
  return <div className="grid min-w-0 gap-3 text-sm">
    <label className="grid gap-1">Senha institucional pessoal
      <Input required type="password" autoComplete="current-password" maxLength={512}
        value={password} disabled={disabled} onChange={event=>setPassword(event.target.value)}/>
    </label>
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-1" checked={consent} disabled={disabled}
        onChange={event=>setConsent(event.target.checked)}/>
      <span>{statement}</span>
    </label>
  </div>;
}
