// Retry only a completed, transiently failed auth operation. Never race a
// password request or a logout against a timeout that leaves it running.
export function loginTransportMessage(error:unknown):string{
 if(typeof error==="string")return error;
 if(error&&typeof error==="object"&&"message" in error)return String(error.message??"");
 return "";
}
export function isTransientLoginTransport(error:unknown):boolean{
 const message=loginTransportMessage(error);
 const name=error&&typeof error==="object"&&"name" in error?String(error.name):"";
 return name==="AbortError"||name==="TimeoutError"||name==="RemoteStoreContextPendingError"||/\babort(?:ed)?\b|\btimeout\b|timed out|failed to fetch|networkerror|network request failed|load failed|econnreset/i.test(message);
}
export function safeLoginError(error:unknown):string{
 const message=loginTransportMessage(error);
 if(isTransientLoginTransport(error))return "A conexão com a autenticação foi interrompida. Tente novamente; sua conta permanece protegida.";
 if(/invalid email or password|invalid credentials|incorrect password|invalid password|email or password is invalid/i.test(message))return "E-mail ou senha incorretos.";
 return message||"Não foi possível autenticar. Tente novamente.";
}
export async function retryLoginTransport<T>(operation:()=>Promise<T>,readError:(value:T)=>unknown,delay:()=>Promise<void>=()=>new Promise(resolve=>setTimeout(resolve,180))):Promise<T>{
 for(let attempt=0;;attempt++){
  try{
   const value=await operation();
   if(attempt===0&&isTransientLoginTransport(readError(value))){await delay();continue;}
   return value;
  }catch(error){
   if(attempt!==0||!isTransientLoginTransport(error))throw error;
   await delay();
  }
 }
}
