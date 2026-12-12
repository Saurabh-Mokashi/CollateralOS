import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const artifacts = path.join(root, 'contracts/artifacts/contracts')
const out = path.join(root, 'frontend/src/abis')

const map = {
  AssetBackedLoan: 'core/AssetBackedLoan.sol/AssetBackedLoan.json',
  LoanVault: 'core/LoanVault.sol/LoanVault.json',
  LoanFactory: 'core/LoanFactory.sol/LoanFactory.json',
  LoanShareToken: 'core/LoanShareToken.sol/LoanShareToken.json',
  CollateralRegistry: 'registry/CollateralRegistry.sol/CollateralRegistry.json',
  ValuationOracle: 'oracle/ValuationOracle.sol/ValuationOracle.json',
  MockUSDC: 'mocks/MockUSDC.sol/MockUSDC.json',
  ShareMarket: 'market/ShareMarket.sol/ShareMarket.json',
}

fs.mkdirSync(out, { recursive: true })
for (const [name, rel] of Object.entries(map)) {
  const full = path.join(artifacts, rel)
  if (!fs.existsSync(full)) {
    console.error(`Missing artifact: ${full} (run npx hardhat compile in contracts/)`)
    process.exit(1)
  }
  const abi = JSON.parse(fs.readFileSync(full, 'utf8')).abi
  fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify(abi, null, 2))
  console.log(`wrote ${name}.json (${abi.length} entries)`)
}
