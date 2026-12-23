import type { IncomingMessage, ServerResponse } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { ApiError } from '../errors/ApiError.ts'
import { sendJson, type Context, type Reply } from '../http/router.ts'
import type { KeyService } from '../key/key.service.ts'
import { readSpans } from './otlp.ts'
import type { TraceService } from './trace.service.ts'

const MAX_BYTES = 10_000_000

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BYTES) throw new ApiError(413, 'too much at once')
    chunks.push(chunk)
  }
  const body = Buffer.concat(chunks)
  try {
    return JSON.parse((req.headers['content-encoding'] === 'gzip' ? gunzipSync(body, { maxOutputLength: MAX_BYTES }) : body).toString())
  } catch (error) {
    if ((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw new ApiError(413, 'too much at once')
    throw new ApiError(400, 'not valid JSON')
  }
}

/** Exporters share header settings, so an app that also sends elsewhere puts the key in the address, which arrives as Basic auth. */
function keyOf({ headers }: IncomingMessage): [unknown, unknown] {
  if (!headers.authorization?.startsWith('Basic ')) return [headers['x-km-public'], headers['x-km-secret']]
  const pair = Buffer.from(headers.authorization.slice(6), 'base64').toString()
  const colon = pair.indexOf(':')
  return [pair.slice(0, colon), pair.slice(colon + 1)]
}

export const createTraceController = (traces: TraceService, keys: KeyService) => ({
  /** Where OpenTelemetry exporters send to. Apps have no login, so they use a server key. */
  async receive(req: IncomingMessage, res: ServerResponse) {
    try {
      if (req.method !== 'POST') throw new ApiError(405, 'send traces with POST')
      if (!keys.check(...keyOf(req))) throw new ApiError(401, 'unknown key')
      if (!req.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'send JSON: set OTEL_EXPORTER_OTLP_PROTOCOL=http/json')
      traces.add(readSpans(await readBody(req)))
      sendJson(res, 200, {})
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      // The rest of a refused upload is not worth reading.
      sendJson(res, error.status, { msg: error.message }, { connection: 'close' })
    }
  },
  operations: ({ span, text }: Context): Reply => [200, traces.operations(span(), text('service'))],
  map: ({ span }: Context): Reply => [200, traces.map(span())],
  list: ({ span, text }: Context): Reply => [200, traces.list(span(), { service: text('service'), name: text('name'), show: text('show'), ids: text('ids')?.split(',') })],
  read({ text }: Context): Reply {
    const trace = traces.read(text('id') ?? '')
    if (!trace) throw new ApiError(404, 'this request was not kept, or is older than a week')
    return [200, trace]
  },
})
