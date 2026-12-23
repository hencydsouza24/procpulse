// The shape the HTTP server and its feature modules share.
import type { User } from './users.ts'

/**
 * One authenticated /api request. The server has already checked the login, and for anything
 * other than GET that the user is an admin and the body is JSON.
 */
export type ApiContext = { method: string; path: string; url: URL; user: User; body: any }
/** Return [status, body], or undefined when the path is not yours. */
export type ApiHandler = (ctx: ApiContext) => [number, unknown] | undefined | Promise<[number, unknown] | undefined>
