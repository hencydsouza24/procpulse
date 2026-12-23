import {parseAsInteger, parseAsString, useQueryStates} from 'nuqs';
import {Selector} from '@astryxdesign/core/Selector';
import LogView from '@/components/organisms/LogView.tsx';
import Page from '@/components/templates/Page.tsx';
import {useServers} from '@/api/queries.ts';

const EVERYTHING = {value: '[]', label: 'Everything'};

export default function Logs() {
  const {data: servers = []} = useServers();
  const [{server, id}, setSource] = useQueryStates({server: parseAsString, id: parseAsInteger});
  const sources = servers.flatMap(s => [
    {value: JSON.stringify([s.name]), label: `${s.name}, all apps`},
    ...s.processes.map(p => ({value: JSON.stringify([s.name, p.id]), label: `${s.name} / ${p.name} #${p.id}`})),
  ]);
  const choose = (value: string | null) => {
    const [name = null, processId = null] = JSON.parse(value ?? '[]') as [string?, number?];
    void setSource({server: name, id: processId});
  };
  return (
    <Page title="Logs">
      <LogView
        server={server ?? undefined}
        id={id ?? undefined}
        filter={<Selector label="Source" options={[EVERYTHING, ...sources]} value={JSON.stringify([server, id].filter(v => v !== null))} onChange={choose} />}
      />
    </Page>
  );
}
