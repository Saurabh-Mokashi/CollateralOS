import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { deployAll, createFundedLoan, createLoanOnly, USDC } from "../helpers/fixtures";
import type { ValuationOracle } from "../../typechain-types";

const GPU_H100 = ethers.keccak256(ethers.toUtf8Bytes("GPU_H100"));
const REAL_ESTATE = ethers.keccak256(ethers.toUtf8Bytes("REAL_ESTATE"));
const DAY = 24 * 60 * 60;
const FIVE_YEARS = 5 * 365 * DAY;

/**
 * Ethers collides with Object.prototype.valueOf, so call the frozen method by name.
 */
function readValue(oracle: ValuationOracle, registry: string, tokenId: bigint) {
  return oracle.getFunction("valueOf")(registry, tokenId);
}

function makeAsset(overrides: { assetType?: string; acquiredAt?: bigint } = {}) {
  return {
    assetType: GPU_H100,
    externalId: "H100 Cluster #A17",
    purchaseValue: 10_000_000n * 1_000_000n,
    acquiredAt: 1_700_000_000n,
    usefulLife: BigInt(FIVE_YEARS),
    residualBps: 1500,
    docHash: ethers.keccak256(ethers.toUtf8Bytes("appraisal")),
    ...overrides,
  };
}

describe("Security: stale oracle", function () {
  async function fixture() {
    const deployed = await deployAll();
    const { registry, deployer, borrower } = deployed;
    const now = await time.latest();

    // Future acquiredAt keeps age at zero so tests isolate the market index.
    await registry
      .connect(deployer)
      .mintAsset(borrower.address, makeAsset({ acquiredAt: BigInt(now + 30 * DAY) }));

    return { ...deployed, tokenId: 1n };
  }

  it("rejects valuation once the market index is stale", async function () {
    const { registry, oracle, deployer, tokenId } = await loadFixture(fixture);

    await oracle.connect(deployer).setMarketIndex(GPU_H100, 10_000);
    await time.increase(DAY + 1);

    await expect(readValue(oracle, registry.target, tokenId)).to.be.revertedWithCustomError(
      oracle,
      "StalePrice"
    );
  });

  it("treats a never-published index as stale", async function () {
    const { registry, oracle, tokenId } = await loadFixture(fixture);

    await expect(readValue(oracle, registry.target, tokenId)).to.be.revertedWithCustomError(
      oracle,
      "StalePrice"
    );
  });

  it("accepts valuation again after a fresh update", async function () {
    const { registry, oracle, deployer, tokenId } = await loadFixture(fixture);

    await oracle.connect(deployer).setMarketIndex(GPU_H100, 10_000);
    await time.increase(DAY + 1);
    await expect(readValue(oracle, registry.target, tokenId)).to.be.revertedWithCustomError(
      oracle,
      "StalePrice"
    );

    await oracle.connect(deployer).setMarketIndex(GPU_H100, 10_000);
    expect(await readValue(oracle, registry.target, tokenId)).to.equal(10_000_000n * 1_000_000n);
  });

  it("does not let a non-updater publish or refresh an index", async function () {
    const { oracle, borrower } = await loadFixture(fixture);

    await expect(oracle.connect(borrower).setMarketIndex(GPU_H100, 10_000))
      .to.be.revertedWithCustomError(oracle, "AccessControlUnauthorizedAccount")
      .withArgs(borrower.address, await oracle.UPDATER_ROLE());
  });

  it("does not let a non-admin widen the staleness window", async function () {
    const { oracle, borrower } = await loadFixture(fixture);

    await expect(oracle.connect(borrower).setMaxStaleness(BigInt(30 * DAY)))
      .to.be.revertedWithCustomError(oracle, "AccessControlUnauthorizedAccount")
      .withArgs(borrower.address, await oracle.DEFAULT_ADMIN_ROLE());
  });

  it("an index drop lowers collateral value for covenant checks", async function () {
    const { registry, oracle, deployer, tokenId } = await loadFixture(fixture);

    await oracle.connect(deployer).setMarketIndex(GPU_H100, 10_000);
    expect(await readValue(oracle, registry.target, tokenId)).to.equal(10_000_000n * 1_000_000n);

    await oracle.connect(deployer).setMarketIndex(GPU_H100, 6_500);
    expect(await readValue(oracle, registry.target, tokenId)).to.equal(6_500_000n * 1_000_000n);
  });

  it("staleness is tracked per asset type", async function () {
    const { registry, oracle, deployer, borrower, tokenId } = await loadFixture(fixture);
    const now = await time.latest();

    await registry
      .connect(deployer)
      .mintAsset(
        borrower.address,
        makeAsset({ assetType: REAL_ESTATE, acquiredAt: BigInt(now + 1_000) })
      );

    await oracle.connect(deployer).setMarketIndex(GPU_H100, 10_000);

    expect(await readValue(oracle, registry.target, tokenId)).to.equal(10_000_000n * 1_000_000n);
    await expect(readValue(oracle, registry.target, 2n)).to.be.revertedWithCustomError(
      oracle,
      "StalePrice"
    );
  });

  it("activate reverts when the oracle price is stale", async function () {
    const c = await deployAll();
    const { loan } = await createLoanOnly(c, {
      deposits: [USDC(3_000_000), USDC(2_000_000), USDC(1_000_000)],
      activate: false,
    });

    await time.increase(DAY + 1);

    await expect(loan.activate()).to.be.revertedWithCustomError(c.oracle, "StalePrice");
  });

  it("checkCovenant reverts when the oracle price is stale", async function () {
    const c = await deployAll();
    const { loan } = await createFundedLoan(c);

    await time.increase(DAY + 1);

    await expect(loan.checkCovenant()).to.be.revertedWithCustomError(c.oracle, "StalePrice");
  });
});
