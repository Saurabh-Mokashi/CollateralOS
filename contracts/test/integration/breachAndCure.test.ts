import { expect } from "chai";
import { deployAll, createFundedLoan, USDC, GPU_H100 } from "../helpers/fixtures";

describe("integration 3: breach and cure", function () {
  it("enters Breach on LTV, cash-sweeps, then returns to Active after repay", async function () {
    const c = await deployAll();
    const { loan } = await createFundedLoan(c, {
      maxLtvBps: 8000,
      reserveTarget: 0n,
    });

    // Drop index so LTV exceeds max (principal 6M / value ~6.5M => ~92%).
    await c.oracle.setMarketIndex(GPU_H100, 6500);
    const ltv = await loan.currentLtvBps();
    expect(ltv).to.be.gt(8000n);

    await expect(loan.checkCovenant())
      .to.emit(loan, "CovenantBreached")
      .withArgs(ltv, 0); // BreachReason.LTV
    expect(await loan.status()).to.equal(3n); // Breach

    // Cash sweep: revenue goes to principal prepay.
    const pay = USDC(500_000);
    const principalBefore = await loan.outstandingPrincipal();
    await c.usdc.mint(await c.customer.getAddress(), pay);
    await c.usdc.connect(c.customer).approve(await loan.getAddress(), pay);
    const tx = await loan.connect(c.customer).payRevenue(pay);
    await expect(tx).to.emit(loan, "WaterfallExecuted");
    expect(await loan.outstandingPrincipal()).to.be.lt(principalBefore);

    // Borrower injects enough to pull LTV under max.
    const curePay = USDC(1_500_000);
    await c.usdc.mint(await c.borrower.getAddress(), curePay);
    await c.usdc.connect(c.borrower).approve(await loan.getAddress(), curePay);
    await loan.connect(c.borrower).repay(curePay);

    expect(await loan.currentLtvBps()).to.be.lte(8000n);
    expect(await loan.status()).to.equal(2n); // Active
  });
});
