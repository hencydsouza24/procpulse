import { ApiError } from '../errors/ApiError.ts'
import type { Context, Reply } from '../http/router.ts'
import type { TraceService } from './trace.service.ts'

export const createTraceController = (traces: TraceService) => ({
  operations: async ({ span, text }: Context): Promise<Reply> => [200, await traces.operations(span(), text('service'))],
  map: async ({ span }: Context): Promise<Reply> => [200, await traces.map(span())],
  list: async ({ span, text }: Context): Promise<Reply> => [200, await traces.list(span(), { service: text('service'), name: text('name'), show: text('show'), ids: text('ids')?.split(',') })],
  async read({ text }: Context): Promise<Reply> {
    const trace = await traces.read(text('id') ?? '')
    if (!trace) throw new ApiError(404, 'this request was not kept, or is older than a week')
    return [200, trace]
  },
})
