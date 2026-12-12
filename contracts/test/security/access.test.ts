import { expect } from "chai";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import {
  deployAll,
  createFundedLoan,
  createLoanOnly,
  USDC,
  GPU_H100,
} from "../helpers/fixtures";
import { increaseTime } from "../helpers/time";

const DAY = 24 * 60 * 60;

describe("Security: access control and funding bounds", function () {
  async function fixture() {
    return deployAll();
  }

  it("allows anyone to repay on behalf and credits the loan correctly", async function () {
    const c = await loadFixture(fixture);
    const { loan, vault } = await createFundedLoan(c);
    await increaseTime(14 * DAY);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);

    const interestBefore = await loan.accruedInterest();
    const principalBefore = await loan.outstandingPrincipal();
    expect(interestBefore).to.be.gt(0n);

    const principalSlice = USDC(50_000);
    const pad = USDC(1);
    const pay = interestBefore + principalSlice + pad;

    await c.usdc.mint(await c.lenderB.getAddress(), pay);
    await c.usdc.connect(c.lenderB).approve(await loan.getAddress(), pay);

    await expect(loan.connect(c.lenderB).repay(pay)).to.emit(loan, "Repayment");

    // Interest-first: interest cleared; principal reduced by the remainder (pad absorbs accrual drift).
    expect(await loan.accruedInterest()).to.equal(0n);
    expect(await loan.outstandingPrincipal()).to.be.closeTo(
      principalBefore - principalSlice - pad,
      USDC(1)
    );
    expect(await vault.pending(await c.lenderA.getAddress())).to.be.gt(0n);
  });

  it("rejects mint and burn from a non-vault caller", async function () {
    const c = await loadFixture(fixture);
    const { shares } = await createFundedLoan(c);

    await expect(shares.connect(c.lenderA).mint(await c.lenderA.getAddress(), 1n)).to.be.revertedWithCustomError(
      shares,
      "NotVault"
    );
    await expect(shares.connect(c.lenderA).burn(await c.lenderA.getAddress(), 1n)).to.be.revertedWithCustomError(
      shares,
      "NotVault"
    );
  });

  it("rejects distribute from a non-loan caller", async function () {
    const c = await loadFixture(fixture);
    const { vault } = await createFundedLoan(c);

    await expect(vault.connect(c.lenderA).distribute(USDC(1))).to.be.revertedWithCustomError(
      vault,
      "NotLoan"
    );
  });

  it("rejects releaseLien from a non-lienHolder", async function () {
    const c = await loadFixture(fixture);
    const { collateralId } = await createFundedLoan(c);

    await expect(c.registry.connect(c.borrower).releaseLien(collateralId)).to.be.revertedWithCustomError(
      c.registry,
      "NotLienHolder"
    );
    await expect(c.registry.connect(c.lenderA).releaseLien(collateralId)).to.be.revertedWithCustomError(
      c.registry,
      "NotLienHolder"
    );
  });

  it("rejects oracle writes from a non-updater", async function () {
    const c = await loadFixture(fixture);

    await expect(c.oracle.connect(c.borrower).setMarketIndex(GPU_H100, 9_000))
      .to.be.revertedWithCustomError(c.oracle, "AccessControlUnauthorizedAccount")
      .withArgs(await c.borrower.getAddress(), await c.oracle.UPDATER_ROLE());
  });

  it("rejects deposits below minTicket or above the funding cap", async function () {
    const c = await loadFixture(fixture);
    const { vault } = await createLoanOnly(c, {
      principal: USDC(100_000),
      minTicket: USDC(10_000),
      deposits: [0n, 0n, 0n],
      activate: false,
    });

    await c.usdc.mint(await c.lenderA.getAddress(), USDC(200_000));
    await c.usdc.connect(c.lenderA).approve(await vault.getAddress(), USDC(200_000));

    await expect(vault.connect(c.lenderA).deposit(USDC(9_999))).to.be.revertedWithCustomError(
      vault,
      "BelowMinTicket"
    );
    await expect(vault.connect(c.lenderA).deposit(USDC(100_001))).to.be.revertedWithCustomError(
      vault,
      "ExceedsPrincipal"
    );

    await vault.connect(c.lenderA).deposit(USDC(60_000));
    await expect(vault.connect(c.lenderA).deposit(USDC(50_000))).to.be.revertedWithCustomError(
      vault,
      "ExceedsPrincipal"
    );
  });

  it("rejects over-repayment with Overpayment", async function () {
    const c = await loadFixture(fixture);
    const { loan } = await createFundedLoan(c);

    const tooMuch = USDC(10_000_000);
    await c.usdc.mint(await c.customer.getAddress(), tooMuch);
    await c.usdc.connect(c.customer).approve(await loan.getAddress(), tooMuch);

    await expect(loan.connect(c.customer).repay(tooMuch)).to.be.revertedWithCustomError(
      loan,
      "Overpayment"
    );
  });
});
