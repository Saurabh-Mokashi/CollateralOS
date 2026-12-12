import { expect } from "chai";
import { ethers } from "hardhat";
import type { MockUSDC, LoanVault, LoanShareToken, MockLoanForVault } from "../../typechain-types";

const USDC = (n: number) => BigInt(n) * 1_000_000n;

describe("security: accumulator fuzz", function () {
  async function setupVault() {
    const [admin, u0, u1, u2, u3] = await ethers.getSigners();
    const users = [u0, u1, u2, u3];

    const usdc = (await ethers.deployContract("MockUSDC")) as unknown as MockUSDC;
    const mockLoan = (await ethers.deployContract("MockLoanForVault")) as unknown as MockLoanForVault;
    const clones = await ethers.deployContract("CloneHelper");

    const vaultImpl = await ethers.deployContract("LoanVault");
    const shareImpl = await ethers.deployContract("LoanShareToken");

    const vaultAddr = await clones.clone.staticCall(await vaultImpl.getAddress());
    await clones.clone(await vaultImpl.getAddress());
    const sharesAddr = await clones.clone.staticCall(await shareImpl.getAddress());
    await clones.clone(await shareImpl.getAddress());

    const vault = (await ethers.getContractAt("LoanVault", vaultAddr)) as unknown as LoanVault;
    const shares = (await ethers.getContractAt(
      "LoanShareToken",
      sharesAddr
    )) as unknown as LoanShareToken;

    await shares.initialize("Fuzz Loan", "FUZZ", vaultAddr);
    await vault.initialize(
      await mockLoan.getAddress(),
      sharesAddr,
      await usdc.getAddress(),
      await admin.getAddress(),
      ethers.ZeroAddress,
      0,
      await admin.getAddress(),
      USDC(10_000_000),
      USDC(1)
    );
    await mockLoan.setVault(vaultAddr);

    for (const u of users) {
      const amt = USDC(100_000);
      await usdc.mint(await u.getAddress(), amt * 100n);
      await usdc.connect(u).approve(vaultAddr, ethers.MaxUint256);
      await vault.connect(u).deposit(amt);
    }
    await mockLoan.setStatus(2); // Active

    return { usdc, vault, shares, mockLoan, users, admin };
  }

  it("random distribute/transfer/claim keeps sum(claimed)+sum(pending) <= sum(distributed) within dust bound", async function () {
    const { usdc, vault, shares, mockLoan, users } = await setupVault();

    let totalDistributed = 0n;
    const claimed = new Map<string, bigint>();
    for (const u of users) claimed.set(await u.getAddress(), 0n);

    let seed = 0xc0ffee;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };

    for (let step = 0; step < 80; step++) {
      const op = rand() % 3;
      if (op === 0) {
        const amount = BigInt((rand() % 50_000) + 1) * 1_000n;
        await usdc.mint(await vault.getAddress(), amount);
        await mockLoan.callDistribute(amount);
        totalDistributed += amount;
      } else if (op === 1) {
        const from = users[rand() % users.length];
        const to = users[rand() % users.length];
        if (from === to) continue;
        const bal = await shares.balanceOf(await from.getAddress());
        if (bal === 0n) continue;
        const amount = (bal * BigInt(rand() % 100)) / 100n;
        if (amount === 0n) continue;
        await shares.connect(from).transfer(await to.getAddress(), amount);
      } else {
        const u = users[rand() % users.length];
        const pending = await vault.pending(await u.getAddress());
        if (pending === 0n) continue;
        await vault.connect(u).claim();
        const addr = await u.getAddress();
        claimed.set(addr, (claimed.get(addr) ?? 0n) + pending);
      }
    }

    let sumClaimed = 0n;
    let sumPending = 0n;
    for (const u of users) {
      const addr = await u.getAddress();
      sumClaimed += claimed.get(addr) ?? 0n;
      sumPending += await vault.pending(addr);
    }

    const accounted = sumClaimed + sumPending;
    expect(accounted).to.be.lte(totalDistributed);
    expect(totalDistributed - accounted).to.be.lt(BigInt(users.length));
  });
});
