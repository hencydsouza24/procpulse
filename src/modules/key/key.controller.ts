import type { AgentGateway } from '../agent/agent.gateway.ts'
import type { Context, PublicContext, Reply } from '../http/router.ts'
import type { KeyService } from './key.service.ts'

export const createKeyController = (keys: KeyService, gateway: AgentGateway, publicUrl?: string) => ({
  list: (): Reply => [200, keys.list()],
  create: ({ body }: Context): Reply => [200, keys.create(body?.label)],
  remove({ body }: Context): Reply {
    const publicKey = String(body?.publicKey)
    keys.remove(publicKey)
    gateway.disconnect(publicKey)
    return [200, {}]
  },
  /** What a PM2 agent asks first: is my key good, and where do I connect. */
  verify({ req, body }: PublicContext): Reply {
    if (!keys.check(body?.public_id, body?.private_id)) return [401, { msg: 'unknown key' }]
    const base = publicUrl || `http://${req.headers.host}`
    return [200, { active: true, endpoints: { ws: base.replace(/^http/, 'ws') + '/agent' } }]
  },
})
