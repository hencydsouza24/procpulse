import type { Context, Reply } from '../http/router.ts'
import type { AppService } from './app.service.ts'

export const createAppController = (apps: AppService) => ({
  list: async (): Promise<Reply> => [200, await apps.list()],
  read: async ({ text, span }: Context): Promise<Reply> => [200, await apps.read(text('name') ?? '', span(), text('instances')?.split(',') ?? [])],
})
