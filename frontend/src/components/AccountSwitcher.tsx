import { DEMO_ACCOUNTS, shortAddress } from '../config/hardhatAccounts'

type Props = {
  accountIndex: number
  onChange: (index: number) => void
}

export function AccountSwitcher({ accountIndex, onChange }: Props) {
  const current = DEMO_ACCOUNTS[accountIndex] ?? DEMO_ACCOUNTS[0]

  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="hidden text-ink-muted sm:inline">Wallet</span>
      <select
        value={accountIndex}
        onChange={(e) => onChange(Number(e.target.value))}
        className="max-w-[220px] rounded-lg border border-line bg-panel px-3 py-2 text-sm font-medium text-ink shadow-sm outline-none focus:border-accent"
      >
        {DEMO_ACCOUNTS.map((a) => (
          <option key={a.address} value={a.index}>
            {a.label} ({shortAddress(a.address)})
          </option>
        ))}
      </select>
      <span className="hidden font-mono text-xs text-ink-muted md:inline">
        {shortAddress(current.address)}
      </span>
    </label>
  )
}
