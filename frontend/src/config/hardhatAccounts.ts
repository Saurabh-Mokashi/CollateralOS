import { privateKeyToAccount } from 'viem/accounts'
import type { Address } from 'viem'

/** Well-known Hardhat mnemonic accounts (demo only, never use on mainnet). */
const CANONICAL_KEYS = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
  '0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6',
  '0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a',
  '0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba',
  '0x92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e',
  '0x4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356',
  '0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97',
  '0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6',
] as const

export const ACCOUNT_LABELS = [
  'Deployer / Oracle',
  'Borrower',
  'Lender A',
  'Lender B',
  'Lender C',
  'GPU Customer',
  'Investor D',
  'Liquidator',
  'Account 8',
  'Account 9',
] as const

export type DemoAccount = {
  index: number
  label: string
  address: Address
  privateKey: `0x${string}`
}

export const DEMO_ACCOUNTS: DemoAccount[] = CANONICAL_KEYS.map((privateKey, index) => {
  const account = privateKeyToAccount(privateKey)
  return {
    index,
    label: ACCOUNT_LABELS[index] ?? `Account ${index}`,
    address: account.address,
    privateKey,
  }
})

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}
