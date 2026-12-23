// Sends messages to webhooks, email and PagerDuty, and remembers what was already said.
import { createTransport } from 'nodemailer'
import type { Store } from '../store/store.service.ts'

export type SmtpOptions = { url: string; from: string }
/** Where a message goes. Headers are a JSON object, for webhooks that need a token. */
export type Channel = { webhook: string; email: string; headers: string; pagerduty: string }
export type Subject = { server: string; process: string; processId: number }

export const PAGERDUTY_URL = 'https://events.pagerduty.com/v2/enqueue'

export function createNotifier({ addEvent }: Store, smtp?: SmtpOptions, pagerDutyUrl = PAGERDUTY_URL) {
  const mailer = smtp && createTransport(smtp.url)
  // shortcut: alert state lives in memory, so a restart can repeat an alert that is still true.
  const state = new Map<string, { alerted: boolean; sentAt: number; since?: number }>()

  const post = async (url: string, body: unknown, headers = {}) => {
    const response = await fetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) })
    await response.body?.cancel()
    if (!response.ok) return `HTTP ${response.status}`
  }
  /** Sends to every destination. Resolves to what went wrong, one line each. */
  const deliver = async (to: Channel, text: string, incident?: { key: string; source: string; isOver: boolean }) => {
    const attempts: [string, Promise<unknown>][] = []
    if (to.webhook) attempts.push(['webhook', post(to.webhook, { text }, JSON.parse(to.headers))])
    if (to.email && mailer) attempts.push(['email', mailer.sendMail({ from: smtp!.from, to: to.email, subject: text.slice(0, 150), text }).then(() => undefined)])
    if (to.pagerduty) {
      const { key = 'procpulse test', source = 'procpulse', isOver = false } = incident ?? {}
      attempts.push(['PagerDuty', post(pagerDutyUrl, {
        routing_key: to.pagerduty, event_action: isOver ? 'resolve' : 'trigger', dedup_key: key,
        payload: { summary: text.slice(0, 1000), source, severity: 'error' },
      })])
    }
    // Error details are left out: they can contain the webhook address or mail login, which are secrets.
    const results = await Promise.all(attempts.map(async ([how, sent]) => {
      const problem = await sent.catch(() => 'could not be sent')
      return problem ? [`${how}: ${problem}`] : []
    }))
    return results.flat()
  }
  const notify = (to: Channel, text: string, subject: Subject, key: string, isOver = false) => {
    addEvent({ at: Date.now(), ...subject, type: 'alert', message: text })
    void deliver(to, text, { key: `procpulse ${key}`, source: subject.server, isOver }).then(problems => problems.forEach(p => console.warn(`alert delivery failed, ${p}`)))
  }

  return {
    hasEmail: Boolean(mailer),
    deliver,
    /** Sends when something starts failing, at most once per cooldown, and once when it recovers. True when it just fired. */
    report(key: string, failing: boolean, to: Channel & { cooldown?: number; hold?: number }, text: string, subject: Subject) {
      const s = state.get(key) ?? { alerted: false, sentAt: 0 }
      state.set(key, s)
      s.since = failing ? s.since ?? Date.now() : undefined
      if (failing && Date.now() - s.since! >= (to.hold ?? 0) * 1000 && !s.alerted && Date.now() - s.sentAt >= (to.cooldown ?? 0) * 1000) {
        Object.assign(s, { alerted: true, sentAt: Date.now() })
        notify(to, text, subject, key)
        return true
      }
      if (!failing && s.alerted) {
        s.alerted = false
        notify(to, 'Recovered: ' + text, subject, key, true)
      }
      return false
    },
    /** For a moment, not a state: no recovery, one message per cooldown. True when it was sent. */
    reportMoment(key: string, to: Channel & { cooldown: number }, text: string, subject: Subject) {
      if (Date.now() - (state.get(key)?.sentAt ?? 0) < to.cooldown * 1000) return false
      state.set(key, { alerted: false, sentAt: Date.now() })
      notify(to, text, subject, key)
      return true
    },
    /** After a change, what was already reported no longer counts. */
    forget(prefix: string) {
      for (const key of state.keys()) if (key === prefix || key.startsWith(prefix + ' ')) state.delete(key)
    },
  }
}
export type Notifier = ReturnType<typeof createNotifier>
