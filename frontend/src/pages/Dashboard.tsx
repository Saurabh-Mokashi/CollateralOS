import { Link } from 'react-router-dom'
import { useReadContract, useReadContracts } from 'wagmi'
import type { Address } from 'viem'
import { abis } from '../config/contracts'
import { useDeployments } from '../hooks/useDeployments'
import { NotDeployed } from '../components/NotDeployed'
import { StatusBadge } from '../components/StatusBadge'
import { formatBps, formatUsdc } from '../lib/format'
import { shortAddress } from '../config/hardhatAccounts'

function LoanRow({ address }: { address: Address }) {
  const { data } = useReadContracts({
    contracts: [
      { address, abi: abis.AssetBackedLoan, functionName: 'status' },
      { address, abi: abis.AssetBackedLoan, functionName: 'principal' },
      { address, abi: abis.AssetBackedLoan, functionName: 'currentLtvBps' },
      { address, abi: abis.AssetBackedLoan, functionName: 'vault' },
      { address, abi: abis.AssetBackedLoan, functionName: 'borrower' },
    ],
  })

  const status = data?.[0]?.result as number | undefined
  const principal = data?.[1]?.result as bigint | undefined
  const ltv = data?.[2]?.result as bigint | undefined
  const vault = data?.[3]?.result as Address | undefined
  const borrower = data?.[4]?.result as Address | undefined

  const { data: progressBps } = useReadContract({
    address: vault,
    abi: abis.LoanVault,
    functionName: 'fundingProgressBps',
    query: { enabled: !!vault },
  })

  return (
    <tr className="border-t border-line hover:bg-surface/70">
      <td className="px-5 py-4">
        <Link to={`/loans/${address}`} className="font-mono text-xs text-accent hover:underline">
          {shortAddress(address)}
        </Link>
        {borrower ? (
          <p className="mt-1 font-mono text-[11px] text-ink-muted">
            borrower {shortAddress(borrower)}
          </p>
        ) : null}
      </td>
      <td className="px-5 py-4">
        {status !== undefined ? <StatusBadge status={status} /> : '…'}
      </td>
      <td className="px-5 py-4 font-mono tabular-nums">
        {principal !== undefined ? formatUsdc(principal) : '…'}
      </td>
      <td className="px-5 py-4 font-mono tabular-nums">
        {ltv !== undefined ? formatBps(ltv) : status === 0 ? 'n/a' : '…'}
      </td>
      <td className="px-5 py-4 font-mono tabular-nums">
        {progressBps !== undefined ? formatBps(progressBps as bigint) : '…'}
      </td>
    </tr>
  )
}

export function Dashboard() {
  const { addresses, loading } = useDeployments()

  const { data: loans, isLoading } = useReadContract({
    address: addresses?.LoanFactory,
    abi: abis.LoanFactory,
    functionName: 'allLoans',
    query: { enabled: !!addresses?.LoanFactory },
  })

  if (loading) {
    return <p className="text-sm text-ink-muted">Loading deployments…</p>
  }
  if (!addresses) return <NotDeployed />

  const list = (loans as Address[] | undefined) ?? []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Book</p>
          <h2 className="mt-1 text-3xl font-semibold tracking-tight">Loan dashboard</h2>
          <p className="mt-2 max-w-xl text-sm text-ink-muted">
            Live loans from the factory. Status, principal, LTV, and funding progress.
          </p>
        </div>
        <Link
          to="/create"
          className="rounded-lg bg-ink px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Create loan
        </Link>
      </div>

      <div className="overflow-hidden rounded-xl border border-line bg-panel shadow-sm">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-surface text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              <th className="px-5 py-3 font-semibold">Loan</th>
              <th className="px-5 py-3 font-semibold">Status</th>
              <th className="px-5 py-3 font-semibold">Principal</th>
              <th className="px-5 py-3 font-semibold">LTV</th>
              <th className="px-5 py-3 font-semibold">Funding</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-ink-muted">
                  Loading loans…
                </td>
              </tr>
            ) : list.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-ink-muted">
                  No loans yet. Create one from an owned collateral NFT.
                </td>
              </tr>
            ) : (
              list.map((addr) => <LoanRow key={addr} address={addr} />)
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
