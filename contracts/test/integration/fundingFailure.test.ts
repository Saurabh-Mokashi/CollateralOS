import { expect } from "chai";
import { ethers } from "hardhat";
import { deployAll, createLoanOnly, USDC } from "../helpers/fixtures";
import { increaseTime, latest } from "../helpers/time";

describe("integration 2: funding failure", function () {
  it("cancels at 70% funded, refunds lenders, returns NFT", async function () {
    const c = await deployAll();
    const now = await latest();
    const { loan, vault, shares, collateralId } = await createLoanOnly(c, {
      fundingDeadline: now + 1000,
      // 4.2M / 6M = 70%
      deposits: [USDC(3_000_000), USDC(1_200_000), USDC(0)],
      activate: false,
    });

    expect(await vault.fundingProgressBps()).to.equal(7000n);

    await increaseTime(1001);
    await expect(loan.cancelFunding()).to.emit(loan, "FundingCancelled");
    expect(await loan.status()).to.equal(1n); // Cancelled
    expect(await c.registry.ownerOf(collateralId)).to.equal(await c.borrower.getAddress());
    expect(await c.registry.lienHolder(collateralId)).to.equal(ethers.ZeroAddress);

    const aBefore = await c.usdc.balanceOf(await c.lenderA.getAddress());
    await vault.connect(c.lenderA).refund();
    expect(await c.usdc.balanceOf(await c.lenderA.getAddress())).to.equal(
      aBefore + USDC(3_000_000)
    );
    expect(await shares.balanceOf(await c.lenderA.getAddress())).to.equal(0n);

    const bBefore = await c.usdc.balanceOf(await c.lenderB.getAddress());
    await vault.connect(c.lenderB).refund();
    expect(await c.usdc.balanceOf(await c.lenderB.getAddress())).to.equal(
      bBefore + USDC(1_200_000)
    );
  });
});
