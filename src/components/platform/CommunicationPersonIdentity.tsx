type Identity={name?:string;full_name?:string;code?:string|null;title?:string;organogram?:string;organogramSource?:string};
export function CommunicationPersonIdentity({person,fallback="Servidor municipal"}:{person?:Identity|null;fallback?:string}){
 return <span className="mc-identity"><span className="mc-identity-name">{person?.code&&<span className="mc-identity-code">{person.code}</span>}<strong>{person?.full_name||person?.name||fallback}</strong></span>{person?.title&&<small className="mc-identity-title">{person.title}</small>}{person?.organogram&&<small className="mc-identity-hierarchy" data-organogram-source={person.organogramSource||"snapshot"}>{person.organogram}</small>}</span>;
}
