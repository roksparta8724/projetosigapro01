import {useEffect} from "react";
import {validationFeedback} from "@/lib/actionFeedback";

/** Native validation only runs on an attempted submission (not on opening a form).
 * The browser still focuses the invalid control and preserves its native constraint. */
export function FormValidationFeedback() {
 useEffect(()=>{
  const onInvalid=(event:Event)=>{
   const field=event.target;
   if(!(field instanceof HTMLInputElement||field instanceof HTMLTextAreaElement||field instanceof HTMLSelectElement)||!field.form)return;
   // The browser may dispatch an invalid event for each field; the fixed toast ID deduplicates the summary.
   validationFeedback();
  };
  document.addEventListener("invalid",onInvalid,true);
  return ()=>document.removeEventListener("invalid",onInvalid,true);
 },[]);
 return null;
}
