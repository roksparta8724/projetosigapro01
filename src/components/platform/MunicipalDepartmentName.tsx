/** Uses the actual municipality's department code; never invents an acronym. */
export function MunicipalDepartmentName({code,name,dark=false}:{code?:string|null;name:string;dark?:boolean}) {
 const acronym=typeof code==="string"?code.trim():"";
 return <span className="min-w-0 break-words [overflow-wrap:anywhere]" data-municipal-department-label="true">{acronym?<><span data-department-organogram-code="true" className={"mr-1 inline-block max-w-full rounded border px-1.5 py-0.5 align-baseline text-[10px] font-bold leading-none [overflow-wrap:anywhere] "+(dark?"border-sky-300/35 bg-sky-400/15 !text-sky-100":"border-sky-200 bg-sky-50 !text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:!text-sky-100")}>{acronym}</span>{" "}</>:null}<span>{name}</span></span>;
}
