import type { Context, Reply } from '../http/router.ts'
import type { DashboardService } from './dashboard.service.ts'

export const createDashboardController = (dashboards: DashboardService) => ({
  list: async (): Promise<Reply> => [200, await dashboards.list()],
  read: async ({ number, span }: Context): Promise<Reply> => [200, await dashboards.read(number('id') ?? NaN, span())],
  save: async ({ body }: Context): Promise<Reply> => [200, await dashboards.save(body)],
  async remove({ body }: Context): Promise<Reply> {
    await dashboards.remove(Number(body?.id))
    return [200, {}]
  },
})
