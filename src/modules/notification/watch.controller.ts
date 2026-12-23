import type { Context, Reply } from '../http/router.ts'
import type { Watches } from './watch.service.ts'

/** The same five endpoints serve alert rules and uptime checks. */
export const createWatchController = (watches: Watches) => ({
  list: (): Reply => [200, watches.list()],
  save: ({ body }: Context): Reply => [200, watches.save(body)],
  test: async ({ body }: Context): Promise<Reply> => [200, await watches.test(Number(body?.id))],
  pause({ body }: Context): Reply {
    watches.pause(Number(body?.id), Boolean(body?.paused))
    return [200, {}]
  },
  remove({ body }: Context): Reply {
    watches.remove(Number(body?.id))
    return [200, {}]
  },
})
