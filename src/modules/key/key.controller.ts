import type { AgentGateway } from '../agent/agent.gateway.ts'
import type { Context, PublicContext, Reply } from '../http/router.ts'
import type { KeyService } from './key.service.ts'

export const createKeyController = (keys: KeyService, gateway: AgentGateway, publicUrl?: string) => ({
  list: async (): Promise<Reply> => [200, await keys.list()],
  create: async ({ body }: Context): Promise<Reply> => [200, await keys.create(body?.label)],
  async remove({ body }: Context): Promise<Reply> {
    const publicKey = String(body?.publicKey)
    await keys.remove(publicKey)
    gateway.disconnect(publicKey)
    return [200, {}]
  },
  /** What a PM2 agent asks first: is my key good, and where do I connect. */
  async verify({ req, body }: PublicContext): Promise<Reply> {
    if (!await keys.check(body?.public_id, body?.private_id)) return [401, { msg: 'unknown key' }]
    const base = publicUrl || `http://${req.headers.host}`
    return [200, { active: true, endpoints: { ws: base.replace(/^http/, 'ws') + '/agent' } }]
  },
})
