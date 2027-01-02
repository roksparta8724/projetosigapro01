export type CommunicationSignatureIntent="sign"|"request"|"save";
export function communicationSignatureIntent(value:string|null|undefined):CommunicationSignatureIntent{return value==="sign"||value==="request"?value:"save";}
export function signatureIntentReady(intent:CommunicationSignatureIntent,state:{draft:boolean;canSign:boolean;isAuthor:boolean;requested:boolean}){return state.draft&&(intent==="sign"?state.canSign:intent==="request"?state.isAuthor&&!state.requested:false);}

export function validateCommunicationDraft(input:{authorReady:boolean;subject:string;body:string;template:string;recipientId:string;externalRecipient:string;kind:string;parentReady:boolean}):string|null{
 if(!input.authorReady)return "A identificação institucional ainda não foi confirmada. Confira sua sessão.";
 if(!input.parentReady)return "O expediente original ainda não foi carregado.";
 const subject=input.subject.trim(),body=input.body.trim(),external=input.externalRecipient.trim();
 if(subject.length<3||subject.length>200)return "Informe um assunto entre 3 e 200 caracteres.";
 if(Boolean(input.recipientId)===Boolean(external))return "Selecione um destinatário interno ou informe o destinatário externo.";
 if(external&&(input.kind!=="oficio"||external.length>300))return "O destinatário externo deve constar em um ofício e ter até 300 caracteres.";
 if(body.length<5)return "Preencha o conteúdo da comunicação antes de salvar.";
 if(body.length>15000)return "O conteúdo deve ter até 15.000 caracteres.";
 return null;
}

export function communicationSignatureConfirmed(document:{status?:string;signed_at?:string;signature_sha256?:string}){
 return ["sent","received","issued","delivered"].includes(document.status??"")&&Boolean(document.signed_at&&Number.isFinite(Date.parse(document.signed_at)))&&/^[a-f0-9]{64}$/i.test(document.signature_sha256??"");
}
