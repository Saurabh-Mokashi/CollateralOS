import { useEffect, useState } from 'react'
import { formatDuration } from '../lib/format'

export function useCureCountdown(cureDeadline: bigint | number | undefined) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))

  useEffect(() => {
    const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => window.clearInterval(id)
  }, [])

  if (cureDeadline === undefined || cureDeadline === 0n || cureDeadline === 0) {
    return { remaining: 0, label: null as string | null, expired: false }
  }

  const deadline = Number(cureDeadline)
  const remaining = Math.max(0, deadline - now)
  return {
    remaining,
    label: remaining > 0 ? formatDuration(remaining) : 'Expired',
    expired: remaining <= 0,
  }
}
