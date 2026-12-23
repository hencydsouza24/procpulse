import type { Context, Reply } from '../http/router.ts'
import type { TokenService } from './token.service.ts'

export const createTokenController = (tokens: TokenService) => ({
  list: (): Reply => [200, tokens.list()],
  create: ({ body }: Context): Reply => [200, tokens.create(body)],
  remove({ body }: Context): Reply {
    tokens.remove(Number(body?.id))
    return [200, {}]
  },
})
