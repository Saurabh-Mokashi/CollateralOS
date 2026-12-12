import { useMemo, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WagmiProvider } from 'wagmi'
import { createWagmiConfig } from './config/wagmi'
import { DEMO_ACCOUNTS } from './config/hardhatAccounts'
import { Layout } from './components/Layout'
import { Dashboard } from './pages/Dashboard'
import { CreateLoan } from './pages/CreateLoan'
import { LoanDetail } from './pages/LoanDetail'
import { Market } from './pages/Market'
import { OracleAdmin } from './pages/OracleAdmin'

const queryClient = new QueryClient()
const ACCOUNT_STORAGE_KEY = 'collateralos.accountIndex'

function loadAccountIndex(): number {
  try {
    const stored = window.localStorage.getItem(ACCOUNT_STORAGE_KEY)
    if (stored === null) return 0
    const parsed = Number(stored)
    if (!Number.isInteger(parsed) || parsed < 0 || parsed >= DEMO_ACCOUNTS.length) return 0
    return parsed
  } catch {
    return 0
  }
}

export default function App() {
  const [accountIndex, setAccountIndexState] = useState(loadAccountIndex)
  const setAccountIndex = (index: number) => {
    setAccountIndexState(index)
    try {
      window.localStorage.setItem(ACCOUNT_STORAGE_KEY, String(index))
    } catch {
      // Ignore unavailable storage so the switcher still works in-session.
    }
  }
  const config = useMemo(() => createWagmiConfig(accountIndex), [accountIndex])

  return (
    <WagmiProvider key={accountIndex} config={config}>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Routes>
            <Route
              element={
                <Layout accountIndex={accountIndex} onAccountChange={setAccountIndex} />
              }
            >
              <Route index element={<Dashboard />} />
              <Route path="create" element={<CreateLoan />} />
              <Route path="loans/:address" element={<LoanDetail />} />
              <Route path="market" element={<Market />} />
              <Route path="oracle" element={<OracleAdmin />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </QueryClientProvider>
    </WagmiProvider>
  )
}
