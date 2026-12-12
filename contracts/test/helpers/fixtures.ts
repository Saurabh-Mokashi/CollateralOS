import { ethers } from "hardhat";
import type { Contract, Signer } from "ethers";
import type { MockUSDC } from "../../typechain-types";

export interface DeployedContracts {
  usdc: MockUSDC;
  deployer: Signer;
  borrower: Signer;
  lenderA: Signer;
  lenderB: Signer;
  lenderC: Signer;
  customer: Signer;
}

export interface FundedLoan {
  loan: Contract;
  vault: Contract;
  shares: Contract;
}

/**
 * Deploy the protocol contracts that exist so far.
 *
 * TODO(WS1): deploy CollateralRegistry and ValuationOracle, grant REGISTRAR_ROLE,
 *            LOAN_MANAGER_ROLE and UPDATER_ROLE.
 * TODO(WS2): deploy AssetBackedLoan / LoanVault / LoanShareToken implementations and
 *            LoanFactory, then wire the factory into the registry.
 * TODO(WS3): deploy ShareMarket.
 */
export async function deployAll(): Promise<DeployedContracts> {
  const [deployer, borrower, lenderA, lenderB, lenderC, customer] = await ethers.getSigners();

  const usdc = await ethers.deployContract("MockUSDC");
  await usdc.waitForDeployment();

  return { usdc, deployer, borrower, lenderA, lenderB, lenderC, customer };
}

/**
 * Create a loan through the factory, fund it from lenders and activate it.
 *
 * TODO(WS2): implement once LoanFactory and the loan core exist. Keep this signature
 *            stable so integration tests can already import it.
 */
export async function createFundedLoan(_contracts: DeployedContracts): Promise<FundedLoan> {
  throw new Error("createFundedLoan is not implemented yet (WS2)");
}
