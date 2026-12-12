import { expect } from "chai";
import { ethers } from "hardhat";
import { deployAll, createFundedLoan, USDC } from "../helpers/fixtures";

describe("LoanShareToken", function () {
  it("has 6 decimals and loan-specific name/symbol", async function () {
    const c = await deployAll();
    const { shares } = await createFundedLoan(c);
    expect(await shares.decimals()).to.equal(6n);
    expect(await shares.name()).to.match(/^CollateralOS Loan #/);
    expect(await shares.symbol()).to.match(/^COS-/);
  });

  it("mints 1:1 shares on deposit and only vault can mint/burn", async function () {
    const c = await deployAll();
    const { shares, vault } = await createFundedLoan(c);
    expect(await shares.balanceOf(await c.lenderA.getAddress())).to.equal(USDC(3_000_000));
    expect(await shares.totalSupply()).to.equal(USDC(6_000_000));

    await expect(shares.mint(await c.lenderA.getAddress(), 1n)).to.be.revertedWithCustomError(
      shares,
      "NotVault"
    );
    await expect(shares.burn(await c.lenderA.getAddress(), 1n)).to.be.revertedWithCustomError(
      shares,
      "NotVault"
    );
    expect(await shares.vault()).to.equal(await vault.getAddress());
  });

  it("settles rewards across transfers so buyer misses prior distributions", async function () {
    const c = await deployAll();
    const { loan, vault, shares } = await createFundedLoan(c, {
      reserveTarget: 0n,
    });

    // Pay revenue so lenders earn; then B transfers half to customer before next drip.
    const interestish = USDC(100_000);
    await c.usdc.mint(await c.customer.getAddress(), interestish);
    await c.usdc.connect(c.customer).approve(await loan.getAddress(), interestish);
    await loan.connect(c.customer).payRevenue(interestish);

    const pendingBBefore = await vault.pending(await c.lenderB.getAddress());
    expect(pendingBBefore).to.be.gt(0n);

    const half = USDC(1_000_000);
    await shares.connect(c.lenderB).transfer(await c.customer.getAddress(), half);

    // Customer should have ~0 pending right after purchase (may be dust 0).
    expect(await vault.pending(await c.customer.getAddress())).to.equal(0n);
    // Seller keeps prior earnings in owed/pending.
    expect(await vault.pending(await c.lenderB.getAddress())).to.be.closeTo(pendingBBefore, 2n);
  });
});
