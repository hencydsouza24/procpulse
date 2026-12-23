// Reads OpenTelemetry logs (OTLP as JSON).
import { attributesOf, list, nanos, plain, serviceOf } from '../otlp/otlp.ts'

export type Source = { service: string; host: string; pid: number }
type Line = { at: number; stream: 'out' | 'err'; line: string }

const ERROR = 17
const MAX_LENGTH = 4000

function readLine(record: any): Line | undefined {
  const body = plain(record?.body)
  const message = typeof body === 'string' ? body : JSON.stringify(body)
  const get = attributesOf(record?.attributes)
  const stack = get('exception.stacktrace', 'stack')
  if (!message && !stack) return
  const level = String(record.severityText ?? '').toLowerCase()
  const text = [level && `[${level}] ${message ?? ''}` || message, message?.includes(stack) ? '' : stack].filter(Boolean).join('\n')
  const traceId = /^[0-9a-f]{32}$/i.test(record.traceId) ? ` trace_id=${record.traceId}` : ''
  const at = Number((nanos(record.timeUnixNano) || nanos(record.observedTimeUnixNano)) / 1_000_000n)
  return {
    at: at > 0 ? Math.min(at, Date.now()) : Date.now(),
    stream: Number(record.severityNumber) >= ERROR ? 'err' : 'out',
    line: text.trimEnd().slice(0, MAX_LENGTH - traceId.length) + traceId,
  }
}

export const readLogs = (body: any): { source: Source; lines: Line[] }[] =>
  list(body?.resourceLogs).map(group => {
    const get = attributesOf(group?.resource?.attributes)
    return {
      source: { service: serviceOf(group), host: get('host.name'), pid: Number(get('process.pid')) },
      lines: list(group?.scopeLogs).flatMap(scope => list(scope?.logRecords)).flatMap(record => readLine(record) ?? []),
    }
  })
