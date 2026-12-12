import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

const GPU_H100 = ethers.keccak256(ethers.toUtf8Bytes("GPU_H100"));
const USDC = (dollars: number | bigint) => BigInt(dollars) * 1_000_000n;

const PERIOD_LENGTH = 5 * 60;
const CURE_PERIOD = 3 * 60;
const GRACE_PERIOD = 60;

type DeploymentsFile = {
  network: string;
  chainId: number;
  contracts: {
    MockUSDC: string;
    CollateralRegistry: string;
    ValuationOracle: string;
    LoanFactory: string;
    ShareMarket: string;
  };
};

function loadDeployments(): DeploymentsFile {
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(
      `Missing ${file}. Run: npx hardhat run scripts/deploy.ts --network ${network.name}`
    );
  }
  return JSON.parse(fs.readFileSync(file, "utf8")) as DeploymentsFile;
}

async function main() {
  const dep = loadDeployments();
  const [
    registrar,
    borrower,
    lenderA,
    lenderB,
    lenderC,
    customer,
    investorD,
    liquidator,
  ] = await ethers.getSigners();

  const usdc = await ethers.getContractAt("MockUSDC", dep.contracts.MockUSDC);
  const registry = await ethers.getContractAt(
    "CollateralRegistry",
    dep.contracts.CollateralRegistry
  );
  const oracle = await ethers.getContractAt(
    "ValuationOracle",
    dep.contracts.ValuationOracle
  );
  const factory = await ethers.getContractAt("LoanFactory", dep.contracts.LoanFactory);

  const mintTargets: { label: string; addr: string; amount: bigint }[] = [
    { label: "lenderA", addr: await lenderA.getAddress(), amount: USDC(5_000_000) },
    { label: "lenderB", addr: await lenderB.getAddress(), amount: USDC(4_000_000) },
    { label: "lenderC", addr: await lenderC.getAddress(), amount: USDC(2_000_000) },
    { label: "customer", addr: await customer.getAddress(), amount: USDC(10_000_000) },
    { label: "investorD", addr: await investorD.getAddress(), amount: USDC(3_000_000) },
    { label: "liquidator", addr: await liquidator.getAddress(), amount: USDC(8_000_000) },
    { label: "borrower", addr: await borrower.getAddress(), amount: USDC(2_000_000) },
  ];

  for (const t of mintTargets) {
    await (await usdc.mint(t.addr, t.amount)).wait();
    console.log(`minted ${t.amount} mUSDC to ${t.label} (${t.addr})`);
  }

  // Step 1: Registrar mints H100 Cluster #A17
  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  const mintTx = await registry.connect(registrar).mintAsset(await borrower.getAddress(), {
    assetType: GPU_H100,
    externalId: "H100 Cluster #A17",
    purchaseValue: USDC(10_000_000),
    acquiredAt: now,
    usefulLife: 5 * 365 * 24 * 60 * 60,
    residualBps: 1500,
    docHash: ethers.keccak256(ethers.toUtf8Bytes("invoice-a17")),
  });
  const mintReceipt = await mintTx.wait();
  const minted = mintReceipt!.logs
    .map((l) => {
      try {
        return registry.interface.parseLog({ topics: [...l.topics], data: l.data });
      } catch {
        return null;
      }
    })
    .find((e) => e && e.name === "AssetMinted");
  const collateralId = minted!.args.tokenId as bigint;
  console.log(`minted collateral tokenId=${collateralId}`);

  // Step 2: Oracle sets GPU_H100 index = 10_000
  await (await oracle.connect(registrar).setMarketIndex(GPU_H100, 10_000)).wait();
  console.log("set GPU_H100 market index to 10_000");

  // Step 3: Borrower creates loan
  const deadline = now + 7 * 24 * 60 * 60;
  const params = {
    collateralId,
    principal: USDC(6_000_000),
    aprBps: 1100,
    numPeriods: 12,
    periodLength: PERIOD_LENGTH,
    gracePeriod: GRACE_PERIOD,
    maxLtvBps: 8000,
    originationMaxLtvBps: 7000,
    curePeriod: CURE_PERIOD,
    fundingDeadline: deadline,
    minTicket: USDC(10_000),
    reserveTarget: USDC(100_000),
    agreementHash: ethers.keccak256(ethers.toUtf8Bytes("loan-agreement-demo")),
  };

  await (
    await registry.connect(borrower).approve(await factory.getAddress(), collateralId)
  ).wait();
  const createTx = await factory.connect(borrower).createLoan(params);
  const createReceipt = await createTx.wait();
  const created = createReceipt!.logs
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
  console.log(`created loan=${loanAddr}`);
  console.log(`  vault=${vaultAddr}`);
  console.log(`  shares=${sharesAddr}`);

  const loan = await ethers.getContractAt("AssetBackedLoan", loanAddr);
  const vault = await ethers.getContractAt("LoanVault", vaultAddr);

  // Grant liquidator role (deployer/admin is DEFAULT_ADMIN on the vault)
  const LIQUIDATOR_ROLE = await vault.LIQUIDATOR_ROLE();
  await (
    await vault.connect(registrar).grantRole(LIQUIDATOR_ROLE, await liquidator.getAddress())
  ).wait();
  console.log(`granted LIQUIDATOR_ROLE to ${await liquidator.getAddress()}`);

  // Step 4: Lenders A/B/C deposit $3M / $2M / $1M, then activate
  const deposits: { signer: typeof lenderA; amount: bigint; label: string }[] = [
    { signer: lenderA, amount: USDC(3_000_000), label: "A" },
    { signer: lenderB, amount: USDC(2_000_000), label: "B" },
    { signer: lenderC, amount: USDC(1_000_000), label: "C" },
  ];
  for (const d of deposits) {
    await (await usdc.connect(d.signer).approve(vaultAddr, d.amount)).wait();
    await (await vault.connect(d.signer).deposit(d.amount)).wait();
    console.log(`lender ${d.label} deposited ${d.amount}`);
  }

  await (await loan.activate()).wait();
  const status = await loan.status();
  const borrowerBal = await usdc.balanceOf(await borrower.getAddress());
  console.log(`activated; status=${status} borrower mUSDC=${borrowerBal}`);

  // Move one period past activation so the first interest and principal are due at step 5.
  await network.provider.send("evm_increaseTime", [PERIOD_LENGTH]);
  await network.provider.send("evm_mine", []);

  // Refresh the index at the new timestamp so the collateral price stays fresh.
  await (await oracle.connect(registrar).setMarketIndex(GPU_H100, 10_000)).wait();
  console.log(`advanced chain by ${PERIOD_LENGTH}s and refreshed GPU_H100 index to 10_000`);

  const accruedInterest = await loan.accruedInterest();
  const scheduledPrincipal = await loan.scheduledPrincipalDue();
  console.log(`accrued interest due: ${ethers.formatUnits(accruedInterest, 6)} mUSDC`);
  console.log(`scheduled principal due: ${ethers.formatUnits(scheduledPrincipal, 6)} mUSDC`);

  console.log("demo-seed complete (Section 8 steps 1-4). Live clicks start at step 5.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
