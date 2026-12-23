import { ApiError } from '../errors/ApiError.ts'
import type { Context, Reply } from '../http/router.ts'
import type { Store } from './store.service.ts'

export const createStoreController = (store: Store) => ({
  events: (): Reply => [200, store.events()],
  trends: ({ span }: Context): Reply => [200, store.trends(span())],
  issues: (): Reply => [200, store.issues()],
  logs: ({ text, number }: Context): Reply => [200, store.logs({
    server: text('server'), pid: number('id'), search: text('q'), after: number('after'), until: number('until'), limit: number('limit') || undefined,
  })],
  profiles: (): Reply => [200, store.profiles()],
  removeProfile({ body }: Context): Reply {
    store.removeProfile(Number(body?.id))
    return [200, {}]
  },
  downloadProfile({ res, number }: Context): Reply {
    const profile = store.profile(number('id') ?? 0)
    if (!profile) throw new ApiError(404, 'no such profile')
    const file = `${profile.process}.${profile.type}`.replace(/[^\w.-]/g, '_')
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${file}"` }).end(profile.data)
  },
})
