import { ApiError } from '../errors/ApiError.ts'
import type { Context, Reply } from '../http/router.ts'
import type { TraceService } from './trace.service.ts'

export const createTraceController = (traces: TraceService) => ({
  operations: ({ span, text }: Context): Reply => [200, traces.operations(span(), text('service'))],
  map: ({ span }: Context): Reply => [200, traces.map(span())],
  list: ({ span, text }: Context): Reply => [200, traces.list(span(), { service: text('service'), name: text('name'), show: text('show'), ids: text('ids')?.split(',') })],
  read({ text }: Context): Reply {
    const trace = traces.read(text('id') ?? '')
    if (!trace) throw new ApiError(404, 'this request was not kept, or is older than a week')
    return [200, trace]
  },
})
