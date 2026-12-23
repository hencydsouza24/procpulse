import {Collapsible} from '@astryxdesign/core/Collapsible';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/Stack';
import {version} from '../../../package.json';

const Code = ({code}: {code: string}) => <CodeBlock code={code} size="sm" isWrapped width="100%" hasLanguageLabel={false} />;
export const INSTALL = `npm install https://github.com/hencydsouza24/procpulse/releases/download/v${version}/procpulse-agent.tgz`;

/** The whole setup for an app that PM2 runs: one package, four variables, one line of config. */
export default function PackageSetup({publicKey = '<public key>', secretKey = '<secret key>', server = '<server name>'}: {publicKey?: string; secretKey?: string; server?: string}) {
  return (
    <VStack gap={3}>
      <Text>In the app's folder, install the package:</Text>
      <Code code={INSTALL} />
      <Text>Add these to its .env file, or to the container's environment:</Text>
      <Code code={`PM2_PUBLIC_KEY=${publicKey}\nPM2_SECRET_KEY=${secretKey}\nPM2_MACHINE_NAME=${server}\nKEYMETRICS_NODE=${location.origin}`} />
      <Text>Add this line to the app in your PM2 ecosystem file, after any node_args already there. Then deploy, or run pm2 delete and pm2 start on that file:</Text>
      <Code code={'"node_args": "--import procpulse-agent"'} />
      <Collapsible trigger="Good to know" defaultIsOpen={false}>
        <VStack gap={2}>
          <Text>It needs Node 22.15 or newer. It connects PM2, sends requests and metrics, and starts the helper that stops apps, changes their settings and reports server CPU and disk.</Text>
          <Text>An app that already sets up OpenTelemetry, Sentry or Datadog keeps its own tracing. The rest still works.</Text>
          <Text>Other apps on the same machine only need the package and the line, not the variables.</Text>
        </VStack>
      </Collapsible>
    </VStack>
  );
}
