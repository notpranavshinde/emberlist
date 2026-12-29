import { afterEach, expect, it, vi } from 'vitest'
import { listenForChanges } from './workspaceEvents'

afterEach(() => vi.unstubAllGlobals())

it('catches up on connection and accepts events split across transport chunks', async () => {
  const changed = vi.fn()
  const stream = new ReadableStream({
    start(controller) {
      for (const text of ['retry: 1500\ndata: ready\n\n', ': heartbeat\n\nda', 'ta: changed\n\n']) {
        controller.enqueue(new TextEncoder().encode(text))
      }
      controller.close()
    },
  })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream' },
  })))
  expect(await listenForChanges('owner', changed, new AbortController().signal)).toBe(true)
  expect(changed).toHaveBeenCalledTimes(2)
})

it('falls back to polling when notifications are disabled', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
  const changed = vi.fn()
  expect(await listenForChanges('owner', changed, new AbortController().signal)).toBe(false)
  expect(changed).not.toHaveBeenCalled()
})
