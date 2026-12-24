/** Runs a task again and again, never twice at once. A failure is logged and the next turn tries again. */
export function every(ms: number, task: () => unknown) {
  let running: Promise<void> | undefined
  const timer = setInterval(() => {
    running ??= (async () => { await task() })()
      .catch(error => console.error((error as Error).message))
      .finally(() => { running = undefined })
  }, ms)
  /** Resolves once a turn that had started is over. */
  return async () => {
    clearInterval(timer)
    await running
  }
}
