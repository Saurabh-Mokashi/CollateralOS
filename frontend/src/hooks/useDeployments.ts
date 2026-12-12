import { useEffect, useState } from 'react'
import { loadDeployments, type DeploymentsFile } from '../config/contracts'

export function useDeployments(network = 'localhost') {
  const [deployments, setDeployments] = useState<DeploymentsFile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    loadDeployments(network)
      .then((data) => {
        if (!cancelled) setDeployments(data)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [network])

  return { deployments, loading, addresses: deployments?.contracts ?? null }
}
