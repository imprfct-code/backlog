import { useEffect, useState } from 'react'

export function useRefresh(minutes: number, enabled: boolean) {
  const [tick, setTick] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    const due = tick + minutes * 60_000
    function refresh() {
      if (!document.hidden && Date.now() >= due) setTick(Date.now())
    }
    const timer = setTimeout(refresh, Math.max(0, due - Date.now()))
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [minutes, enabled, tick])
  return tick
}
