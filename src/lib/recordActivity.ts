import type { ProcessRecord, SessionUser } from "@/lib/platform";
export type ActivityKind = "process" | "communication" | "fiscal";
export type ActivityScope = { municipalityId: string; profileId: string; kind: ActivityKind };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const validActivityId = (id: string) => uuid.test(id);
export const validActivityRevision = (value: string | undefined) => !!value && /^[0-9a-f]{8,64}$/.test(value);
const roles = new Set(["prefeitura_admin","prefeitura_supervisor","analista","financeiro","fiscal","setor_intersetorial"]);
export function activityScope(session: SessionUser | undefined, kind: ActivityKind): ActivityScope | undefined {
 const municipalityId = session?.municipalityId || session?.tenantId || "";
 return session && roles.has(session.role) && validActivityId(session.id) && validActivityId(municipalityId)
  ? { municipalityId, profileId: session.id, kind } : undefined;
}
export function activityHash(value: unknown): string {
 const text = JSON.stringify(value) ?? "";
 let a=2166136261,b=5381;
 for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b,33)^c;}
 return (a>>>0).toString(16).padStart(8,"0")+(b>>>0).toString(16).padStart(8,"0");
}
const stable = <T,>(rows: readonly T[] | undefined, map: (row:T)=>unknown) =>
 (rows??[]).map(row=>JSON.stringify(map(row))).sort();
export function processActivityRevision(p: ProcessRecord): string {
 return activityHash([p.activityUpdatedAt,p.status,p.title,p.processControl?.currentFolder,p.processControl?.checkpoint,p.processControl?.onHold,p.triage?.status,p.analysis?.assignedProfileId,
 stable(p.timeline,x=>[x.id,x.at]),stable(p.auditTrail,x=>[x.id,x.at]),
 stable(p.documents,x=>[x.id,x.version,x.uploaded,x.signed,x.reviewStatus,x.fileHash,stable(x.annotations,a=>[a.id,a.createdAt])]),
 stable(p.requirements,x=>[x.id,x.status,x.respondedAt]),stable(p.dispatches,x=>[x.id,x.status,x.createdAt]),
 stable(p.messages,x=>[x.id,x.at]),stable(p.signatures,x=>[x.id,x.status,x.evidence?.hash,stable(x.signers,y=>y.signedAt)]),
 p.payment?.status,p.payment?.guideNumber,stable(p.payment?.guides,x=>x)]);
}
export function fiscalActivityRevision(row:{updated_at:string;status:string}): string {
 return activityHash([row.updated_at,row.status]);
}
export function hasUnreadActivity(reads: Record<string,string>, id: string, revision: string | undefined): boolean {
 return validActivityId(id) && validActivityRevision(revision) && reads[id]!==revision;
}
