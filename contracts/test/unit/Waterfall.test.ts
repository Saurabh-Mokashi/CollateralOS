import { expect } from "chai";
import { ethers } from "hardhat";

describe("Waterfall", function () {
  async function harness() {
    return ethers.deployContract("LibraryHarness");
  }

  it("pays interest, scheduled principal, reserve, then borrower when Active", async function () {
    const h = await harness();
    const [toInterest, toPrincipal, toReserve, toBorrower, toPrepay] = await h.waterfallCompute(
      1_000_000n,
      100_000n, // interest
      200_000n, // scheduled principal
      5_000_000n,
      0n,
      150_000n, // reserve target
      false
    );
    expect(toInterest).to.equal(100_000n);
    expect(toPrincipal).to.equal(200_000n);
    expect(toReserve).to.equal(150_000n);
    expect(toBorrower).to.equal(550_000n);
    expect(toPrepay).to.equal(0n);
  });

  it("cash-sweeps remainder to principal prepay when Breach", async function () {
    const h = await harness();
    const [toInterest, toPrincipal, toReserve, toBorrower, toPrepay] = await h.waterfallCompute(
      1_000_000n,
      100_000n,
      200_000n,
      5_000_000n,
      0n,
      150_000n,
      true
    );
    expect(toInterest).to.equal(100_000n);
    expect(toPrincipal).to.equal(200_000n);
    expect(toReserve).to.equal(150_000n);
    expect(toPrepay).to.equal(550_000n);
    expect(toBorrower).to.equal(0n);
  });

  it("caps each bucket by available amount", async function () {
    const h = await harness();
    const [toInterest, toPrincipal, toReserve, toBorrower, toPrepay] = await h.waterfallCompute(
      50_000n,
      100_000n,
      200_000n,
      5_000_000n,
      0n,
      150_000n,
      false
    );
    expect(toInterest).to.equal(50_000n);
    expect(toPrincipal).to.equal(0n);
    expect(toReserve).to.equal(0n);
    expect(toBorrower).to.equal(0n);
    expect(toPrepay).to.equal(0n);
  });
});
