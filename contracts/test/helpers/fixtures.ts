import { ethers } from "hardhat";
import type { Signer } from "ethers";
import type {
  CollateralRegistry,
  MockUSDC,
  ValuationOracle,
  LoanFactory,
  AssetBackedLoan,
  LoanVault,
  LoanShareToken,
  ShareMarket,
} from "../../typechain-types";

export const GPU_H100 = ethers.keccak256(ethers.toUtf8Bytes("GPU_H100"));
export const USDC = (dollars: number | bigint) => BigInt(dollars) * 1_000_000n;

export interface DeployedContracts {
  usdc: MockUSDC;
  registry: CollateralRegistry;
  oracle: ValuationOracle;
  factory: LoanFactory;
  loanImpl: AssetBackedLoan;
  vaultImpl: LoanVault;
  shareImpl: LoanShareToken;
  shareMarket: ShareMarket;
  deployer: Signer;
  borrower: Signer;
  lenderA: Signer;
  lenderB: Signer;
  lenderC: Signer;
  customer: Signer;
}

export interface FundedLoan {
  loan: AssetBackedLoan;
  vault: LoanVault;
  shares: LoanShareToken;
  collateralId: bigint;
}

export interface LoanParamOverrides {
  principal?: bigint;
  aprBps?: number;
  numPeriods?: number;
  periodLength?: number;
  gracePeriod?: number;
  maxLtvBps?: number;
  originationMaxLtvBps?: number;
  curePeriod?: number;
  fundingDeadline?: number;
  minTicket?: bigint;
  reserveTarget?: bigint;
  purchaseValue?: bigint;
  deposits?: [bigint, bigint, bigint];
  activate?: boolean;
}

/**
 * Deploy MockUSDC, registry, oracle, loan implementations and factory; wire roles.
 *
 * Deployer keeps operational roles for local demos. Factory receives LOAN_MANAGER_ROLE.
 */
export async function deployAll(): Promise<DeployedContracts> {
  const [deployer, borrower, lenderA, lenderB, lenderC, customer] = await ethers.getSigners();

  const usdc = await ethers.deployContract("MockUSDC");
  await usdc.waitForDeployment();

  const shareMarket = await ethers.deployContract("ShareMarket", [await usdc.getAddress()]);
  await shareMarket.waitForDeployment();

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
    await deployer.getAddress(),
  ]);
  await factory.waitForDeployment();

  await registry.grantRole(await registry.REGISTRAR_ROLE(), await deployer.getAddress());
  await registry.grantRole(await registry.LOAN_MANAGER_ROLE(), await deployer.getAddress());
  await registry.grantRole(await registry.LOAN_MANAGER_ROLE(), await factory.getAddress());
  await oracle.grantRole(await oracle.UPDATER_ROLE(), await deployer.getAddress());

  return {
    usdc,
    registry,
    oracle,
    factory,
    loanImpl,
    vaultImpl,
    shareImpl,
    shareMarket,
    deployer,
    borrower,
    lenderA,
    lenderB,
    lenderC,
    customer,
  };
}

export async function mintDemoAsset(
  contracts: DeployedContracts,
  owner: Signer,
  purchaseValue: bigint = USDC(10_000_000)
): Promise<bigint> {
  const { registry } = contracts;
  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  const tx = await registry.mintAsset(await owner.getAddress(), {
    assetType: GPU_H100,
    externalId: "H100-Cluster-A17",
    purchaseValue,
    acquiredAt: now,
    usefulLife: 5 * 365 * 24 * 60 * 60,
    residualBps: 1500,
    docHash: ethers.keccak256(ethers.toUtf8Bytes("invoice-a17")),
  });
  const receipt = await tx.wait();
  const minted = receipt!.logs
    .map((l) => {
      try {
        return registry.interface.parseLog({ topics: [...l.topics], data: l.data });
      } catch {
        return null;
      }
    })
    .find((e) => e && e.name === "AssetMinted");
  return minted!.args.tokenId as bigint;
}

export async function createLoanOnly(
  contracts: DeployedContracts,
  overrides: LoanParamOverrides = {}
): Promise<FundedLoan> {
  const { registry, oracle, factory, usdc, borrower, lenderA, lenderB, lenderC } = contracts;

  const purchaseValue = overrides.purchaseValue ?? USDC(10_000_000);
  const collateralId = await mintDemoAsset(contracts, borrower, purchaseValue);

  await oracle.setMarketIndex(GPU_H100, 10_000);

  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  const principal = overrides.principal ?? USDC(6_000_000);
  const params = {
    collateralId,
    principal,
    aprBps: overrides.aprBps ?? 1100,
    numPeriods: overrides.numPeriods ?? 12,
    periodLength: overrides.periodLength ?? 30 * 24 * 60 * 60,
    gracePeriod: overrides.gracePeriod ?? 7 * 24 * 60 * 60,
    maxLtvBps: overrides.maxLtvBps ?? 8000,
    originationMaxLtvBps: overrides.originationMaxLtvBps ?? 7000,
    curePeriod: overrides.curePeriod ?? 14 * 24 * 60 * 60,
    fundingDeadline: overrides.fundingDeadline ?? now + 30 * 24 * 60 * 60,
    minTicket: overrides.minTicket ?? USDC(10_000),
    reserveTarget: overrides.reserveTarget ?? USDC(100_000),
    agreementHash: ethers.keccak256(ethers.toUtf8Bytes("loan-agreement")),
  };

  await registry.connect(borrower).approve(await factory.getAddress(), collateralId);
  const tx = await factory.connect(borrower).createLoan(params);
  const receipt = await tx.wait();
  const created = receipt!.logs
    .map((l) => {
      try {
        return factory.interface.parseLog({ topics: [...l.topics], data: l.data });
      } catch {
        return null;
      }
    })
    .find((e) => e && e.name === "LoanCreated");

  const loanAddr = created!.args.loan as string;
  const vaultAddr = created!.args.vault as string;
  const sharesAddr = created!.args.shares as string;

  const loan = await ethers.getContractAt("AssetBackedLoan", loanAddr);
  const vault = await ethers.getContractAt("LoanVault", vaultAddr);
  const shares = await ethers.getContractAt("LoanShareToken", sharesAddr);

  const deposits = overrides.deposits;
  if (deposits) {
    const lenders = [lenderA, lenderB, lenderC];
    for (let i = 0; i < 3; i++) {
      if (deposits[i] === 0n) continue;
      await usdc.mint(await lenders[i].getAddress(), deposits[i]);
      await usdc.connect(lenders[i]).approve(vaultAddr, deposits[i]);
      await vault.connect(lenders[i]).deposit(deposits[i]);
    }
  }

  if (overrides.activate) {
    await loan.activate();
  }

  return { loan, vault, shares, collateralId };
}

/**
 * Create a loan through the factory, fund it from lenders A/B/C ($3M/$2M/$1M) and activate.
 */
export async function createFundedLoan(
  contracts: DeployedContracts,
  overrides: LoanParamOverrides = {}
): Promise<FundedLoan> {
  const { deposits, activate, periodLength, gracePeriod, curePeriod, ...rest } = overrides;
  return createLoanOnly(contracts, {
    periodLength: periodLength ?? 7 * 24 * 60 * 60,
    gracePeriod: gracePeriod ?? 1 * 24 * 60 * 60,
    curePeriod: curePeriod ?? 3 * 24 * 60 * 60,
    deposits: deposits ?? [USDC(3_000_000), USDC(2_000_000), USDC(1_000_000)],
    activate: activate ?? true,
    ...rest,
  });
}
