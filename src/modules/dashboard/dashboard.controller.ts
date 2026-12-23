import type { Context, Reply } from '../http/router.ts'
import type { DashboardService } from './dashboard.service.ts'

export const createDashboardController = (dashboards: DashboardService) => ({
  list: (): Reply => [200, dashboards.list()],
  read: ({ number, range }: Context): Reply => [200, dashboards.read(number('id') ?? NaN, range())],
  save: ({ body }: Context): Reply => [200, dashboards.save(body)],
  remove({ body }: Context): Reply {
    dashboards.remove(Number(body?.id))
    return [200, {}]
  },
})
