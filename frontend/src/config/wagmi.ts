import { http, createConfig } from 'wagmi'
import { hardhat } from 'wagmi/chains'
import { mock } from 'wagmi/connectors'
import { DEMO_ACCOUNTS } from './hardhatAccounts'

export const hardhatChain = {
  ...hardhat,
  id: 31337,
  name: 'Hardhat Local',
  rpcUrls: {
    default: { http: ['http://127.0.0.1:8545'] },
  },
} as const

export function createWagmiConfig(accountIndex: number) {
  const account = DEMO_ACCOUNTS[accountIndex] ?? DEMO_ACCOUNTS[0]
  return createConfig({
    chains: [hardhatChain],
    connectors: [
      mock({
        accounts: [account.address],
        features: {
          defaultConnected: true,
          reconnect: true,
        },
      }),
    ],
    transports: {
      [hardhatChain.id]: http('http://127.0.0.1:8545'),
    },
  })
}
