import { expect } from "chai";
import { deployAll, createFundedLoan, GPU_H100 } from "../helpers/fixtures";
import { increaseTime } from "../helpers/time";

describe("integration 6: missed payment breach", function () {
  it("enters Breach with MISSED_PAYMENT after due date + grace with no revenue", async function () {
    const c = await deployAll();
    const period = 5 * 24 * 60 * 60;
    const grace = 1 * 24 * 60 * 60;
    const { loan } = await createFundedLoan(c, {
      periodLength: period,
      gracePeriod: grace,
      reserveTarget: 0n,
    });

    await increaseTime(period + grace + 1);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);

    const tx = await loan.checkCovenant();
    await expect(tx).to.emit(loan, "CovenantBreached");
    const receipt = await tx.wait();
    const breached = receipt!.logs
      .map((l) => {
        try {
          return loan.interface.parseLog({ topics: [...l.topics], data: l.data });
        } catch {
          return null;
        }
      })
      .find((e) => e && e.name === "CovenantBreached");

    expect(breached!.args.reason).to.equal(1n); // BreachReason.MISSED_PAYMENT
    expect(await loan.status()).to.equal(3n); // Breach
  });
});
