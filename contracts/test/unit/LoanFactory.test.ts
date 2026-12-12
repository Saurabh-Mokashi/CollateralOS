import { expect } from "chai";
import { ethers } from "hardhat";
import { deployAll, mintDemoAsset, USDC, GPU_H100 } from "../helpers/fixtures";
import { latest } from "../helpers/time";

describe("LoanFactory", function () {
  it("creates clones, sets lien, escrows NFT, and lists the loan", async function () {
    const c = await deployAll();
    const collateralId = await mintDemoAsset(c, c.borrower);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);
    await c.registry.connect(c.borrower).approve(await c.factory.getAddress(), collateralId);

    const now = await latest();
    const tx = await c.factory.connect(c.borrower).createLoan({
      collateralId,
      principal: USDC(6_000_000),
      aprBps: 1100,
      numPeriods: 12,
      periodLength: 30 * 24 * 60 * 60,
      gracePeriod: 7 * 24 * 60 * 60,
      maxLtvBps: 8000,
      originationMaxLtvBps: 7000,
      curePeriod: 14 * 24 * 60 * 60,
      fundingDeadline: now + 7 * 24 * 60 * 60,
      minTicket: USDC(10_000),
      reserveTarget: USDC(100_000),
      agreementHash: ethers.id("agr"),
    });
    await expect(tx).to.emit(c.factory, "LoanCreated");

    const loans = await c.factory.allLoans();
    expect(loans.length).to.equal(1);
    const loan = await ethers.getContractAt("AssetBackedLoan", loans[0]);
    expect(await c.registry.ownerOf(collateralId)).to.equal(loans[0]);
    expect(await c.registry.lienHolder(collateralId)).to.equal(loans[0]);
    expect(await loan.borrower()).to.equal(await c.borrower.getAddress());
  });

  it("reverts if caller does not own collateral or asset is encumbered", async function () {
    const c = await deployAll();
    const collateralId = await mintDemoAsset(c, c.borrower);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);
    const now = await latest();
    const params = {
      collateralId,
      principal: USDC(1_000_000),
      aprBps: 1000,
      numPeriods: 12,
      periodLength: 86400,
      gracePeriod: 86400,
      maxLtvBps: 8000,
      originationMaxLtvBps: 7000,
      curePeriod: 86400,
      fundingDeadline: now + 86400,
      minTicket: USDC(10_000),
      reserveTarget: 0n,
      agreementHash: ethers.id("agr"),
    };

    await expect(c.factory.connect(c.lenderA).createLoan(params)).to.be.revertedWithCustomError(
      c.factory,
      "NotCollateralOwner"
    );

    // Lien set while borrower still owns the NFT (manager path).
    await c.registry.setLien(collateralId, await c.lenderA.getAddress());
    await c.registry.connect(c.borrower).approve(await c.factory.getAddress(), collateralId);
    await expect(c.factory.connect(c.borrower).createLoan(params)).to.be.revertedWithCustomError(
      c.factory,
      "AlreadyEncumbered"
    );
  });
});
