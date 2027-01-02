export type CommunicationEvent={actor_name:string;action:string;created_at:string};
type Message={id:string;author_id:string;author_context:{name?:string;title?:string;organogram?:string;code?:string};body:string;created_at:string};
const labels:Record<string,string>={rascunho:"Rascunho criado",doc_sign:"Assinatura e emissão",doc_request_signature:"Assinatura solicitada",doc_cancel_signature:"Solicitação de assinatura cancelada",doc_forward:"Encaminhamento do documento",doc_ack_forward:"Ciência do encaminhamento",doc_archive:"Arquivamento na unidade",doc_unarchive:"Desarquivamento na unidade",doc_receive:"Recebimento confirmado",doc_deliver:"Expedição registrada"};
type Entry={type:"event";key:string;createdAt:string;label:string;actor:string}|{type:"message";key:string;createdAt:string;message:Message};
export function communicationTimeline(messages:Message[],events:CommunicationEvent[],offset=0):Entry[]{
 const items:Entry[]=[];const seen=new Set<string>();
 for(const message of messages){const key="message:"+message.id;if(seen.has(key))continue;seen.add(key);items.push({type:"message",key,createdAt:message.created_at,message});}
 // Movimentações completas ficam na página atual; páginas antigas são apenas respostas.
 if(offset===0)events.forEach((event,index)=>items.push({type:"event",key:"event:"+index,createdAt:event.created_at,label:labels[event.action]??event.action,actor:event.actor_name}));
 return items.sort((a,b)=>(Date.parse(a.createdAt)||0)-(Date.parse(b.createdAt)||0)||a.key.localeCompare(b.key));
}
