import { expect } from "chai";
import { ethers } from "hardhat";
import { deployAll, createFundedLoan, USDC, GPU_H100 } from "../helpers/fixtures";
import { increaseTime } from "../helpers/time";

describe("integration 1: full lifecycle", function () {
  it("funds, runs 12 revenue periods, repays, returns NFT, lenders claim principal+interest", async function () {
    const c = await deployAll();
    const period = 7 * 24 * 60 * 60;
    const { loan, vault, shares, collateralId } = await createFundedLoan(c, {
      periodLength: period,
      gracePeriod: 1 * 24 * 60 * 60,
      reserveTarget: USDC(50_000),
    });

    expect(await loan.status()).to.equal(2n); // Active
    expect(await c.usdc.balanceOf(await c.borrower.getAddress())).to.equal(USDC(6_000_000));

    // 12 periods of revenue large enough to cover interest + scheduled principal + reserve.
    for (let i = 0; i < 12; i++) {
      await increaseTime(period);
      await c.oracle.setMarketIndex(GPU_H100, 10_000);
      const pay = USDC(700_000);
      await c.usdc.mint(await c.customer.getAddress(), pay);
      await c.usdc.connect(c.customer).approve(await loan.getAddress(), pay);
      await loan.connect(c.customer).payRevenue(pay);
    }

    // Finish any leftover debt atomically (avoids inter-tx accrual dust + Overpayment).
    if ((await loan.outstandingPrincipal()) + (await loan.accruedInterest()) > 0n) {
      const helper = await ethers.deployContract("RepayHelper");
      await c.usdc.mint(await c.borrower.getAddress(), USDC(2_000_000));
      await c.usdc.connect(c.borrower).approve(await helper.getAddress(), ethers.MaxUint256);
      await helper.connect(c.borrower).repayAll(await loan.getAddress(), await c.usdc.getAddress());
    }

    expect(await loan.status()).to.equal(5n); // Repaid
    expect(await c.registry.ownerOf(collateralId)).to.equal(await c.borrower.getAddress());
    expect(await c.registry.lienHolder(collateralId)).to.equal(ethers.ZeroAddress);

    const lenders = [c.lenderA, c.lenderB, c.lenderC];
    const deposits = [USDC(3_000_000), USDC(2_000_000), USDC(1_000_000)];
    let totalClaimed = 0n;
    for (let i = 0; i < 3; i++) {
      const pending = await vault.pending(await lenders[i].getAddress());
      if (pending > 0n) {
        await vault.connect(lenders[i]).claim();
        totalClaimed += pending;
      }
      expect(await shares.balanceOf(await lenders[i].getAddress())).to.equal(deposits[i]);
    }

    expect(totalClaimed).to.be.gte(USDC(6_000_000) - 3n);
  });
});
