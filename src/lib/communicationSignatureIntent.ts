export type CommunicationSignatureIntent="sign"|"request"|"save";
export function communicationSignatureIntent(value:string|null|undefined):CommunicationSignatureIntent{return value==="sign"||value==="request"?value:"save";}
export function signatureIntentReady(intent:CommunicationSignatureIntent,state:{draft:boolean;canSign:boolean;isAuthor:boolean;requested:boolean}){return state.draft&&(intent==="sign"?state.canSign:intent==="request"?state.isAuthor&&!state.requested:false);}
