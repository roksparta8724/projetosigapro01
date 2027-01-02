type AuthorityChoice={id:string;name:string};
type LicenseParticipants={authority_id?:string|null;author_id?:string|null;reviewer_id?:string|null;administrativeOriginConfirmed?:boolean};
/** The administrative reassignment RPC requires a different competent authority
 * who did not prepare its technical report; administrative registrars require independent confirmation.
 * Keep that separation visible in the UI; the server remains authoritative.
 */
export function licenseSuccessorChoices<T extends AuthorityChoice>(authorities:readonly T[],request:LicenseParticipants):T[]{
 if(!request.author_id)return [];
 return authorities.filter(a=>Boolean(a.id)&&a.id!==request.authority_id&&(a.id!==request.author_id||request.administrativeOriginConfirmed===true)&&a.id!==request.reviewer_id);
}
