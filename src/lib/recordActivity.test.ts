import {describe,it,expect} from "vitest";
import {activityScope,activityHash,processActivityRevision,fiscalActivityRevision,hasUnreadActivity} from "./recordActivity";
import type {ProcessRecord,SessionUser} from "./platform";
const id="11111111-1111-4111-8111-111111111111";
const municipality="22222222-2222-4222-8222-222222222222";
const process={id,status:"triagem",timeline:[],documents:[],auditTrail:[],requirements:[],messages:[],dispatches:[],signatures:[]} as unknown as ProcessRecord;
describe("Marcador de novas movimentações V127",()=>{
 it("apaga apenas a revisão consultada e reaparece em uma revisão posterior",()=>{const v=processActivityRevision(process);expect(hasUnreadActivity({},id,v)).toBe(true);expect(hasUnreadActivity({[id]:v},id,v)).toBe(false);expect(hasUnreadActivity({[id]:v},id,processActivityRevision({...process,status:"analise_tecnica"}))).toBe(true);});
 it("detecta anexos, despachos e atualizações mesmo sem mudar o status",()=>{const v=processActivityRevision(process);expect(processActivityRevision({...process,activityUpdatedAt:"2026-12-07T17:00:00Z"})).not.toBe(v);expect(processActivityRevision({...process,timeline:[{id:"new",title:"Despacho",detail:"",actor:"QA",at:"07/12/2026 14:00"}]})).not.toBe(v);});
 it("não confunde duas fiscalizações com revisões diferentes",()=>{expect(fiscalActivityRevision({updated_at:"2026-12-07T17:00:00Z",status:"recebida"})).not.toBe(fiscalActivityRevision({updated_at:"2026-12-07T17:00:01Z",status:"recebida"}));});
 it("não depende da ordenação da lista",()=>{const a={id:"a",title:"A",detail:"",actor:"QA",at:"1"},b={...a,id:"b"};expect(processActivityRevision({...process,timeline:[a,b]})).toBe(processActivityRevision({...process,timeline:[b,a]}));});
 it("não cria escopo sem perfil interno autenticado",()=>{const u={id,municipalityId:municipality,role:"fiscal"} as SessionUser;expect(activityScope(u,"fiscal")).toEqual({municipalityId:municipality,profileId:id,kind:"fiscal"});expect(activityScope({...u,role:"profissional_externo"},"process")).toBeUndefined();expect(activityScope(undefined,"process")).toBeUndefined();});
 it("não trata revisão vazia ou registro inválido como novidade",()=>{expect(hasUnreadActivity({},id,undefined)).toBe(false);expect(hasUnreadActivity({},"unknown",activityHash("a"))).toBe(false);});
});
