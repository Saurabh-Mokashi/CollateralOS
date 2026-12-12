import { useEffect, useState } from 'react'
import { useBlock } from 'wagmi'
import { formatDuration } from '../lib/format'

const BLOCK_REFETCH_MS = 3_000

export function useCureCountdown(cureDeadline: bigint | number | undefined) {
  const { data: block } = useBlock({
    watch: true,
    query: { refetchInterval: BLOCK_REFETCH_MS },
  })
  const blockTimestamp =
    block?.timestamp !== undefined ? Number(block.timestamp) : undefined

  const [localNow, setLocalNow] = useState(() => Math.floor(Date.now() / 1000))
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const id = window.setInterval(() => setLocalNow(Math.floor(Date.now() / 1000)), 1_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    if (blockTimestamp === undefined) return
    const local = Math.floor(Date.now() / 1000)
    setLocalNow(local)
    setOffset(blockTimestamp - local)
  }, [blockTimestamp])

  if (cureDeadline === undefined || cureDeadline === 0n || cureDeadline === 0) {
    return { remaining: 0, label: null as string | null, expired: false }
  }

  const chainNow = localNow + offset
  const remaining = Math.max(0, Number(cureDeadline) - chainNow)
  return {
    remaining,
    label: remaining > 0 ? formatDuration(remaining) : 'Expired',
    expired: remaining <= 0,
  }
}
