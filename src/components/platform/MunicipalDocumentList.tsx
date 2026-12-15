import {useState} from "react";
import {documentMatches} from "@/lib/municipalDocumentReview";
import {FileText,Eye,Download} from "lucide-react";
import {Button} from "@/components/ui/button";
import {MunicipalRecordRegistry,RegistryDocumentType} from "@/components/platform/MunicipalRecordRegistry";
type DocumentRow={id:string;filename:string;document_kind?:string;size_bytes:number};
export function MunicipalDocumentList<T extends DocumentRow>({documents,labels,disabled,onOpen,onDownload}:{documents:T[];labels:Record<string,string>;disabled:boolean;onOpen:(doc:T)=>void;onDownload?:(doc:T)=>void}){
 const [query,setQuery]=useState("");
 const searchable=documents.length>4;
 const rows=documents.map((doc,i)=>({doc,i})).filter(({doc})=>!searchable||documentMatches(query,doc.filename,labels[doc.document_kind??""]??doc.document_kind??"Documento PDF"));
 return <div className="min-w-0 space-y-2">
 {searchable&&<div className="flex flex-wrap items-center gap-2">
 <input type="search" className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" placeholder="Buscar por arquivo ou tipo" aria-label="Buscar por arquivo ou tipo" value={query} onChange={e=>setQuery(e.target.value)}/>
 <span role="status" className="text-xs text-muted-foreground">{rows.length} de {documents.length}</span>
 {query&&<Button type="button" size="sm" variant="ghost" onClick={()=>setQuery("")}>Limpar</Button>}
 </div>}
 <MunicipalRecordRegistry label="Documentos do expediente" numberHeading="Arquivo" subjectHeading="Documento" movementHeading="Tamanho" showStatus={false} showCount={false} emptyMessage={documents.length?"Nenhum arquivo corresponde à busca.":"Nenhum documento anexado."} rows={rows.map(({doc,i})=>({id:doc.id,number:<span className="inline-flex items-center gap-1"><FileText size={15}/>{String(i+1).padStart(2,"0")}</span>,subject:<><strong className="break-all" title={doc.filename}>{doc.filename}</strong><RegistryDocumentType kind={doc.document_kind??"pdf"} label={labels[doc.document_kind??""]??doc.document_kind??"Documento PDF"}/></>,movement:<small>{Number.isFinite(Number(doc.size_bytes))?(Number(doc.size_bytes)/1000).toLocaleString("pt-BR",{maximumFractionDigits:1})+" KB":"PDF original"}</small>,actions:<><Button type="button" size="sm" variant="outline" disabled={disabled} aria-label={"Abrir "+doc.filename} onClick={()=>onOpen(doc)}><Eye size={14}/>Abrir</Button>{onDownload&&<Button type="button" size="icon" variant="outline" disabled={disabled} aria-label={"Baixar "+doc.filename} title="Baixar PDF original" onClick={()=>onDownload(doc)}><Download size={15}/></Button>}</>}))}/></div>;
}
