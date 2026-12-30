import {AlertCircle,AlertTriangle,CheckCircle2,Clock3,Info,Loader2} from "lucide-react";
import {cn} from "@/lib/utils";

export type ActionFeedbackState={kind:"idle"|"dirty"|"pending"|"success"|"error"|"warning";title:string;description?:string};
const styles={
 idle:{icon:Info,style:"border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"},
 dirty:{icon:Clock3,style:"border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"},
 pending:{icon:Loader2,style:"border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-200"},
 success:{icon:CheckCircle2,style:"border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200"},
 error:{icon:AlertCircle,style:"border-red-300 bg-red-50 text-red-950 dark:border-red-700 dark:bg-red-950/50 dark:text-red-200"},
 warning:{icon:AlertTriangle,style:"border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"}
};
export function ActionFeedbackNotice({state,id,className}:{state:ActionFeedbackState;id?:string;className?:string}){
 const {icon:Icon,style}=styles[state.kind];
 return <div id={id} data-action-state={state.kind} role={state.kind==="error"?"alert":"status"} aria-live={state.kind==="error"?"assertive":"polite"} aria-atomic="true" className={cn("flex min-w-0 items-start gap-3 rounded-xl border px-3.5 py-3 text-sm",style,className)}>
  <Icon aria-hidden="true" size={19} className={cn("mt-0.5 shrink-0",state.kind==="pending"&&"motion-safe:animate-spin")}/>
  <div className="min-w-0 break-words"><strong className="block font-semibold">{state.title}</strong>{state.description&&<span className="mt-1 block leading-relaxed">{state.description}</span>}</div>
 </div>;
}
