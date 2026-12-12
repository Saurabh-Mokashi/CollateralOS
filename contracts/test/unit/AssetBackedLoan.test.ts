import { expect } from "chai";
import { ethers } from "hardhat";
import { deployAll, createFundedLoan, createLoanOnly, USDC, GPU_H100 } from "../helpers/fixtures";
import { increaseTime, latest } from "../helpers/time";

describe("AssetBackedLoan", function () {
  it("activates when funded and LTV within origination max", async function () {
    const c = await deployAll();
    const { loan } = await createFundedLoan(c);
    expect(await loan.status()).to.equal(2n); // Active
    expect(await loan.outstandingPrincipal()).to.equal(USDC(6_000_000));
  });

  it("reverts activate when underfunded or origination LTV too high", async function () {
    const c = await deployAll();
    const { loan } = await createLoanOnly(c, {
      deposits: [USDC(3_000_000), 0n, 0n],
      activate: false,
    });
    await expect(loan.activate()).to.be.revertedWithCustomError(loan, "FundingNotComplete");

    // Fully fund but drop oracle so LTV blows past origination max.
    const { loan: loan2, vault } = await createLoanOnly(c, {
      deposits: [USDC(3_000_000), USDC(2_000_000), USDC(1_000_000)],
      activate: false,
      originationMaxLtvBps: 5000,
    });
    await c.oracle.setMarketIndex(GPU_H100, 5000); // halves collateral value -> LTV ~120%
    await expect(loan2.activate()).to.be.revertedWithCustomError(loan2, "OriginationLtvExceeded");
    expect(await vault.fundingProgressBps()).to.equal(10_000n);
  });

  it("rejects over-repayment with Overpayment", async function () {
    const c = await deployAll();
    const { loan } = await createFundedLoan(c);
    const tooMuch = USDC(7_000_000);
    await c.usdc.mint(await c.borrower.getAddress(), tooMuch);
    await c.usdc.connect(c.borrower).approve(await loan.getAddress(), tooMuch);
    await expect(loan.connect(c.borrower).repay(tooMuch)).to.be.revertedWithCustomError(
      loan,
      "Overpayment"
    );
  });

  it("allows anyone to repay and applies interest first", async function () {
    const c = await deployAll();
    const { loan } = await createFundedLoan(c);
    await increaseTime(30 * 24 * 60 * 60);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);
    expect(await loan.accruedInterest()).to.be.gt(0n);

    const principalBefore = await loan.outstandingPrincipal();
    const interestBefore = await loan.accruedInterest();
    const principalSlice = USDC(100_000);
    // Pad for a few seconds of inter-tx accrual so the principal slice still clears.
    const pad = USDC(1);
    const pay = interestBefore + principalSlice + pad;
    await c.usdc.mint(await c.customer.getAddress(), pay);
    await c.usdc.connect(c.customer).approve(await loan.getAddress(), pay);
    await expect(loan.connect(c.customer).repay(pay)).to.emit(loan, "Repayment");

    expect(await loan.accruedInterest()).to.equal(0n);
    // Interest-first: after clearing interest, remainder hits principal (pad absorbs accrual drift).
    expect(await loan.outstandingPrincipal()).to.be.closeTo(
      principalBefore - principalSlice - pad,
      USDC(1)
    );
  });

  it("runs waterfall and completes repayment returning NFT", async function () {
    const c = await deployAll();
    const { loan, collateralId } = await createFundedLoan(c, {
      reserveTarget: 0n,
      periodLength: 365 * 24 * 60 * 60,
    });

    const helper = await ethers.deployContract("RepayHelper");
    await c.usdc.mint(await c.borrower.getAddress(), USDC(7_000_000));
    await c.usdc.connect(c.borrower).approve(await helper.getAddress(), ethers.MaxUint256);
    await helper.connect(c.borrower).repayAll(await loan.getAddress(), await c.usdc.getAddress());

    expect(await loan.status()).to.equal(5n); // Repaid
    expect(await c.registry.ownerOf(collateralId)).to.equal(await c.borrower.getAddress());
    expect(await c.registry.lienHolder(collateralId)).to.equal(ethers.ZeroAddress);
  });

  it("repay(max) clears debt to zero and status Repaid", async function () {
    const c = await deployAll();
    const { loan, collateralId } = await createFundedLoan(c, {
      reserveTarget: 0n,
      periodLength: 365 * 24 * 60 * 60,
    });
    await increaseTime(30 * 24 * 60 * 60);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);

    const debt = (await loan.outstandingPrincipal()) + (await loan.accruedInterest());
    await c.usdc.mint(await c.borrower.getAddress(), debt + USDC(1));
    await c.usdc.connect(c.borrower).approve(await loan.getAddress(), ethers.MaxUint256);

    await expect(loan.connect(c.borrower).repay(ethers.MaxUint256)).to.emit(loan, "LoanRepaid");

    expect(await loan.outstandingPrincipal()).to.equal(0n);
    expect(await loan.accruedInterest()).to.equal(0n);
    expect(await loan.status()).to.equal(5n); // Repaid
    expect(await c.registry.ownerOf(collateralId)).to.equal(await c.borrower.getAddress());
    expect(await c.registry.lienHolder(collateralId)).to.equal(ethers.ZeroAddress);
  });

  it("repay(max) pulls exactly the debt even when approval is debt plus 1%", async function () {
    const c = await deployAll();
    const { loan } = await createFundedLoan(c, {
      reserveTarget: 0n,
      periodLength: 365 * 24 * 60 * 60,
    });
    await increaseTime(14 * 24 * 60 * 60);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);

    const debtView = (await loan.outstandingPrincipal()) + (await loan.accruedInterest());
    const approval = (debtView * 101n) / 100n;
    await c.usdc.mint(await c.borrower.getAddress(), approval + USDC(10));
    await c.usdc.connect(c.borrower).approve(await loan.getAddress(), approval);

    const borrower = await c.borrower.getAddress();
    const balBefore = await c.usdc.balanceOf(borrower);
    const tx = await loan.connect(c.borrower).repay(ethers.MaxUint256);
    const receipt = await tx.wait();
    const balAfter = await c.usdc.balanceOf(borrower);
    const pulled = balBefore - balAfter;

    const repayLog = receipt!.logs
      .map((log) => {
        try {
          return loan.interface.parseLog({ topics: [...log.topics], data: log.data });
        } catch {
          return null;
        }
      })
      .find((e) => e && e.name === "Repayment");
    const debtPaid = repayLog!.args.interest + repayLog!.args.principal;

    expect(pulled).to.equal(debtPaid);
    expect(pulled).to.be.lt(approval);
    expect(await loan.outstandingPrincipal()).to.equal(0n);
    expect(await loan.accruedInterest()).to.equal(0n);
    expect(await loan.status()).to.equal(5n); // Repaid
  });

  it("repay(max) works while the loan is in Breach", async function () {
    const c = await deployAll();
    const { loan, collateralId } = await createFundedLoan(c, {
      maxLtvBps: 8000,
      reserveTarget: 0n,
    });

    await c.oracle.setMarketIndex(GPU_H100, 6500);
    await loan.checkCovenant();
    expect(await loan.status()).to.equal(3n); // Breach

    const debt = (await loan.outstandingPrincipal()) + (await loan.accruedInterest());
    await c.usdc.mint(await c.borrower.getAddress(), debt + USDC(100));
    await c.usdc.connect(c.borrower).approve(await loan.getAddress(), ethers.MaxUint256);
    await loan.connect(c.borrower).repay(ethers.MaxUint256);

    expect(await loan.status()).to.equal(5n); // Repaid
    expect(await loan.outstandingPrincipal()).to.equal(0n);
    expect(await c.registry.ownerOf(collateralId)).to.equal(await c.borrower.getAddress());
  });

  it("lenders can claim the full payoff after repay(max)", async function () {
    const c = await deployAll();
    const { loan, vault } = await createFundedLoan(c, {
      reserveTarget: 0n,
      periodLength: 365 * 24 * 60 * 60,
    });
    await increaseTime(7 * 24 * 60 * 60);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);

    const debt = (await loan.outstandingPrincipal()) + (await loan.accruedInterest());
    await c.usdc.mint(await c.borrower.getAddress(), debt + USDC(100));
    await c.usdc.connect(c.borrower).approve(await loan.getAddress(), ethers.MaxUint256);
    await loan.connect(c.borrower).repay(ethers.MaxUint256);
    expect(await loan.status()).to.equal(5n); // Repaid

    const lenders = [c.lenderA, c.lenderB, c.lenderC];
    let totalClaimed = 0n;
    for (const lender of lenders) {
      const pending = await vault.pending(await lender.getAddress());
      expect(pending).to.be.gt(0n);
      await vault.connect(lender).claim();
      totalClaimed += pending;
    }
    // Full payoff (principal + accrued interest) reaches lenders.
    expect(totalClaimed).to.be.gte(USDC(6_000_000));
  });

  it("exposes vault() for the registry encumbered-transfer rule", async function () {
    const c = await deployAll();
    const { loan, vault } = await createFundedLoan(c);
    expect(await loan.vault()).to.equal(await vault.getAddress());
  });

  it("allows payRevenue and repay when the oracle is stale", async function () {
    const c = await deployAll();
    const { loan } = await createFundedLoan(c);

    const maxStaleness = await c.oracle.maxStaleness();
    await increaseTime(Number(maxStaleness) + 1);

    const revenue = USDC(50_000);
    await c.usdc.mint(await c.customer.getAddress(), revenue);
    await c.usdc.connect(c.customer).approve(await loan.getAddress(), revenue);
    await expect(loan.connect(c.customer).payRevenue(revenue)).to.emit(loan, "WaterfallExecuted");

    const repayAmt = USDC(10_000);
    await c.usdc.mint(await c.borrower.getAddress(), repayAmt);
    await c.usdc.connect(c.borrower).approve(await loan.getAddress(), repayAmt);
    await expect(loan.connect(c.borrower).repay(repayAmt)).to.emit(loan, "Repayment");

    expect(await loan.status()).to.equal(2n); // Active
  });

  it("reverts checkCovenant with StalePrice when the oracle is stale", async function () {
    const c = await deployAll();
    const { loan } = await createFundedLoan(c);

    const maxStaleness = await c.oracle.maxStaleness();
    await increaseTime(Number(maxStaleness) + 1);

    await expect(loan.checkCovenant()).to.be.revertedWithCustomError(c.oracle, "StalePrice");
  });
});
