// Reads OpenTelemetry spans (OTLP as JSON) and keeps only fields that are safe to store.
export type SpanKind = 'request' | 'job' | 'database' | 'external' | 'other'
export type Span = {
  traceId: string; id: string; parentId: string; service: string; kind: SpanKind; name: string
  /** Milliseconds since 1970. */
  at: number
  duration: number; failed: boolean; status?: number
}

const SQL = new Set(['postgresql', 'mysql', 'mariadb', 'sqlite', 'mssql', 'microsoft.sql_server', 'cockroachdb', 'oracle', 'oracle.db'])
/** Nanoseconds since 1970 do not fit a plain number exactly. */
const nanos = (value: unknown) => (/^\d+$/.test(String(value)) ? BigInt(value as string) : 0n)
const list = (value: unknown): any[] => (Array.isArray(value) ? value : [])

function attributesOf(value: unknown) {
  const found = new Map<string, unknown>()
  for (const a of list(value)) if (a?.key) found.set(a.key, a.value?.stringValue ?? a.value?.intValue ?? a.value?.doubleValue)
  /** The first of these names that is set; conventions changed over the years. */
  return (...names: string[]) => {
    for (const name of names) if (found.get(name) !== undefined) return String(found.get(name))
    return ''
  }
}

/** The shape of a statement, without the values in it. */
const withoutValues = (sql: string) =>
  sql.replace(/'(?:[^'\\]|\\.|'')*'?|"(?:[^"\\]|\\.)*@[^"]*"/g, '?').replace(/\b\d[\w.]*\b/g, '?').replace(/\s+/g, ' ').trim()

// Span names and attributes can hold prompts, addresses and phone numbers, so names are built from known fields.
function describe(span: any, get: ReturnType<typeof attributesOf>): { kind: SpanKind; name: string } {
  const method = get('http.request.method', 'http.method')
  if (span.kind === 2 && method) return { kind: 'request', name: `${method} ${get('http.route') || '(no route)'}` }
  if (span.kind === 2) return { kind: 'request', name: String(span.name) }
  if (span.kind === 5) return { kind: 'job', name: String(span.name) }
  const system = get('db.system.name', 'db.system')
  if (system) {
    const operation = get('db.operation.name', 'db.operation')
    const target = get('db.collection.name', 'db.mongodb.collection', 'db.sql.table')
    const statement = SQL.has(system) && !target ? withoutValues(get('db.query.text', 'db.statement')) : ''
    // Redis puts the command first and the key after it.
    const command = operation || get('db.query.text', 'db.statement').match(/^[a-z]+\b/i)?.[0] || ''
    return { kind: 'database', name: [system, statement || `${command} ${target}`].join(' ').trim() }
  }
  if (span.kind === 3 && method) {
    const host = get('server.address', 'net.peer.name', 'http.host') || '(unknown host)'
    // Apps on one machine differ only by port.
    const port = get('server.port', 'net.peer.port')
    return { kind: 'external', name: `${method} ${host}${port && port !== '80' && port !== '443' && !host.endsWith(':' + port) ? ':' + port : ''}` }
  }
  return { kind: 'other', name: String(span.name) }
}

export function readSpans(body: any): Span[] {
  const spans: Span[] = []
  for (const group of list(body?.resourceSpans)) {
    const service = (attributesOf(group?.resource?.attributes)('service.name') || 'unknown').slice(0, 100)
    for (const s of list(group?.scopeSpans).flatMap(scope => list(scope?.spans))) {
      const start = nanos(s?.startTimeUnixNano)
      const at = Number(start / 1000n) / 1000
      const duration = Number(nanos(s?.endTimeUnixNano) - start) / 1e6
      const traceId = String(s?.traceId).toLowerCase()
      if (!/^[0-9a-f]{32}$/.test(traceId) || !s.spanId || !(at > 0) || !(duration >= 0)) continue
      const get = attributesOf(s.attributes)
      const status = Number(get('http.response.status_code', 'http.status_code')) || undefined
      const { kind, name } = describe(s, get)
      spans.push({
        traceId, id: String(s.spanId).slice(0, 16), parentId: String(s.parentSpanId ?? '').slice(0, 16), service, kind, name: name.slice(0, 200),
        at, duration, status, failed: s.status?.code === 2 || (kind === 'request' && (status ?? 0) >= 500),
      })
    }
  }
  return spans
}
