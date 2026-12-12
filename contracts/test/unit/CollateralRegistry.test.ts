import { expect } from "chai";
import { ethers, network } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import type { CollateralRegistry } from "../../typechain-types";
import type { Signer } from "ethers";

const GPU_H100 = ethers.keccak256(ethers.toUtf8Bytes("GPU_H100"));
const DAY = 24 * 60 * 60;
const FIVE_YEARS = 5 * 365 * DAY;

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

async function deployRegistryFixture() {
  const [admin, registrar, loanManager, borrower, other, loan, vault] = await ethers.getSigners();

  const registry = await ethers.deployContract("CollateralRegistry");
  await registry.waitForDeployment();

  await registry.grantRole(await registry.REGISTRAR_ROLE(), registrar.address);
  await registry.grantRole(await registry.LOAN_MANAGER_ROLE(), loanManager.address);

  return { registry, admin, registrar, loanManager, borrower, other, loan, vault };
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

/**
 * Install tiny runtime bytecode that returns `vaultAddress` for every call.
 * Used to emulate the loan.vault() getter without adding a mock contract.
 * Runtime: PUSH20 vault, PUSH1 0, MSTORE, PUSH1 32, PUSH1 0, RETURN.
 */
async function installVaultGetter(loanAddress: string, vaultAddress: string): Promise<void> {
  const runtime = ethers.concat(["0x73", vaultAddress, "0x60005260206000f3"]);
  await network.provider.send("hardhat_setCode", [loanAddress, runtime]);
}

describe("CollateralRegistry", function () {
  describe("deployment and metadata", function () {
    it("has the expected ERC-721 metadata and exposes both interfaces", async function () {
      const { registry } = await loadFixture(deployRegistryFixture);

      expect(await registry.name()).to.equal("CollateralOS Asset");
      expect(await registry.symbol()).to.equal("COSA");
      expect(await registry.supportsInterface("0x80ac58cd")).to.equal(true); // ERC-721
      expect(await registry.supportsInterface("0x7965db0b")).to.equal(true); // AccessControl
    });

    it("makes the deployer the default admin", async function () {
      const { registry, admin } = await loadFixture(deployRegistryFixture);

      expect(await registry.hasRole(await registry.DEFAULT_ADMIN_ROLE(), admin.address)).to.equal(
        true
      );
    });
  });

  describe("mintAsset", function () {
    it("mints an asset with sequential ids and stores its metadata", async function () {
      const { registry, registrar, borrower } = await loadFixture(deployRegistryFixture);
      const asset = makeAsset();

      await expect(registry.connect(registrar).mintAsset(borrower.address, asset))
        .to.emit(registry, "AssetMinted")
        .withArgs(1n, borrower.address, GPU_H100, asset.purchaseValue);

      expect(await registry.ownerOf(1n)).to.equal(borrower.address);

      const stored = await registry.getAsset(1n);
      expect(stored.assetType).to.equal(asset.assetType);
      expect(stored.externalId).to.equal(asset.externalId);
      expect(stored.purchaseValue).to.equal(asset.purchaseValue);
      expect(stored.acquiredAt).to.equal(asset.acquiredAt);
      expect(stored.usefulLife).to.equal(asset.usefulLife);
      expect(stored.residualBps).to.equal(asset.residualBps);
      expect(stored.docHash).to.equal(asset.docHash);
    });

    it("increments token ids across mints", async function () {
      const { registry, registrar, borrower, other } = await loadFixture(deployRegistryFixture);

      await mintAsset(registry, registrar, borrower);
      await mintAsset(registry, registrar, other, { externalId: "H100 Cluster #B02" });

      expect(await registry.ownerOf(1n)).to.equal(borrower.address);
      expect(await registry.ownerOf(2n)).to.equal(other.address);
      expect((await registry.getAsset(2n)).externalId).to.equal("H100 Cluster #B02");
    });

    it("reverts for a caller without REGISTRAR_ROLE", async function () {
      const { registry, borrower, other } = await loadFixture(deployRegistryFixture);

      await expect(
        registry.connect(other).mintAsset(borrower.address, makeAsset())
      )
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(other.address, await registry.REGISTRAR_ROLE());
    });

    it("reverts when residualBps is above 10_000", async function () {
      const { registry, registrar, borrower } = await loadFixture(deployRegistryFixture);

      await expect(
        registry.connect(registrar).mintAsset(borrower.address, makeAsset({ residualBps: 10_001 }))
      ).to.be.revertedWithCustomError(registry, "InvalidResidualBps");

      await expect(
        registry.connect(registrar).mintAsset(borrower.address, makeAsset({ residualBps: 10_000 }))
      ).to.emit(registry, "AssetMinted");
    });

    it("lets the admin grant and revoke the registrar role", async function () {
      const { registry, admin, borrower, other } = await loadFixture(deployRegistryFixture);
      const role = await registry.REGISTRAR_ROLE();

      await registry.connect(admin).grantRole(role, other.address);
      await registry.connect(other).mintAsset(borrower.address, makeAsset());

      await registry.connect(admin).revokeRole(role, other.address);
      await expect(
        registry.connect(other).mintAsset(borrower.address, makeAsset())
      ).to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount");
    });
  });

  describe("getAsset", function () {
    it("reverts for a token that does not exist", async function () {
      const { registry } = await loadFixture(deployRegistryFixture);

      await expect(registry.getAsset(999n))
        .to.be.revertedWithCustomError(registry, "ERC721NonexistentToken")
        .withArgs(999n);
    });
  });

  describe("setLien", function () {
    it("allows the loan manager to pledge a free asset", async function () {
      const { registry, registrar, loanManager, borrower, loan } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);

      await expect(registry.connect(loanManager).setLien(1n, loan.address))
        .to.emit(registry, "LienSet")
        .withArgs(1n, loan.address);

      expect(await registry.lienHolder(1n)).to.equal(loan.address);
    });

    it("allows a registered loan to pledge in its own name", async function () {
      const { registry, registrar, loanManager, borrower, loan } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);
      await registry.connect(loanManager).registerLoan(loan.address);

      await expect(registry.connect(loan).setLien(1n, loan.address))
        .to.emit(registry, "LienSet")
        .withArgs(1n, loan.address);

      expect(await registry.lienHolder(1n)).to.equal(loan.address);
    });

    it("reverts for an unregistered caller that is not the loan manager", async function () {
      const { registry, registrar, borrower, other, loan } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);

      await expect(registry.connect(other).setLien(1n, loan.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(other.address, await registry.LOAN_MANAGER_ROLE());
    });

    it("reverts AlreadyEncumbered when the asset is already pledged", async function () {
      const { registry, registrar, loanManager, borrower, loan, other } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);
      await registry.connect(loanManager).setLien(1n, loan.address);

      await expect(registry.connect(loanManager).setLien(1n, other.address))
        .to.be.revertedWithCustomError(registry, "AlreadyEncumbered")
        .withArgs();

      expect(await registry.lienHolder(1n)).to.equal(loan.address);
    });

    it("reverts for a token that does not exist", async function () {
      const { registry, loanManager, loan } = await loadFixture(deployRegistryFixture);

      await expect(registry.connect(loanManager).setLien(99n, loan.address))
        .to.be.revertedWithCustomError(registry, "ERC721NonexistentToken")
        .withArgs(99n);
    });

    it("rejects the zero address as a loan", async function () {
      const { registry, registrar, loanManager, borrower } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);

      await expect(
        registry.connect(loanManager).setLien(1n, ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(registry, "InvalidLoan");
    });
  });

  describe("releaseLien", function () {
    it("lets the current lien holder release the lien", async function () {
      const { registry, registrar, loanManager, borrower, loan } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);
      await registry.connect(loanManager).setLien(1n, loan.address);

      await expect(registry.connect(loan).releaseLien(1n))
        .to.emit(registry, "LienReleased")
        .withArgs(1n, loan.address);

      expect(await registry.lienHolder(1n)).to.equal(ethers.ZeroAddress);
    });

    it("reverts when a different account calls releaseLien", async function () {
      const { registry, registrar, loanManager, borrower, loan, other } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);
      await registry.connect(loanManager).setLien(1n, loan.address);

      await expect(registry.connect(other).releaseLien(1n))
        .to.be.revertedWithCustomError(registry, "NotLienHolder")
        .withArgs();
      await expect(registry.connect(borrower).releaseLien(1n))
        .to.be.revertedWithCustomError(registry, "NotLienHolder")
        .withArgs();
      expect(await registry.lienHolder(1n)).to.equal(loan.address);
    });

    it("reverts when the asset is not encumbered", async function () {
      const { registry, registrar, borrower, loan } = await loadFixture(deployRegistryFixture);
      await mintAsset(registry, registrar, borrower);

      await expect(registry.connect(loan).releaseLien(1n))
        .to.be.revertedWithCustomError(registry, "NotLienHolder")
        .withArgs();
    });

    it("reverts for a token that does not exist", async function () {
      const { registry, loan } = await loadFixture(deployRegistryFixture);

      await expect(registry.connect(loan).releaseLien(123n))
        .to.be.revertedWithCustomError(registry, "ERC721NonexistentToken")
        .withArgs(123n);
    });
  });

  describe("registerLoan", function () {
    it("reverts when a non-manager tries to register a loan", async function () {
      const { registry, other, loan } = await loadFixture(deployRegistryFixture);

      await expect(registry.connect(other).registerLoan(loan.address))
        .to.be.revertedWithCustomError(registry, "AccessControlUnauthorizedAccount")
        .withArgs(other.address, await registry.LOAN_MANAGER_ROLE());
    });

    it("rejects the zero address", async function () {
      const { registry, loanManager } = await loadFixture(deployRegistryFixture);

      await expect(
        registry.connect(loanManager).registerLoan(ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(registry, "InvalidLoan");
    });
  });

  describe("transfers", function () {
    it("moves a free asset normally", async function () {
      const { registry, registrar, borrower, other } = await loadFixture(deployRegistryFixture);
      await mintAsset(registry, registrar, borrower);

      await registry.connect(borrower).transferFrom(borrower.address, other.address, 1n);

      expect(await registry.ownerOf(1n)).to.equal(other.address);
    });

    it("blocks transfers of an encumbered asset to an unrelated address", async function () {
      const { registry, registrar, loanManager, borrower, other, loan } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);
      await registry.connect(loanManager).setLien(1n, loan.address);

      await expect(
        registry.connect(borrower).transferFrom(borrower.address, other.address, 1n)
      )
        .to.be.revertedWithCustomError(registry, "Encumbered")
        .withArgs();

      expect(await registry.ownerOf(1n)).to.equal(borrower.address);
    });

    it("allows an encumbered asset to move to and from its lien holder", async function () {
      const { registry, registrar, loanManager, borrower, other, loan } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);
      await registry.connect(loanManager).setLien(1n, loan.address);

      await registry.connect(borrower).transferFrom(borrower.address, loan.address, 1n);
      expect(await registry.ownerOf(1n)).to.equal(loan.address);

      await registry.connect(loan).transferFrom(loan.address, other.address, 1n);
      expect(await registry.ownerOf(1n)).to.equal(other.address);
      expect(await registry.lienHolder(1n)).to.equal(loan.address);
    });

    it("allows an encumbered asset to move to and from the loan vault", async function () {
      const { registry, registrar, loanManager, borrower, other, loan, vault } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);
      await installVaultGetter(loan.address, vault.address);
      await registry.connect(loanManager).setLien(1n, loan.address);

      await expect(
        registry.connect(borrower).transferFrom(borrower.address, other.address, 1n)
      ).to.be.revertedWithCustomError(registry, "Encumbered");

      await registry.connect(borrower).transferFrom(borrower.address, vault.address, 1n);
      expect(await registry.ownerOf(1n)).to.equal(vault.address);

      await registry.connect(vault).transferFrom(vault.address, other.address, 1n);
      expect(await registry.ownerOf(1n)).to.equal(other.address);
    });

    it("allows a transfer again after the lien is released", async function () {
      const { registry, registrar, loanManager, borrower, other, loan } = await loadFixture(
        deployRegistryFixture
      );
      await mintAsset(registry, registrar, borrower);
      await registry.connect(loanManager).setLien(1n, loan.address);
      await registry.connect(loan).releaseLien(1n);

      await registry.connect(borrower).transferFrom(borrower.address, other.address, 1n);

      expect(await registry.ownerOf(1n)).to.equal(other.address);
      expect(await registry.lienHolder(1n)).to.equal(ethers.ZeroAddress);
    });
  });
});
