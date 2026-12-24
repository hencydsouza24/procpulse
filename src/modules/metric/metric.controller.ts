import type { Context, Reply } from '../http/router.ts'
import type { MetricService } from './metric.service.ts'

export const createMetricController = (metrics: MetricService) => ({
  list: async (): Promise<Reply> => [200, await metrics.list()],
  async read({ span, text }: Context): Promise<Reply> {
    const ids = (text('ids') ?? '').split(',').map(Number).filter(Number.isInteger).slice(0, 20)
    return [200, await metrics.read(ids, span())]
  },
})
