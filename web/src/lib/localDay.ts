import { addDays, startOfDay } from 'date-fns';

export function currentDayStart() {
  return startOfDay(Date.now()).getTime();
}

// Use local midnights, including on short and long days. Re-evaluate when
// a sleeping tab is restored or the system time zone has changed away from it.
export function subscribeToDay(notify: () => void) {
  let timer: number;
  function schedule() {
    window.clearTimeout(timer);
    const now = Date.now();
    timer = window.setTimeout(refresh, startOfDay(addDays(now, 1)).getTime() - now + 100);
  }
  function refresh() {
    schedule();
    notify();
  }

  schedule();
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', refresh);
  };
}
