import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { CollateralRegistry, ValuationOracle } from "../../typechain-types";
import type { Signer } from "ethers";

const GPU_H100 = ethers.keccak256(ethers.toUtf8Bytes("GPU_H100"));
const REAL_ESTATE = ethers.keccak256(ethers.toUtf8Bytes("REAL_ESTATE"));
const DAY = 24 * 60 * 60;
const FIVE_YEARS = 5 * 365 * DAY;
const BPS = 10_000n;

type AssetOverrides = {
  assetType?: string;
  externalId?: string;
  purchaseValue?: bigint;
  acquiredAt?: bigint;
  usefulLife?: bigint;
  residualBps?: number;
  docHash?: string;
};

function makeAsset(overrides: AssetOverrides = {}) {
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

/** Mirror of the Solidity formula with the same integer division order. */
function computeValue(
  asset: ReturnType<typeof makeAsset>,
  indexBps: number,
  now: number
): bigint {
  const age = BigInt(now) > asset.acquiredAt ? BigInt(now) - asset.acquiredAt : 0n;
  const cappedAge = age > asset.usefulLife ? asset.usefulLife : age;
  const residual = BigInt(asset.residualBps);
  const deprFactor =
    asset.usefulLife === 0n
      ? residual
      : BPS - ((BPS - residual) * cappedAge) / asset.usefulLife;
  return (((asset.purchaseValue * deprFactor) / BPS) * BigInt(indexBps)) / BPS;
}

async function deployOracleFixture() {
  const [admin, updater, registrar, borrower, other] = await ethers.getSigners();

  const registry = await ethers.deployContract("CollateralRegistry");
  await registry.waitForDeployment();

  const oracle = await ethers.deployContract("ValuationOracle");
  await oracle.waitForDeployment();

  await registry.grantRole(await registry.REGISTRAR_ROLE(), registrar.address);
  await oracle.grantRole(await oracle.UPDATER_ROLE(), updater.address);

  return { registry, oracle, admin, updater, registrar, borrower, other };
}

async function mintAsset(
  registry: CollateralRegistry,
  registrar: Signer,
  owner: Signer,
  overrides: AssetOverrides = {}
) {
  const asset = makeAsset(overrides);
  await registry.connect(registrar).mintAsset(owner.address, asset);
  return asset;
}

/** Mint at an exact next-block timestamp so age math is deterministic. */
/**
 * Ethers contract proxies collide with Object.prototype.valueOf for the frozen
 * valueOf(uint256) method name, so call it explicitly through getFunction.
 */
function readValue(oracle: ValuationOracle, registry: string, tokenId: bigint) {
  return oracle.getFunction("valueOf")(registry, tokenId);
}

async function mintAtTimestamp(
  registry: CollateralRegistry,
  registrar: Signer,
  owner: Signer,
  timestamp: number,
  overrides: AssetOverrides = {}
) {
  await time.setNextBlockTimestamp(timestamp);
  return mintAsset(registry, registrar, owner, overrides);
}

describe("ValuationOracle", function () {
  describe("deployment", function () {
    it("defaults maxStaleness to one day and makes the deployer admin", async function () {
      const { oracle, admin } = await loadFixture(deployOracleFixture);

      expect(await oracle.maxStaleness()).to.equal(BigInt(DAY));
      expect(await oracle.hasRole(await oracle.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(true);
    });
  });

  describe("setMarketIndex", function () {
    it("stores the index and timestamp and emits an event", async function () {
      const { oracle, updater } = await loadFixture(deployOracleFixture);

      const tx = await oracle.connect(updater).setMarketIndex(GPU_H100, 9_500);
      const receipt = await tx.wait();
      const block = await ethers.provider.getBlock(receipt!.blockNumber);
      expect(block).to.not.equal(null);

      await expect(tx).to.emit(oracle, "MarketIndexUpdated");

      const [indexBps, updatedAt] = await oracle.marketIndex(GPU_H100);
      expect(indexBps).to.equal(9_500);
      expect(updatedAt).to.equal(BigInt(block!.timestamp));
    });

    it("overwrites an earlier index for the same asset type", async function () {
      const { oracle, updater } = await loadFixture(deployOracleFixture);

      await oracle.connect(updater).setMarketIndex(GPU_H100, 9_500);
      const first = await oracle.marketIndex(GPU_H100);

      await time.increase(60);
      await oracle.connect(updater).setMarketIndex(GPU_H100, 6_500);
      const second = await oracle.marketIndex(GPU_H100);

      expect(second[0]).to.equal(6_500);
      expect(second[1]).to.be.greaterThan(first[1]);
    });

    it("reverts for a caller without UPDATER_ROLE", async function () {
      const { oracle, other } = await loadFixture(deployOracleFixture);

      await expect(oracle.connect(other).setMarketIndex(GPU_H100, 9_000))
        .to.be.revertedWithCustomError(oracle, "AccessControlUnauthorizedAccount")
        .withArgs(other.address, await oracle.UPDATER_ROLE());
    });
  });

  describe("marketIndex", function () {
    it("returns zero values for an asset type that was never updated", async function () {
      const { oracle } = await loadFixture(deployOracleFixture);

      const [indexBps, updatedAt] = await oracle.marketIndex(REAL_ESTATE);
      expect(indexBps).to.equal(0);
      expect(updatedAt).to.equal(0n);
    });
  });

  describe("valueOf", function () {
    it("returns the purchase value at par with no depreciation", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);
      const asset = await mintAsset(registry, registrar, borrower, {
        acquiredAt: BigInt(now + 1_000), // future acquiredAt clamps age to zero
      });

      expect(await readValue(oracle, registry.target, 1n)).to.equal(asset.purchaseValue);
    });

    it("depreciates straight line to the residual over the useful life", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);

      const now = await time.latest();
      const timestamp = now + 100;
      const acquiredAt = BigInt(timestamp - FIVE_YEARS / 2);
      const asset = await mintAtTimestamp(registry, registrar, borrower, timestamp, {
        acquiredAt,
      });

      expect(await time.latest()).to.equal(timestamp);
      expect(await readValue(oracle, registry.target, 1n)).to.equal(5_750_000n * 1_000_000n);
      expect(computeValue(asset, 10_000, timestamp)).to.equal(5_750_000n * 1_000_000n);
    });

    it("floors the value at the residual once the useful life is over", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);
      await mintAsset(registry, registrar, borrower, {
        acquiredAt: BigInt(now - 10 * 365 * DAY),
        usefulLife: BigInt(FIVE_YEARS),
        residualBps: 1500,
      });

      expect(await readValue(oracle, registry.target, 1n)).to.equal(1_500_000n * 1_000_000n);
    });

    it("scales the depreciated value by the market index", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      await oracle.connect(updater).setMarketIndex(GPU_H100, 6_500);
      await mintAsset(registry, registrar, borrower, {
        acquiredAt: BigInt(now + 1_000),
      });

      expect(await readValue(oracle, registry.target, 1n)).to.equal(6_500_000n * 1_000_000n);
    });

    it("uses the exact division order from the spec", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      await oracle.connect(updater).setMarketIndex(GPU_H100, 6_500);

      const now = await time.latest();
      const timestamp = now + 100;
      const acquiredAt = BigInt(timestamp - FIVE_YEARS / 2);
      const asset = await mintAtTimestamp(registry, registrar, borrower, timestamp, {
        acquiredAt,
        purchaseValue: 12_345_678_901n,
      });

      const expected = computeValue(asset, 6_500, timestamp);
      expect(await readValue(oracle, registry.target, 1n)).to.equal(expected);
      expect(expected).to.equal(
        (((asset.purchaseValue * 5_750n) / BPS) * 6_500n) / BPS
      );
    });

    it("treats a zero useful life as fully depreciated to the residual", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);
      await mintAsset(registry, registrar, borrower, {
        acquiredAt: BigInt(now - 1),
        usefulLife: 0n,
        residualBps: 2000,
      });

      expect(await readValue(oracle, registry.target, 1n)).to.equal(2_000_000n * 1_000_000n);
    });

    it("reverts StalePrice when the asset type has no published index", async function () {
      const { registry, oracle, registrar, borrower } = await loadFixture(deployOracleFixture);
      const now = await time.latest();
      await mintAsset(registry, registrar, borrower, { acquiredAt: BigInt(now + 1_000) });

      await expect(readValue(oracle, registry.target, 1n)).to.be.revertedWithCustomError(
        oracle,
        "StalePrice"
      );
    });

    it("reverts StalePrice once the index is older than maxStaleness", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      await mintAsset(registry, registrar, borrower, { acquiredAt: BigInt(now + 1_000) });
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);

      await time.increase(DAY + 1);

      await expect(readValue(oracle, registry.target, 1n)).to.be.revertedWithCustomError(
        oracle,
        "StalePrice"
      );
    });

    it("accepts a price exactly at the staleness boundary", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      await mintAsset(registry, registrar, borrower, { acquiredAt: BigInt(now + 30 * DAY) });
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);

      await time.increase(DAY);

      expect(await readValue(oracle, registry.target, 1n)).to.equal(10_000_000n * 1_000_000n);
    });

    it("uses each asset type's own index", async function () {
      const { registry, oracle, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      const acquiredAt = BigInt(now + 1_000);
      await mintAsset(registry, registrar, borrower, { acquiredAt });
      await mintAsset(registry, registrar, borrower, {
        assetType: REAL_ESTATE,
        externalId: "Parcel 42",
        acquiredAt,
      });

      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);
      await oracle.connect(updater).setMarketIndex(REAL_ESTATE, 5_000);

      expect(await readValue(oracle, registry.target, 1n)).to.equal(10_000_000n * 1_000_000n);
      expect(await readValue(oracle, registry.target, 2n)).to.equal(5_000_000n * 1_000_000n);
    });

    it("reverts for a token that does not exist", async function () {
      const { registry, oracle, updater } = await loadFixture(deployOracleFixture);
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);

      await expect(readValue(oracle, registry.target, 99n))
        .to.be.revertedWithCustomError(registry, "ERC721NonexistentToken")
        .withArgs(99n);
    });
  });

  describe("setMaxStaleness", function () {
    it("lets the admin change the freshness window and emits an event", async function () {
      const { oracle, admin } = await loadFixture(deployOracleFixture);

      await expect(oracle.connect(admin).setMaxStaleness(BigInt(2 * DAY)))
        .to.emit(oracle, "MaxStalenessUpdated")
        .withArgs(BigInt(2 * DAY));

      expect(await oracle.maxStaleness()).to.equal(BigInt(2 * DAY));
    });

    it("reverts when a non-admin changes the window", async function () {
      const { oracle, updater, other } = await loadFixture(deployOracleFixture);

      await expect(oracle.connect(other).setMaxStaleness(BigInt(2 * DAY)))
        .to.be.revertedWithCustomError(oracle, "AccessControlUnauthorizedAccount")
        .withArgs(other.address, await oracle.DEFAULT_ADMIN_ROLE());
      await expect(oracle.connect(updater).setMaxStaleness(BigInt(2 * DAY)))
        .to.be.revertedWithCustomError(oracle, "AccessControlUnauthorizedAccount");
    });

    it("widening the window makes an old index usable again", async function () {
      const { registry, oracle, admin, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      await mintAsset(registry, registrar, borrower, { acquiredAt: BigInt(now + 30 * DAY) });
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);

      await time.increase(2 * DAY);
      await expect(readValue(oracle, registry.target, 1n)).to.be.revertedWithCustomError(
        oracle,
        "StalePrice"
      );

      await oracle.connect(admin).setMaxStaleness(BigInt(3 * DAY));
      expect(await readValue(oracle, registry.target, 1n)).to.equal(10_000_000n * 1_000_000n);
    });

    it("narrowing the window makes a previously fresh index stale", async function () {
      const { registry, oracle, admin, updater, registrar, borrower } = await loadFixture(
        deployOracleFixture
      );
      const now = await time.latest();
      await mintAsset(registry, registrar, borrower, { acquiredAt: BigInt(now + 1_000) });
      await oracle.connect(updater).setMarketIndex(GPU_H100, 10_000);

      await time.increase(2 * 60 * 60);
      expect(await readValue(oracle, registry.target, 1n)).to.equal(10_000_000n * 1_000_000n);

      await oracle.connect(admin).setMaxStaleness(BigInt(60 * 60));
      await expect(readValue(oracle, registry.target, 1n)).to.be.revertedWithCustomError(
        oracle,
        "StalePrice"
      );
    });
  });
});
