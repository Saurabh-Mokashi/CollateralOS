import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll } from "../helpers/fixtures";

const GPU_H100 = ethers.keccak256(ethers.toUtf8Bytes("GPU_H100"));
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
});
