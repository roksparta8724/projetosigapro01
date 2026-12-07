type Loader=()=>Promise<unknown>;
type NetworkHint={saveData?:boolean;effectiveType?:string};
export function permitsSpeculativePreload(connection?:NetworkHint){
 return !connection?.saveData&&!["slow-2g","2g","3g"].includes(connection?.effectiveType??"");
}
/** Only warm code after actual workspace paint. One import at a time; no
 * speculative requests on a constrained connection, hidden tab or public page. */
export function scheduleIdleWorkspacePreload(loaders:readonly Loader[],eligible:()=>boolean){
 let cancelled=false, index=0, timer:number|undefined,idle:number|undefined;
 const connection=()=> (navigator as Navigator&{connection?:NetworkHint}).connection;
 function cancelScheduled(){if(timer!==undefined)window.clearTimeout(timer);if(idle!==undefined&&typeof window.cancelIdleCallback==="function")window.cancelIdleCallback(idle);timer=undefined;idle=undefined;}
 function schedule(){
  if(cancelled||index>=loaders.length||!permitsSpeculativePreload(connection()))return;
  timer=window.setTimeout(()=>{
   timer=undefined;
   if(cancelled)return;
   if(document.visibilityState!=="visible"||!eligible()){schedule();return;}
   const run=()=>{
    idle=undefined;
    if(cancelled)return;
    if(!eligible()||document.visibilityState!=="visible"){schedule();return;}
    if(!permitsSpeculativePreload(connection()))return;
    const loader=loaders[index++];
    void Promise.resolve().then(loader).catch(()=>undefined).finally(schedule);
   };
   if(typeof window.requestIdleCallback==="function")idle=window.requestIdleCallback(run);
   else run();
  },index===0?3500:1200);
 }
 schedule();
 return()=>{cancelled=true;cancelScheduled();};
}
