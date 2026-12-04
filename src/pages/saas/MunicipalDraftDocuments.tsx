import {FileText,Paperclip} from "lucide-react";
import {Button} from "@/components/ui/button";
import {predialDocuments,missingPredialDocuments} from "@/lib/municipalPredialDocuments";
export type PendingPdf={id:number;kind:string;file:File};
export type StoredPdf={id:string;filename:string;size_bytes:number;document_kind?:string;sha256?:string};
export function MunicipalDraftDocuments({kind,required,pending,stored,busy,onAdd,onRemove}:{kind:string;required:string[];pending:PendingPdf[];stored:StoredPdf[];busy:boolean;onAdd:(kind:string,files:File[])=>void;onRemove:(id:number)=>void}){
 const categories=kind==="numeracao"?predialDocuments:predialDocuments.filter(d=>d.id==="complementar");
 const missing=missingPredialDocuments(required,[...stored,...pending.map(p=>({document_kind:p.kind}))]);
 return <section className="ms-draft-documents" aria-label="Documentos do novo requerimento">
 <div className="ms-heading"><div><h3><Paperclip size={17} className="inline mr-1"/>Documentos do requerimento</h3><p>Selecione os PDFs nesta página, antes de salvar. Até 20 arquivos, de 3 MB cada.</p></div>{kind==="numeracao"&&<span className="ms-status" role="status">{required.length-missing.length}/{required.length} categorias preenchidas</span>}</div>
 <div className="ms-doc-checklist">{categories.map(doc=><div className="ms-doc-row" data-required={required.includes(doc.id)} data-complete={stored.some(p=>p.document_kind===doc.id)||pending.some(p=>p.kind===doc.id)} key={doc.id}><div><strong>{doc.label}</strong><small>{doc.help} · {required.includes(doc.id)?"Obrigatório":"Quando aplicável"}</small>
 {stored.filter(p=>p.document_kind===doc.id).map(p=><div className="ms-staged-file" key={p.id}><FileText size={15}/><span>{p.filename} · Enviado</span></div>)}
 {pending.filter(p=>p.kind===doc.id).map(p=><div className="ms-staged-file" key={p.id}><FileText size={15}/><span>{p.file.name} · Selecionado</span><Button type="button" variant="ghost" size="sm" disabled={busy} aria-label={"Remover "+p.file.name} onClick={()=>onRemove(p.id)}>Remover</Button></div>)}</div>
 <label className="ms-attach-control"><input type="file" aria-label={"Anexar "+doc.label} accept=".pdf,application/pdf" multiple disabled={busy} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value="";onAdd(doc.id,files);}}/><span><Paperclip size={15}/> Anexar PDF</span></label></div>)}</div>
 <p>Os arquivos selecionados serão enviados ao salvar o rascunho. O protocolo oficial só é gerado após a conferência da documentação obrigatória.</p></section>;
}
