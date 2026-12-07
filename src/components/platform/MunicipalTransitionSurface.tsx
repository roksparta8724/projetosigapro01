import {useEffect,useState} from "react";
/** Keep protected content closed until the new municipal assignment is confirmed. */
export function MunicipalTransitionSurface({departmentName}:{departmentName:string}){
 const [elapsed,setElapsed]=useState(0);
 useEffect(()=>{setElapsed(0);const slow=window.setTimeout(()=>setElapsed(15),15000);const recovery=window.setTimeout(()=>setElapsed(45),45000);return()=>{window.clearTimeout(slow);window.clearTimeout(recovery);};},[departmentName]);
 return <div data-sigapro-department-transition="true" aria-busy="true">
  <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-0 z-[90] h-[3px] overflow-hidden bg-transparent">
   <div className="h-full w-1/3 rounded-r-full bg-sky-600 dark:bg-sky-400" aria-hidden="true"/>
   <span className="sr-only">Abrindo {departmentName}</span><span className="sr-only">Sincronizando o ambiente autorizado.</span>
  </div>
  {elapsed>=15&&<aside className="fixed bottom-4 right-4 z-[80] w-[min(350px,calc(100vw-32px))] rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" aria-live="polite">
   <p className="text-sm font-semibold">Sincronizando {departmentName}…</p><p className="mt-1 text-xs">Confirmando a lotação e as permissões autorizadas.</p>
   {elapsed>=45&&<><p className="mt-2 text-xs">A confirmação está demorando. Recarregue para consultar a lotação atual sem repetir a alteração.</p><button type="button" onClick={()=>window.location.reload()} className="mt-3 rounded-lg bg-sky-800 px-3 py-2 text-xs font-bold text-white">Recarregar</button></>}
  </aside>}
 </div>;
}
