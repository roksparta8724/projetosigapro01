import {useState} from "react";
import {getPublicAssetUrl} from "@/lib/assetUrl";
type VerifiedCapture={file:string;alt:string;caption:string;reviewedAt:string};
 // Only reviewed, anonymized captures of the actual software may be entered here.
 // Do not use production records, customer data, generated mockups or unverified image URLs.
const reviewedCaptures:Record<string,readonly VerifiedCapture[]>={};
export function CommercialScreenshots({slug}:{slug:string}){
 const [active,setActive]=useState(0);const entries=reviewedCaptures[slug]||[];
 if(!entries.length)return null;
 const current=entries[Math.min(active,entries.length-1)];
 return <figure className="sig-inst-screenshot"><img src={getPublicAssetUrl(current.file)} alt={current.alt} loading="lazy" decoding="async"/><figcaption>{current.caption} · Captura de homologação revisada em {current.reviewedAt}</figcaption>{entries.length>1&&<div aria-label="Capturas do software">{entries.map((item,i)=><button type="button" key={item.file} aria-pressed={active===i} onClick={()=>setActive(i)}>{i+1}</button>)}</div>}</figure>;
}
