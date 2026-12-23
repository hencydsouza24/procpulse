import type {ReactNode} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Badge} from '@astryxdesign/core/Badge';
import {Link} from '@astryxdesign/core/Link';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {INSTALL} from '@/components/molecules/PackageSetup.tsx';

const FILE = '~/procpulse-helper.mjs';
const download = () => `curl -fsSL ${location.origin}/helper.mjs -o ${FILE}`;
const Code = ({code}: {code: string}) => <CodeBlock language="bash" isWrapped width="100%" code={code} />;

export function Step({title, isDone, waiting, children}: {title: string; isDone?: boolean; waiting?: string; children: ReactNode}) {
  return (
    <VStack gap={2}>
      <HStack gap={2} vAlign="center">
        <Heading level={3}>{title}</Heading>
        {isDone ? <Badge variant="success" label="Connected" /> : waiting && <Badge label={waiting} />}
      </HStack>
      {children}
    </VStack>
  );
}

export function LinkStep({command, isDone}: {command: string; isDone: boolean}) {
  return (
    <Step title="1. Connect PM2" isDone={isDone} waiting="Waiting for the server">
      <Text>Run this on the server, as the user that runs PM2. If PM2 runs in a container, run it inside that container.</Text>
      <Code code={command} />
      <Text type="supporting" color="secondary">A PM2 reports to one place, so this replaces an existing PM2 Plus link.</Text>
    </Step>
  );
}

/** Installs or updates the helper. The badge turns green by itself, because the page keeps asking the server. */
export function HelperStep({title, isDone, isUpdate}: {title: string; isDone: boolean; isUpdate?: boolean}) {
  return (
    <VStack gap={4}>
      <Step title={title} isDone={isDone} waiting={isUpdate ? 'Waiting for the new version' : 'Waiting for the helper'}>
        <Text>
          PM2's own agent cannot stop or delete apps, change their settings, or report server CPU and disk. This small script does.
          Run it as the same user, on the same machine. It needs Node 22 or newer.
        </Text>
        <Code code={isUpdate
          ? `${download()} && pm2 delete procpulse-helper && pm2 start ${FILE} --name procpulse-helper`
          : `${download()} && pm2 start ${FILE} --name procpulse-helper`} />
        {isUpdate && (
          <>
            <Text>If an app there uses the procpulse-agent package, run this in its folder instead, then restart the app:</Text>
            <Code code={INSTALL} />
          </>
        )}
        <Text type="supporting" color="secondary">
          It uses the connection saved by pm2 link, opens no ports, and has the same rights over PM2 as you do. <Link href="/helper.mjs" isExternalLink>Read the script first</Link>
        </Text>
      </Step>
      <Collapsible trigger="It does not connect" defaultIsOpen={false}>
        <VStack gap={2}>
          <Text>The log says what is wrong:</Text>
          <Code code="pm2 logs procpulse-helper --lines 20 --nostream" />
          <Text>"PM2 is not linked": run the connect command first, as the same user.</Text>
          <Text>"Node 22 or newer is needed": PM2 is using an older Node. Check with node -v.</Text>
          <Text>"Cannot connect": the server cannot reach {location.origin}, or the key was revoked.</Text>
        </VStack>
      </Collapsible>
      <Collapsible trigger="Keep it running after a reboot" defaultIsOpen={false}>
        <VStack gap={2}>
          <Text>This saves your whole current PM2 list, so run it when everything you want is running:</Text>
          <Code code="pm2 save" />
          <Text>If PM2 itself does not start at boot yet, run pm2 startup and follow what it prints.</Text>
        </VStack>
      </Collapsible>
    </VStack>
  );
}
