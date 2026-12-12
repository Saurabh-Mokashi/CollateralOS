import { expect } from "chai";
import { ethers } from "hardhat";

describe("LoanMath", function () {
  async function harness() {
    return ethers.deployContract("LibraryHarness");
  }

  it("accrues simple interest per second", async function () {
    const h = await harness();
    const principal = 6_000_000n * 1_000_000n; // $6M
    const aprBps = 1100; // 11%
    const year = 365n * 24n * 60n * 60n;
    const oneYear = await h.accrueInterest(principal, aprBps, year);
    // principal * 1100 / 10000 = 11% of principal
    expect(oneYear).to.equal((principal * 1100n) / 10_000n);
  });

  it("returns zero accrual for zero principal, rate, or dt", async function () {
    const h = await harness();
    expect(await h.accrueInterest(0, 1100, 100)).to.equal(0n);
    expect(await h.accrueInterest(1_000_000n, 0, 100)).to.equal(0n);
    expect(await h.accrueInterest(1_000_000n, 1100, 0)).to.equal(0n);
  });

  it("computes straight-line cumulative principal due", async function () {
    const h = await harness();
    const p = 12_000_000n;
    expect(await h.cumulativePrincipalDue(p, 0, 12)).to.equal(0n);
    expect(await h.cumulativePrincipalDue(p, 1, 12)).to.equal(1_000_000n);
    expect(await h.cumulativePrincipalDue(p, 6, 12)).to.equal(6_000_000n);
    expect(await h.cumulativePrincipalDue(p, 12, 12)).to.equal(p);
    expect(await h.cumulativePrincipalDue(p, 99, 12)).to.equal(p);
  });

  it("tracks periods elapsed and next due date", async function () {
    const h = await harness();
    const activatedAt = 1_000_000;
    const period = 100;
    expect(await h.periodsElapsed(activatedAt, period, 12, activatedAt)).to.equal(0n);
    expect(await h.periodsElapsed(activatedAt, period, 12, activatedAt + 250)).to.equal(2n);
    expect(await h.nextDueDate(activatedAt, period, 12, activatedAt + 250)).to.equal(
      BigInt(activatedAt + 3 * period)
    );
  });

  it("computes LTV net of reserve", async function () {
    const h = await harness();
    // (6M - 1M) / 10M = 50%
    expect(await h.ltvBps(6_000_000n, 1_000_000n, 10_000_000n)).to.equal(5000n);
    expect(await h.ltvBps(1_000_000n, 2_000_000n, 10_000_000n)).to.equal(0n);
  });

  it("caps scheduled principal due by outstanding", async function () {
    const h = await harness();
    // after 6 of 12 periods on 12M principal: cum=6M, paid=5M => due=1M
    expect(await h.scheduledPrincipalDue(12_000_000n, 5_000_000n, 7_000_000n, 6, 12)).to.equal(
      1_000_000n
    );
    // paid ahead of schedule
    expect(await h.scheduledPrincipalDue(12_000_000n, 6_000_000n, 6_000_000n, 6, 12)).to.equal(0n);
  });
});
