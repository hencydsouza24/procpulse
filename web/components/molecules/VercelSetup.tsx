import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/Stack';
import {Code} from '@/components/molecules/PackageSetup.tsx';

// The exporter is set in code, because @vercel/otel ignores the usual variables when Vercel's own collector is on.
const FILE = `import { OTLPHttpJsonTraceExporter, registerOTel } from '@vercel/otel'

export function register() {
  if (!process.env.KEYMETRICS_NODE) return
  registerOTel({
    serviceName: process.env.VERCEL_PROJECT_NAME,
    traceExporter: new OTLPHttpJsonTraceExporter({
      url: new URL('/v1/traces', process.env.KEYMETRICS_NODE).href,
      headers: { 'x-km-public': \`\${process.env.PM2_PUBLIC_KEY}\`, 'x-km-secret': \`\${process.env.PM2_SECRET_KEY}\` },
    }),
  })
}
`;

/** For a Next.js app on Vercel: no PM2 there, so it sends its requests by itself. */
export default function VercelSetup({publicKey = '<public key>', secretKey = '<secret key>'}: {publicKey?: string; secretKey?: string}) {
  return (
    <Collapsible trigger="A Next.js app on Vercel" defaultIsOpen={false}>
      <VStack gap={3}>
        <Text>In the app's folder, install Vercel's package:</Text>
        <Code code="npm install @vercel/otel @opentelemetry/api" />
        <Text>Add these under Settings, Environment Variables in the Vercel project, for Production:</Text>
        <Code code={`KEYMETRICS_NODE=${location.origin}\nPM2_PUBLIC_KEY=${publicKey}\nPM2_SECRET_KEY=${secretKey}`} />
        <Text>Save this as instrumentation.ts next to the app folder (inside src if you have one), then deploy:</Text>
        <Code code={FILE} />
        <Text type="supporting" color="secondary">Its requests, errors and outgoing calls then show under Requests, not as a server, because there is no PM2. If the file is already there, add the import and the traceExporter to it, and set the traceExporter only when KEYMETRICS_NODE is there.</Text>
      </VStack>
    </Collapsible>
  );
}
