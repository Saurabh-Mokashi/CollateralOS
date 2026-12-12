import type { Address, Abi } from 'viem'
import AssetBackedLoanAbi from '../abis/AssetBackedLoan.json'
import LoanVaultAbi from '../abis/LoanVault.json'
import LoanFactoryAbi from '../abis/LoanFactory.json'
import LoanShareTokenAbi from '../abis/LoanShareToken.json'
import CollateralRegistryAbi from '../abis/CollateralRegistry.json'
import ValuationOracleAbi from '../abis/ValuationOracle.json'
import MockUSDCAbi from '../abis/MockUSDC.json'
import ShareMarketAbi from '../abis/ShareMarket.json'

/**
 * Expected shape written by contracts/scripts/deploy.ts (WS5):
 * contracts/deployments/<network>.json
 *
 * Example:
 * {
 *   "network": "localhost",
 *   "chainId": 31337,
 *   "contracts": {
 *     "MockUSDC": "0x...",
 *     "CollateralRegistry": "0x...",
 *     "ValuationOracle": "0x...",
 *     "LoanFactory": "0x...",
 *     "ShareMarket": "0x..."
 *   },
 *   "timestamp": "2026-..."
 * }
 */
export type DeploymentContracts = {
  MockUSDC: Address
  CollateralRegistry: Address
  ValuationOracle: Address
  LoanFactory: Address
  ShareMarket?: Address
  AssetBackedLoanImplementation?: Address
  LoanVaultImplementation?: Address
  LoanShareTokenImplementation?: Address
}

export type DeploymentsFile = {
  network: string
  chainId: number
  contracts: DeploymentContracts
  timestamp?: string
}

export const abis = {
  AssetBackedLoan: AssetBackedLoanAbi as Abi,
  LoanVault: LoanVaultAbi as Abi,
  LoanFactory: LoanFactoryAbi as Abi,
  LoanShareToken: LoanShareTokenAbi as Abi,
  CollateralRegistry: CollateralRegistryAbi as Abi,
  ValuationOracle: ValuationOracleAbi as Abi,
  MockUSDC: MockUSDCAbi as Abi,
  ShareMarket: ShareMarketAbi as Abi,
} as const

const deploymentModules = import.meta.glob('../../../contracts/deployments/*.json')

export async function loadDeployments(
  network: string = 'localhost',
): Promise<DeploymentsFile | null> {
  const key = `../../../contracts/deployments/${network}.json`
  const loader = deploymentModules[key]
  if (!loader) return null
  const mod = (await loader()) as { default: DeploymentsFile } | DeploymentsFile
  const data = 'default' in mod ? mod.default : mod
  if (!data?.contracts?.LoanFactory) return null
  return data
}

export function getContractAddresses(deployments: DeploymentsFile | null) {
  return deployments?.contracts ?? null
}
