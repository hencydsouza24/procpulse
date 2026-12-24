import { ApiError } from '../errors/ApiError.ts'
import type { Context, Reply } from '../http/router.ts'
import type { Monitor } from './monitor.service.ts'

const target = (body: any) => [String(body?.server), Number(body?.id)] as const

export const createMonitorController = (monitor: Monitor) => ({
  servers: (): Reply => [200, monitor.servers()],
  async process({ text, number, span }: Context): Promise<Reply> {
    const found = await monitor.process(text('server') ?? '', number('id') ?? NaN, span())
    if (!found) throw new ApiError(404, 'no such process')
    return [200, found]
  },
  async remove({ body }: Context): Promise<Reply> {
    await monitor.remove(String(body?.name), Boolean(body?.deleteHistory))
    return [200, {}]
  },
  async control({ body, user }: Context): Promise<Reply> {
    const [server, id] = target(body)
    const action = String(body?.action)
    return [200, await monitor.audited(user.name, server, id, action.slice(0, 20), () => monitor.control(server, id, action))]
  },
  settings: async ({ text, number }: Context): Promise<Reply> => [200, await monitor.settings(text('server') ?? '', number('id') ?? NaN)],
  async configure({ body, user }: Context): Promise<Reply> {
    const [server, id] = target(body)
    const what = `settings ${JSON.stringify(body?.settings ?? null).slice(0, 200)}`
    return [200, await monitor.audited(user.name, server, id, what, () => monitor.configure(server, id, body?.settings))]
  },
  async action({ body, user }: Context): Promise<Reply> {
    const [server, id] = target(body)
    const name = String(body?.name)
    return [200, await monitor.audited(user.name, server, id, `action ${name.slice(0, 60)}`, () => monitor.action(server, id, name))]
  },
  async profile({ body, user }: Context): Promise<Reply> {
    const [server, id] = target(body)
    const type = body?.type === 'heap' ? 'heap' : 'cpu'
    const seconds = Math.min(Math.max(Number(body?.seconds) || 10, 1), 60)
    return [200, await monitor.audited(user.name, server, id, `${type} profile`, () => monitor.profile(server, id, type, seconds))]
  },
})
