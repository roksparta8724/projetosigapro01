const pendingHelp: Record<string,string> = {
  inactive:"Conta inativa. Confira a situação do servidor.",
  assignment:"Falta uma lotação operacional ativa. Cadastre a lotação antes de habilitar a gestão.",
  activate:"O servidor precisa ativar a lotação operacional na própria conta.",
  permission:"Habilite a gestão no cargo de Habitação após conferir a designação.",
  switch:"O servidor precisa selecionar Habitação no perfil de gestão.",
  role:"Confira se o perfil é compatível com a diretoria."
};

type Person = {id:string;name:string};
type Props = {authorities:Person[];selected?:string;pending?:(Person & {status:string})[]};

export function HousingAuthorityStatus({authorities,selected,pending=[]}:Props) {
  const available=authorities.some(a=>a.id===selected);
  if(available&&!pending.length)return null;
  return <section className="reurb-panel">
    {!available&&<div role="status">
      <strong>Designação de Habitação pendente</strong>
      <p>{!authorities.length?"Não há supervisor ativo na unidade HAB.":selected?"A autoridade cadastrada não está ativa em Habitação. Confira a pasta antes de substituí-la.":"Selecione a autoridade na configuração da REURB."}</p>
    </div>}
    {pending.length>0&&<details open={!available} className="mt-2">
      <summary className="cursor-pointer font-medium">Diretoria de Habitação · {pending.length} com ativação pendente</summary>
      <ul className="mt-2 grid gap-2 text-sm">{pending.map(p=><li key={p.id+"-"+p.status} className="rounded-md border border-border p-3">
        <strong className="block">{p.name}</strong>
        <span>{pendingHelp[p.status]??"Confira o vínculo institucional."}</span>
      </li>)}</ul>
      <p className="mt-2 text-sm">A nomeação na diretoria e a designação para decidir e assinar na REURB são etapas distintas.</p>
    </details>}
  </section>;
}
