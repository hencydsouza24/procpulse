import type { Context, Reply } from '../http/router.ts'
import type { MetricService } from './metric.service.ts'

export const createMetricController = (metrics: MetricService) => ({
  list: (): Reply => [200, metrics.list()],
  read({ span, text }: Context): Reply {
    const ids = (text('ids') ?? '').split(',').map(Number).filter(Number.isInteger).slice(0, 20)
    return [200, metrics.read(ids, span())]
  },
})
