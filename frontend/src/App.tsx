import { useMemo, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WagmiProvider } from 'wagmi'
import { createWagmiConfig } from './config/wagmi'
import { Layout } from './components/Layout'
import { Dashboard } from './pages/Dashboard'
import { CreateLoan } from './pages/CreateLoan'
import { LoanDetail } from './pages/LoanDetail'
import { Market } from './pages/Market'
import { OracleAdmin } from './pages/OracleAdmin'

const queryClient = new QueryClient()

export default function App() {
  const [accountIndex, setAccountIndex] = useState(0)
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
