import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const [deployer] = await ethers.getSigners();
  const deployerAddr = await deployer.getAddress();

  console.log(`Deploying to ${network.name} (chainId ${network.config.chainId}) with ${deployerAddr}`);

  const usdc = await ethers.deployContract("MockUSDC");
  await usdc.waitForDeployment();

  const registry = await ethers.deployContract("CollateralRegistry");
  await registry.waitForDeployment();

  const oracle = await ethers.deployContract("ValuationOracle");
  await oracle.waitForDeployment();

  const loanImpl = await ethers.deployContract("AssetBackedLoan");
  await loanImpl.waitForDeployment();
  const vaultImpl = await ethers.deployContract("LoanVault");
  await vaultImpl.waitForDeployment();
  const shareImpl = await ethers.deployContract("LoanShareToken");
  await shareImpl.waitForDeployment();

  const factory = await ethers.deployContract("LoanFactory", [
    await loanImpl.getAddress(),
    await vaultImpl.getAddress(),
    await shareImpl.getAddress(),
    await registry.getAddress(),
    await oracle.getAddress(),
    await usdc.getAddress(),
    deployerAddr,
  ]);
  await factory.waitForDeployment();

  await registry.grantRole(await registry.REGISTRAR_ROLE(), deployerAddr);
  await registry.grantRole(await registry.LOAN_MANAGER_ROLE(), deployerAddr);
  await registry.grantRole(await registry.LOAN_MANAGER_ROLE(), await factory.getAddress());
  await oracle.grantRole(await oracle.UPDATER_ROLE(), deployerAddr);

  const shareMarket = await ethers.deployContract("ShareMarket", [await usdc.getAddress()]);
  await shareMarket.waitForDeployment();

  const chainId =
    typeof network.config.chainId === "number"
      ? network.config.chainId
      : Number((await ethers.provider.getNetwork()).chainId);

  const out = {
    network: network.name,
    chainId,
    contracts: {
      MockUSDC: await usdc.getAddress(),
      CollateralRegistry: await registry.getAddress(),
      ValuationOracle: await oracle.getAddress(),
      LoanFactory: await factory.getAddress(),
      ShareMarket: await shareMarket.getAddress(),
      AssetBackedLoanImplementation: await loanImpl.getAddress(),
      LoanVaultImplementation: await vaultImpl.getAddress(),
      LoanShareTokenImplementation: await shareImpl.getAddress(),
    },
    timestamp: new Date().toISOString(),
  };

  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${network.name}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");

  console.log(`Wrote ${file}`);
  console.log(JSON.stringify(out.contracts, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
