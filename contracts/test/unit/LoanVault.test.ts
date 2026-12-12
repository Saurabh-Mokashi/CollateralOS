import { expect } from "chai";
import { ethers } from "hardhat";
import { deployAll, createFundedLoan, createLoanOnly, USDC } from "../helpers/fixtures";
import { increaseTime, latest } from "../helpers/time";

describe("LoanVault", function () {
  it("deposits within cap and tracks funding progress", async function () {
    const c = await deployAll();
    const { vault } = await createLoanOnly(c, {
      deposits: [USDC(3_000_000), USDC(0), USDC(0)],
      activate: false,
    });
    expect(await vault.totalRaised()).to.equal(USDC(3_000_000));
    expect(await vault.fundingProgressBps()).to.equal(5000n);
  });

  it("reverts deposit below minTicket or above principal", async function () {
    const c = await deployAll();
    const { vault } = await createLoanOnly(c, { activate: false, deposits: [0n, 0n, 0n] });
    await c.usdc.mint(await c.lenderA.getAddress(), USDC(10_000_000));
    await c.usdc.connect(c.lenderA).approve(await vault.getAddress(), USDC(10_000_000));

    await expect(vault.connect(c.lenderA).deposit(USDC(1))).to.be.revertedWithCustomError(
      vault,
      "BelowMinTicket"
    );
    await expect(vault.connect(c.lenderA).deposit(USDC(6_000_001))).to.be.revertedWithCustomError(
      vault,
      "ExceedsPrincipal"
    );
  });

  it("refunds 1:1 after cancel", async function () {
    const c = await deployAll();
    const now = await latest();
    const { loan, vault, shares } = await createLoanOnly(c, {
      fundingDeadline: now + 100,
      deposits: [USDC(3_000_000), USDC(1_000_000), USDC(0)],
      activate: false,
    });
    await increaseTime(101);
    await loan.cancelFunding();

    const balBefore = await c.usdc.balanceOf(await c.lenderA.getAddress());
    await vault.connect(c.lenderA).refund();
    expect(await c.usdc.balanceOf(await c.lenderA.getAddress())).to.equal(
      balBefore + USDC(3_000_000)
    );
    expect(await shares.balanceOf(await c.lenderA.getAddress())).to.equal(0n);
  });

  it("releases funds to borrower on activate and rejects non-loan distribute", async function () {
    const c = await deployAll();
    const { loan, vault } = await createFundedLoan(c);
    expect(await c.usdc.balanceOf(await c.borrower.getAddress())).to.equal(USDC(6_000_000));
    expect(await vault.fundsReleased()).to.equal(true);

    await expect(vault.distribute(1n)).to.be.revertedWithCustomError(vault, "NotLoan");
    expect(await loan.vault()).to.equal(await vault.getAddress());
  });

  it("claims pending rewards after distribution", async function () {
    const c = await deployAll();
    const { loan, vault } = await createFundedLoan(c, { reserveTarget: 0n });

    const pay = USDC(60_000);
    await c.usdc.mint(await c.customer.getAddress(), pay);
    await c.usdc.connect(c.customer).approve(await loan.getAddress(), pay);
    await loan.connect(c.customer).payRevenue(pay);

    const pendingA = await vault.pending(await c.lenderA.getAddress());
    expect(pendingA).to.be.gt(0n);
    const before = await c.usdc.balanceOf(await c.lenderA.getAddress());
    await vault.connect(c.lenderA).claim();
    expect(await c.usdc.balanceOf(await c.lenderA.getAddress())).to.equal(before + pendingA);
    expect(await vault.pending(await c.lenderA.getAddress())).to.equal(0n);
  });
});
