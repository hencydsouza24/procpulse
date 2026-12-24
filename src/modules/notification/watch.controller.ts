import type { Context, Reply } from '../http/router.ts'
import type { Watches } from './watch.service.ts'

/** The same five endpoints serve alert rules and uptime checks. */
export const createWatchController = (watches: Watches) => ({
  list: async (): Promise<Reply> => [200, await watches.list()],
  save: async ({ body }: Context): Promise<Reply> => [200, await watches.save(body)],
  test: async ({ body }: Context): Promise<Reply> => [200, await watches.test(Number(body?.id))],
  async pause({ body }: Context): Promise<Reply> {
    await watches.pause(Number(body?.id), Boolean(body?.paused))
    return [200, {}]
  },
  async remove({ body }: Context): Promise<Reply> {
    await watches.remove(Number(body?.id))
    return [200, {}]
  },
})
