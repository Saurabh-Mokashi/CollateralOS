import type { Address } from 'viem'
import { useWriteContract, useWaitForTransactionReceipt } from 'wagmi'
import { abis } from '../config/contracts'
import { shortAddress } from '../config/hardhatAccounts'
import { formatShares, formatUsdc } from '../lib/format'

export type HolderRow = {
  address: Address
  balance: bigint
  pending: bigint
}

type Props = {
  holders: HolderRow[]
  vault: Address
  connected?: Address
  onClaimed?: () => void
}

export function HoldersTable({ holders, vault, connected, onClaimed }: Props) {
  const { writeContractAsync, data: hash, isPending } = useWriteContract()
  const { isLoading: confirming } = useWaitForTransactionReceipt({
    hash,
    query: {
      enabled: !!hash,
    },
  })

  async function claim() {
    await writeContractAsync({
      address: vault,
      abi: abis.LoanVault,
      functionName: 'claim',
    })
    onClaimed?.()
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="border-b border-line px-5 py-4">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
          Share holders
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              <th className="px-5 py-3 font-semibold">Address</th>
              <th className="px-5 py-3 font-semibold">Balance</th>
              <th className="px-5 py-3 font-semibold">Pending</th>
              <th className="px-5 py-3 font-semibold">Action</th>
            </tr>
          </thead>
          <tbody>
            {holders.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-8 text-ink-muted">
                  No holders yet.
                </td>
              </tr>
            ) : (
              holders.map((h) => {
                const isYou = connected && h.address.toLowerCase() === connected.toLowerCase()
                return (
                  <tr key={h.address} className="border-t border-line">
                    <td className="px-5 py-3 font-mono text-xs">
                      {shortAddress(h.address)}
                      {isYou ? (
                        <span className="ml-2 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                          you
                        </span>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums">
                      {formatShares(h.balance)}
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums">
                      {formatUsdc(h.pending)}
                    </td>
                    <td className="px-5 py-3">
                      {isYou && h.pending > 0n ? (
                        <button
                          type="button"
                          onClick={() => void claim()}
                          disabled={isPending || confirming}
                          className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                        >
                          {isPending || confirming ? 'Claiming…' : 'Claim'}
                        </button>
                      ) : (
                        <span className="text-ink-muted">-</span>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
