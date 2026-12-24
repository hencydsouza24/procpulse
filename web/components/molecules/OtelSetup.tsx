import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Heading, Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/Stack';
import PackageSetup from '@/components/molecules/PackageSetup.tsx';
import VercelSetup from '@/components/molecules/VercelSetup.tsx';

const setup = (signal: 'TRACES' | 'METRICS') => `OTEL_SERVICE_NAME=my-app
OTEL_${signal}_EXPORTER=otlp
OTEL_EXPORTER_OTLP_${signal}_ENDPOINT=${location.origin}/v1/${signal.toLowerCase()}
OTEL_EXPORTER_OTLP_HEADERS=x-km-public=<public key>,x-km-secret=<secret key>
OTEL_EXPORTER_OTLP_PROTOCOL=http/json
NODE_OPTIONS=--require=@opentelemetry/auto-instrumentations-node/register`;

/** Shown while no app sends anything: how to make one send. */
export default function OtelSetup({title, signal}: {title: string; signal: 'TRACES' | 'METRICS'}) {
  return (
    <VStack gap={3}>
      <Heading level={2}>{title}</Heading>
      <PackageSetup />
      <Text type="supporting" color="secondary">The keys are the ones from the Servers page.</Text>
      {signal === 'TRACES' && <VercelSetup />}
      <Collapsible trigger="Without the package" defaultIsOpen={false}>
        <VStack gap={2}>
          <Text>Any app that speaks OpenTelemetry can send here. For Node.js, install @opentelemetry/api and @opentelemetry/auto-instrumentations-node, set these variables and restart it:</Text>
          <CodeBlock code={setup(signal)} size="sm" isWrapped width="100%" hasLanguageLabel={false} />
        </VStack>
      </Collapsible>
    </VStack>
  );
}
