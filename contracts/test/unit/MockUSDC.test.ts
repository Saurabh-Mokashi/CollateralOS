import { expect } from "chai";
import { ethers } from "hardhat";

describe("MockUSDC", function () {
  async function deployFixture() {
    const [deployer, alice, bob] = await ethers.getSigners();
    const usdc = await ethers.deployContract("MockUSDC");
    await usdc.waitForDeployment();
    return { usdc, deployer, alice, bob };
  }

  it("has the expected metadata", async function () {
    const { usdc } = await deployFixture();
    expect(await usdc.name()).to.equal("Mock USD Coin");
    expect(await usdc.symbol()).to.equal("mUSDC");
    expect(await usdc.decimals()).to.equal(6n);
  });

  it("mints to any address (demo-only open mint)", async function () {
    const { usdc, alice } = await deployFixture();
    const amount = 1_000_000n; // 1 USDC in 6dp

    await expect(usdc.mint(alice.address, amount))
      .to.emit(usdc, "Transfer")
      .withArgs(ethers.ZeroAddress, alice.address, amount);

    expect(await usdc.balanceOf(alice.address)).to.equal(amount);
    expect(await usdc.totalSupply()).to.equal(amount);
  });

  it("transfers 6-decimal amounts", async function () {
    const { usdc, alice, bob } = await deployFixture();
    await usdc.mint(alice.address, 5_000_000n);

    await expect(usdc.connect(alice).transfer(bob.address, 2_000_000n))
      .to.emit(usdc, "Transfer")
      .withArgs(alice.address, bob.address, 2_000_000n);

    expect(await usdc.balanceOf(alice.address)).to.equal(3_000_000n);
    expect(await usdc.balanceOf(bob.address)).to.equal(2_000_000n);
  });

  it("reverts when transferring more than the balance", async function () {
    const { usdc, alice, bob } = await deployFixture();
    await usdc.mint(alice.address, 1_000_000n);
    await expect(
      usdc.connect(alice).transfer(bob.address, 1_000_001n)
    ).to.be.revertedWithCustomError(usdc, "ERC20InsufficientBalance");
  });
});
