import type { Context, Reply } from '../http/router.ts'
import type { AppService } from './app.service.ts'

export const createAppController = (apps: AppService) => ({
  list: (): Reply => [200, apps.list()],
  read: ({ text, span }: Context): Reply => [200, apps.read(text('name') ?? '', span(), text('instances')?.split(',') ?? [])],
})
