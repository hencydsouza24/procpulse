import {Card} from '@astryxdesign/core/Card';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import LiveNumber from '@/components/atoms/LiveNumber.tsx';
import LiveStatus from '@/components/atoms/LiveStatus.tsx';
import type {Server} from '@/api/types.ts';
import {bytes, duration} from '@/lib/format.ts';

export default function ServerCard({server, columns}: {server: Server; columns: number}) {
  const {load, totalMemory, uptime: up, nodeVersion, pm2Version, platform} = server.server;
  let used = 0;
  let online = 0;
  for (const p of server.processes) {
    used += p.memory;
    if (p.status === 'online') online++;
  }
  return (
    <Card>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center">
          <LiveStatus variant={server.online ? 'success' : 'error'} label={server.online ? 'online' : 'offline'} />
          <Heading level={2}>{server.name}</Heading>
          {!server.online && <Text color="secondary">offline</Text>}
        </HStack>
        <MetadataList columns={columns}>
          <MetadataListItem label="Load 1/5/15m"><LiveNumber value={load?.map(n => n.toFixed(2)).join(' · ') ?? '-'} /></MetadataListItem>
          <MetadataListItem label="Uptime">{duration(up)}</MetadataListItem>
          <MetadataListItem label="Memory total">{bytes(totalMemory)}</MetadataListItem>
          <MetadataListItem label="Used by apps"><LiveNumber value={bytes(used)} /></MetadataListItem>
          <MetadataListItem label="Processes online"><LiveNumber value={`${online} of ${server.processes.length}`} /></MetadataListItem>
          {server.host && (
            <>
              <MetadataListItem label="Server CPU"><LiveNumber value={`${server.host.cpu}%`} /></MetadataListItem>
              <MetadataListItem label="Server memory"><LiveNumber value={bytes(server.host.memoryUsed)} /> of {bytes(server.host.memoryTotal)}</MetadataListItem>
              <MetadataListItem label="Disk">{bytes(server.host.diskUsed)} of {bytes(server.host.diskTotal)}</MetadataListItem>
            </>
          )}
          <MetadataListItem label="Runtime">{platform} · Node {nodeVersion} · PM2 {pm2Version}</MetadataListItem>
        </MetadataList>
      </VStack>
    </Card>
  );
}
