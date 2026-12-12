import { expect } from "chai";
import { deployAll, createFundedLoan, USDC } from "../helpers/fixtures";

describe("integration 5: secondary sale attribution", function () {
  it("seller keeps pre-sale distributions; post-sale split follows new balances", async function () {
    const c = await deployAll();
    const { loan, vault, shares } = await createFundedLoan(c, { reserveTarget: 0n });

    const first = USDC(120_000);
    await c.usdc.mint(await c.customer.getAddress(), first);
    await c.usdc.connect(c.customer).approve(await loan.getAddress(), first);
    await loan.connect(c.customer).payRevenue(first);

    const pendingB1 = await vault.pending(await c.lenderB.getAddress());
    expect(pendingB1).to.be.gt(0n);

    // B sells half (1M of 2M) to customer (acting as investor D).
    const sold = USDC(1_000_000);
    await shares.connect(c.lenderB).transfer(await c.customer.getAddress(), sold);
    expect(await vault.pending(await c.customer.getAddress())).to.equal(0n);
    expect(await vault.pending(await c.lenderB.getAddress())).to.be.closeTo(pendingB1, 2n);

    const second = USDC(120_000);
    await c.usdc.mint(await c.lenderA.getAddress(), second); // reuse any funded wallet
    await c.usdc.connect(c.lenderA).approve(await loan.getAddress(), second);
    await loan.connect(c.lenderA).payRevenue(second);

    const pendingD = await vault.pending(await c.customer.getAddress());
    const pendingB2 = await vault.pending(await c.lenderB.getAddress());
    // After sale B and D each hold 1M of 6M => same share of second drip; B still has first drip.
    expect(pendingD).to.be.gt(0n);
    expect(pendingB2).to.be.gt(pendingB1);
    // Incremental for B from second drip ≈ pendingD (same balance).
    expect(pendingB2 - pendingB1).to.be.closeTo(pendingD, 5n);
  });
});
