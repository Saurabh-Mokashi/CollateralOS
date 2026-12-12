import { useCureCountdown } from '../hooks/useCureCountdown'

export function CureCountdown({ cureDeadline }: { cureDeadline: bigint | undefined }) {
  const { label, expired, remaining } = useCureCountdown(cureDeadline)

  if (!cureDeadline || cureDeadline === 0n) return null

  return (
    <div
      className={`rounded-xl border p-5 ${
        expired ? 'border-danger/40 bg-danger-soft' : 'border-warn/40 bg-warn-soft'
      }`}
    >
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
        Cure period
      </p>
      <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-ink">
        {label}
      </p>
      <p className="mt-2 text-sm text-ink-muted">
        {expired
          ? 'Cure window has ended. Anyone may declare default.'
          : `${remaining}s remaining before default can be declared.`}
      </p>
    </div>
  )
}
