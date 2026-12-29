export type SyncTrigger = 'automatic' | 'manual' | 'connect' | 'disconnect' | 'discard' | 'reconnect'
type Outcome = 'clean' | 'pending' | 'retry' | 'paused'
type Run = (trigger: SyncTrigger, signal: AbortSignal) => Promise<Outcome>

const debounceMs = 200
const maxWaitMs = 1_000
const maxRetryMs = 300_000
const foregroundGapMs = 2_000

// A single timer owns both batching and backoff. Edits during a request are
// reconciled at commit and get one more pass if they missed the snapshot.
export class SyncQueue {
  private readonly run: Run
  private current?: Promise<void>
  private controller?: AbortController
  private timer?: ReturnType<typeof setTimeout>
  private firstEdit?: number
  private edited = false
  private retryCount = 0
  private paused = false
  private lastStart = -Infinity
  private stops = 0

  constructor(run: Run) {
    this.run = run
  }

  edit() {
    if (this.paused || this.retryCount) return
    if (this.current) {
      this.edited = true
      return
    }
    this.firstEdit ??= Date.now()
    this.schedule(Math.min(debounceMs, this.firstEdit + maxWaitMs - Date.now()))
  }

  // Polls respect pauses and backoff. Returning to the app retries immediately.
  foreground(activated = false) {
    if (this.current || Date.now() - this.lastStart < foregroundGapMs) return
    if (!activated && (this.paused || this.timer)) return
    void this.request()
  }

  request(trigger: SyncTrigger = 'automatic'): Promise<void> {
    if (this.current) {
      if (trigger === 'automatic') return this.current
      // A user action must not be swallowed by a background pass.
      const stops = this.stops
      return this.current.then(() => stops === this.stops ? this.request(trigger) : undefined)
    }
    clearTimeout(this.timer)
    this.timer = undefined
    this.firstEdit = undefined
    this.edited = false
    this.lastStart = Date.now()
    this.paused = false
    const controller = new AbortController()
    this.controller = controller
    this.current = Promise.resolve().then(async () => {
      if (controller.signal.aborted) return
      let outcome: Outcome = 'paused'
      try {
        outcome = await this.run(trigger, controller.signal)
      } finally {
        if (!controller.signal.aborted) this.finish(outcome)
      }
    })
    return this.current
  }

  private finish(outcome: Outcome) {
    this.current = undefined
    this.controller = undefined
    if (outcome === 'retry') {
      this.schedule(Math.min(maxRetryMs, 5_000 * 2 ** this.retryCount++))
      return
    }
    this.retryCount = 0
    this.paused = outcome === 'paused'
    if (outcome === 'pending' || this.edited) this.edit()
  }

  private schedule(delay: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.request()
    }, delay)
  }

  stop() {
    this.stops++
    this.controller?.abort()
    this.controller = undefined
    this.current = undefined
    clearTimeout(this.timer)
    this.timer = undefined
    this.firstEdit = undefined
    this.retryCount = 0
    this.paused = true
  }
}
