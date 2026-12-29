// Notifications carry no data. Each hint wakes the same revision-based pull
// used on activation. Keep polling independently in case the stream stalls.
export async function listenForChanges(accountId: string, changed: () => void, signal: AbortSignal) {
  const response = await fetch('/api/workspace?events=1', {
    cache: 'no-store', credentials: 'same-origin', signal,
    headers: { 'x-emberlist-account-id': accountId, Accept: 'text/event-stream' },
  })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.startsWith('text/event-stream')) {
    await response.body?.cancel()
    return false
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done || signal.aborted) return true
      const lines = (pending + value).split('\n')
      pending = lines.pop() ?? ''
      if (lines.some(line => line.startsWith('data:'))) changed()
    }
  } finally {
    reader.releaseLock()
  }
}

export function watchWorkspace(getAccount: () => string | undefined, onChange: () => void) {
  let stream: AbortController | undefined
  let owner: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function stop() {
    clearTimeout(timer)
    stream?.abort()
    stream = undefined
    owner = undefined
  }

  function refresh() {
    const account = document.hidden ? undefined : getAccount()
    if (account === owner) return
    stop()
    if (!account) return
    owner = account
    const controller = new AbortController()
    stream = controller
    void listenForChanges(account, onChange, controller.signal).catch(() => false).then(supported => {
      if (stream !== controller) return
      timer = setTimeout(() => {
        owner = undefined
        refresh()
      }, supported ? 1_500 : 300_000)
    })
  }

  document.addEventListener('visibilitychange', refresh)
  return { refresh, close() {
    document.removeEventListener('visibilitychange', refresh)
    stop()
  } }
}
