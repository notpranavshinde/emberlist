import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SyncQueue } from './autoSync'

type Run = ConstructorParameters<typeof SyncQueue>[0]
type Outcome = Awaited<ReturnType<Run>>

function deferredOutcome() {
  let resolve!: (outcome: Outcome) => void
  const promise = new Promise<Outcome>(complete => { resolve = complete })
  return { promise, resolve }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(0)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('sync queue', () => {
  it('batches edits until the workspace has been quiet for 200 milliseconds', async () => {
    const run = vi.fn<Run>().mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    queue.edit()
    await vi.advanceTimersByTimeAsync(100)
    queue.edit()
    await vi.advanceTimersByTimeAsync(199)
    expect(run).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledExactlyOnceWith('automatic', expect.any(AbortSignal))
  })

  it('starts a pass within one second even during continuous edits', async () => {
    const run = vi.fn<Run>().mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    queue.edit()
    for (let elapsed = 100; elapsed < 1_000; elapsed += 100) {
      await vi.advanceTimersByTimeAsync(100)
      queue.edit()
    }
    await vi.advanceTimersByTimeAsync(99)
    expect(run).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('shares an active pass and runs one follow-up for edits made during it', async () => {
    const active = deferredOutcome()
    const run = vi.fn<Run>().mockReturnValueOnce(active.promise).mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    const first = queue.request('manual')
    await vi.advanceTimersByTimeAsync(0)
    expect(queue.request()).toBe(first)
    expect(run).toHaveBeenCalledExactlyOnceWith('manual', expect.any(AbortSignal))
    queue.edit()
    queue.edit()

    active.resolve('clean')
    await first
    await vi.advanceTimersByTimeAsync(1_500)
    expect(run).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenLastCalledWith('automatic', expect.any(AbortSignal))
    await vi.runOnlyPendingTimersAsync()
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('schedules another pass when the completed pass reports pending data', async () => {
    const run = vi.fn<Run>().mockResolvedValueOnce('pending').mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    await queue.request('manual')
    await vi.advanceTimersByTimeAsync(1_500)

    expect(run).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenLastCalledWith('automatic', expect.any(AbortSignal))
  })

  it('backs off on transient failures even if the workspace is edited', async () => {
    const run = vi.fn<Run>().mockResolvedValueOnce('retry').mockResolvedValueOnce('retry').mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    await queue.request('manual')
    queue.edit()
    await vi.advanceTimersByTimeAsync(4_999)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledTimes(2)

    queue.foreground()
    await vi.advanceTimersByTimeAsync(9_999)
    expect(run).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledTimes(3)

    queue.edit()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(run).toHaveBeenCalledTimes(4)
  })

  it('limits foreground requests and keeps an existing edit timer', async () => {
    const run = vi.fn<Run>().mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    queue.foreground()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1_000)
    queue.foreground()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(8_000)

    queue.edit()
    await vi.advanceTimersByTimeAsync(100)
    queue.foreground()
    await vi.advanceTimersByTimeAsync(99)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('pauses background work until explicitly requested after a permanent failure', async () => {
    const run = vi.fn<Run>().mockResolvedValueOnce('paused').mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    await queue.request()
    queue.edit()
    await vi.advanceTimersByTimeAsync(30_000)
    queue.foreground()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)

    await queue.request('reconnect')
    expect(run).toHaveBeenLastCalledWith('reconnect', expect.any(AbortSignal))
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('runs a user action after the background pass it arrived during', async () => {
    const active = deferredOutcome()
    const run = vi.fn<Run>().mockReturnValueOnce(active.promise).mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    void queue.request()
    const action = queue.request('disconnect')
    active.resolve('clean')
    await action

    expect(run.mock.calls.map(([trigger]) => trigger)).toEqual(['automatic', 'disconnect'])
  })

  it('retries at once when the app is reactivated during a backoff or pause', async () => {
    const run = vi.fn<Run>().mockResolvedValueOnce('retry').mockResolvedValueOnce('paused').mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    await queue.request()
    await vi.advanceTimersByTimeAsync(2_000)
    queue.foreground(true)
    await vi.advanceTimersByTimeAsync(2_000)
    queue.foreground()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(2)
    queue.foreground(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('clears timers and aborts an active pass when stopped', async () => {
    const active = deferredOutcome()
    const run = vi.fn<Run>().mockReturnValueOnce(active.promise).mockResolvedValue('clean')
    const queue = new SyncQueue(run)

    queue.edit()
    queue.stop()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(run).not.toHaveBeenCalled()

    const first = queue.request('manual')
    await vi.advanceTimersByTimeAsync(0)
    const [, signal] = run.mock.calls[0]
    queue.stop()
    expect(signal.aborted).toBe(true)
    active.resolve('retry')
    await first
    await vi.advanceTimersByTimeAsync(30_000)
    expect(run).toHaveBeenCalledTimes(1)

    await queue.request('manual')
    expect(run).toHaveBeenCalledTimes(2)
  })
})
