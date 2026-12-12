import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll, mintDemoAsset, USDC, GPU_H100 } from "../helpers/fixtures";
import { latest } from "../helpers/time";

const FIVE_YEARS = 5 * 365 * 24 * 60 * 60;

function makeAsset() {
  return {
    assetType: GPU_H100,
    externalId: "H100 Cluster #A17",
    purchaseValue: 10_000_000n * 1_000_000n,
    acquiredAt: 1_700_000_000n,
    usefulLife: BigInt(FIVE_YEARS),
    residualBps: 1500,
    docHash: ethers.keccak256(ethers.toUtf8Bytes("appraisal")),
  };
}

describe("Security: double pledge", function () {
  async function fixture() {
    const deployed = await deployAll();
    const { registry, deployer, borrower, lenderA, lenderB } = deployed;

    await registry.connect(deployer).mintAsset(borrower.address, makeAsset());

    return { ...deployed, tokenId: 1n, loanA: lenderA, loanB: lenderB };
  }

  it("rejects a second pledge of the same asset", async function () {
    const { registry, deployer, loanA, loanB, tokenId } = await loadFixture(fixture);

    await registry.connect(deployer).setLien(tokenId, loanA.address);

    await expect(registry.connect(deployer).setLien(tokenId, loanB.address))
      .to.be.revertedWithCustomError(registry, "AlreadyEncumbered")
      .withArgs();

    expect(await registry.lienHolder(tokenId)).to.equal(loanA.address);
  });

  it("does not let a second registered loan overwrite the lien", async function () {
    const { registry, deployer, loanA, loanB, tokenId } = await loadFixture(fixture);

    await registry.connect(deployer).registerLoan(loanA.address);
    await registry.connect(deployer).registerLoan(loanB.address);

    await registry.connect(loanA).setLien(tokenId, loanA.address);

    await expect(registry.connect(loanB).setLien(tokenId, loanB.address))
      .to.be.revertedWithCustomError(registry, "AlreadyEncumbered");

    expect(await registry.lienHolder(tokenId)).to.equal(loanA.address);
  });

  it("rejects a pledge from an unregistered account", async function () {
    const { registry, lenderA, loanA, tokenId } = await loadFixture(fixture);

    await expect(registry.connect(lenderA).setLien(tokenId, loanA.address))
      .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
      .withArgs(lenderA.address, await registry.LOAN_MANAGER_ROLE());

    expect(await registry.lienHolder(tokenId)).to.equal(ethers.ZeroAddress);
  });

  it("allows a new pledge after the previous lien is released", async function () {
    const { registry, deployer, loanA, loanB, tokenId } = await loadFixture(fixture);

    await registry.connect(deployer).setLien(tokenId, loanA.address);
    await registry.connect(loanA).releaseLien(tokenId);

    await registry.connect(deployer).setLien(tokenId, loanB.address);
    expect(await registry.lienHolder(tokenId)).to.equal(loanB.address);
  });

  it("does not let a different loan release the lien", async function () {
    const { registry, deployer, loanA, loanB, tokenId } = await loadFixture(fixture);

    await registry.connect(deployer).registerLoan(loanB.address);
    await registry.connect(deployer).setLien(tokenId, loanA.address);

    await expect(registry.connect(loanB).releaseLien(tokenId))
      .to.be.revertedWithCustomError(registry, "NotLienHolder")
      .withArgs();

    expect(await registry.lienHolder(tokenId)).to.equal(loanA.address);
  });

  it("does not let the asset owner release the lien", async function () {
    const { registry, deployer, borrower, loanA, tokenId } = await loadFixture(fixture);

    await registry.connect(deployer).setLien(tokenId, loanA.address);

    await expect(registry.connect(borrower).releaseLien(tokenId))
      .to.be.revertedWithCustomError(registry, "NotLienHolder")
      .withArgs();
  });

  it("blocks transferring an encumbered asset to an unrelated wallet", async function () {
    const { registry, deployer, borrower, loanA, loanB, tokenId } = await loadFixture(fixture);

    await registry.connect(deployer).setLien(tokenId, loanA.address);

    await expect(
      registry.connect(borrower).transferFrom(borrower.address, loanB.address, tokenId)
    )
      .to.be.revertedWithCustomError(registry, "Encumbered")
      .withArgs();

    expect(await registry.ownerOf(tokenId)).to.equal(borrower.address);
  });

  it("allows escrow into the lien holder but keeps the lien attached", async function () {
    const { registry, deployer, borrower, loanA, tokenId } = await loadFixture(fixture);

    await registry.connect(deployer).setLien(tokenId, loanA.address);
    await registry.connect(borrower).transferFrom(borrower.address, loanA.address, tokenId);

    expect(await registry.ownerOf(tokenId)).to.equal(loanA.address);
    expect(await registry.lienHolder(tokenId)).to.equal(loanA.address);
  });

  it("second createLoan on the same NFT reverts AlreadyEncumbered", async function () {
    const c = await deployAll();
    const collateralId = await mintDemoAsset(c, c.borrower);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);
    await c.registry.connect(c.borrower).approve(await c.factory.getAddress(), collateralId);

    const now = await latest();
    const params = {
      collateralId,
      principal: USDC(1_000_000),
      aprBps: 1000,
      numPeriods: 12,
      periodLength: 86_400,
      gracePeriod: 86_400,
      maxLtvBps: 8000,
      originationMaxLtvBps: 7000,
      curePeriod: 86_400,
      fundingDeadline: now + 86_400,
      minTicket: USDC(10_000),
      reserveTarget: 0n,
      agreementHash: ethers.id("double-pledge"),
    };

    // Lien while borrower still owns: factory hits AlreadyEncumbered before escrow.
    await c.registry.setLien(collateralId, await c.lenderA.getAddress());
    await expect(c.factory.connect(c.borrower).createLoan(params)).to.be.revertedWithCustomError(
      c.factory,
      "AlreadyEncumbered"
    );

    await c.registry.connect(c.lenderA).releaseLien(collateralId);
    await c.factory.connect(c.borrower).createLoan(params);

    // After escrow the borrower no longer owns the NFT; a second create is still blocked.
    await expect(c.factory.connect(c.borrower).createLoan(params)).to.be.revertedWithCustomError(
      c.factory,
      "NotCollateralOwner"
    );
    expect(await c.registry.lienHolder(collateralId)).to.not.equal(ethers.ZeroAddress);
  });

  it("borrower cannot transfer an escrowed NFT after createLoan", async function () {
    const c = await deployAll();
    const collateralId = await mintDemoAsset(c, c.borrower);
    await c.oracle.setMarketIndex(GPU_H100, 10_000);
    await c.registry.connect(c.borrower).approve(await c.factory.getAddress(), collateralId);

    const now = await latest();
    const tx = await c.factory.connect(c.borrower).createLoan({
      collateralId,
      principal: USDC(1_000_000),
      aprBps: 1000,
      numPeriods: 12,
      periodLength: 86_400,
      gracePeriod: 86_400,
      maxLtvBps: 8000,
      originationMaxLtvBps: 7000,
      curePeriod: 86_400,
      fundingDeadline: now + 86_400,
      minTicket: USDC(10_000),
      reserveTarget: 0n,
      agreementHash: ethers.id("escrow-transfer"),
    });
    const receipt = await tx.wait();
    const created = receipt!.logs
      .map((l) => {
        try {
          return c.factory.interface.parseLog({ topics: [...l.topics], data: l.data });
        } catch {
          return null;
        }
      })
      .find((e) => e && e.name === "LoanCreated");
    const loanAddr = created!.args.loan as string;

    expect(await c.registry.ownerOf(collateralId)).to.equal(loanAddr);
    expect(await c.registry.lienHolder(collateralId)).to.equal(loanAddr);

    await expect(
      c.registry
        .connect(c.borrower)
        .transferFrom(loanAddr, await c.lenderA.getAddress(), collateralId)
    ).to.be.reverted;

    await expect(
      c.registry
        .connect(c.borrower)
        ["safeTransferFrom(address,address,uint256)"](
          loanAddr,
          await c.lenderA.getAddress(),
          collateralId
        )
    ).to.be.reverted;
  });
});
