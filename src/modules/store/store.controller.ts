import { ApiError } from '../errors/ApiError.ts'
import type { Context, Reply } from '../http/router.ts'
import type { Store } from './store.service.ts'

export const createStoreController = (store: Store) => ({
  events: async (): Promise<Reply> => [200, await store.events()],
  trends: async ({ span }: Context): Promise<Reply> => [200, await store.trends(span())],
  issues: async (): Promise<Reply> => [200, await store.issues()],
  logs: async ({ text, number }: Context): Promise<Reply> => [200, await store.logs({
    server: text('server'), pid: number('id'), search: text('q'), after: number('after'), until: number('until'), limit: number('limit') || undefined,
  })],
  profiles: async (): Promise<Reply> => [200, await store.profiles()],
  async removeProfile({ body }: Context): Promise<Reply> {
    await store.removeProfile(Number(body?.id))
    return [200, {}]
  },
  async downloadProfile({ res, number }: Context): Promise<Reply> {
    const profile = await store.profile(number('id') ?? 0)
    if (!profile) throw new ApiError(404, 'no such profile')
    const file = `${profile.process}.${profile.type}`.replace(/[^\w.-]/g, '_')
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${file}"` }).end(profile.data)
  },
})
