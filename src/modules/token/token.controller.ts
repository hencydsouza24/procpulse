import type { Context, Reply } from '../http/router.ts'
import type { TokenService } from './token.service.ts'

export const createTokenController = (tokens: TokenService) => ({
  list: async (): Promise<Reply> => [200, await tokens.list()],
  create: async ({ body }: Context): Promise<Reply> => [200, await tokens.create(body)],
  async remove({ body }: Context): Promise<Reply> {
    await tokens.remove(Number(body?.id))
    return [200, {}]
  },
})
