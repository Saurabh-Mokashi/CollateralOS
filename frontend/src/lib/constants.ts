import { keccak256, toBytes } from 'viem'

export const GPU_H100 = keccak256(toBytes('GPU_H100'))

export const DEMO_DEFAULTS = {
  principalUsdc: '6000000',
  aprBps: 1100,
  numPeriods: 12,
  periodLength: 5 * 60,
  gracePeriod: 60,
  maxLtvBps: 8000,
  originationMaxLtvBps: 7000,
  curePeriod: 3 * 60,
  minTicketUsdc: '10000',
  reserveTargetUsdc: '100000',
  fundingWindowSeconds: 7 * 24 * 60 * 60,
} as const
