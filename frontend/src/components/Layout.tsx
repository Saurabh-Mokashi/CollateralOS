import { NavLink, Outlet } from 'react-router-dom'
import { AccountSwitcher } from './AccountSwitcher'

const NAV = [
  { to: '/', label: 'Dashboard' },
  { to: '/create', label: 'Create loan' },
  { to: '/market', label: 'Market' },
  { to: '/oracle', label: 'Oracle admin' },
]

type Props = {
  accountIndex: number
  onAccountChange: (index: number) => void
}

export function Layout({ accountIndex, onAccountChange }: Props) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-line/80 bg-panel/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-8">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">
                Institutional desk
              </p>
              <h1 className="text-xl font-bold tracking-tight text-ink">CollateralOS</h1>
            </div>
            <nav className="hidden items-center gap-1 md:flex">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-2 text-sm font-medium transition ${
                      isActive
                        ? 'bg-ink text-white'
                        : 'text-ink-muted hover:bg-surface hover:text-ink'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>
          <AccountSwitcher accountIndex={accountIndex} onChange={onAccountChange} />
        </div>
        <nav className="flex gap-1 overflow-x-auto border-t border-line px-4 py-2 md:hidden">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${
                  isActive ? 'bg-ink text-white' : 'text-ink-muted'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  )
}
