import type { AuthService } from '../auth/auth.service.ts'
import type { Oidc } from '../auth/oidc.service.ts'
import { ApiError } from '../errors/ApiError.ts'
import type { Context, Reply } from '../http/router.ts'
import type { Users } from './user.service.ts'

export const createUserController = (users: Users, auth: AuthService, oidc?: Oidc) => ({
  list: async (): Promise<Reply> => [200, [
    ...(await users.list()).map(u => ({ ...u, source: 'password' })),
    ...(oidc?.people() ?? []).map(u => ({ ...u, source: 'sso' })),
  ]],
  async save({ body, user }: Context): Promise<Reply> {
    const name = String(body?.name ?? '')
    if (name === user.name && body?.role !== 'admin') throw new ApiError(400, 'you cannot remove your own admin role')
    await users.save(name, String(body?.password ?? ''), body?.role)
    auth.signOutUser(name)
    return [200, {}]
  },
  async remove({ body, user }: Context): Promise<Reply> {
    const name = String(body?.name ?? '')
    if (name === user.name) throw new ApiError(400, 'you cannot delete yourself')
    await users.remove(name)
    auth.signOutUser(name)
    return [200, {}]
  },
})
