export function NotDeployed() {
  return (
    <div className="mx-auto max-w-xl rounded-xl border border-line bg-panel p-8 text-center shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Contracts</p>
      <h1 className="mt-3 text-2xl font-semibold text-ink">Not deployed yet</h1>
      <p className="mt-3 text-sm leading-relaxed text-ink-muted">
        Expected file <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs">contracts/deployments/localhost.json</code>{' '}
        is missing. Start a local Hardhat node, run the WS5 deploy script, then refresh this page.
      </p>
      <pre className="mt-6 overflow-x-auto rounded-lg bg-ink p-4 text-left font-mono text-xs text-accent-soft">
{`{
  "network": "localhost",
  "chainId": 31337,
  "contracts": {
    "MockUSDC": "0x...",
    "CollateralRegistry": "0x...",
    "ValuationOracle": "0x...",
    "LoanFactory": "0x...",
    "ShareMarket": "0x..."
  }
}`}
      </pre>
    </div>
  )
}
