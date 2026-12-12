import { expect } from "chai";
import { ethers } from "hardhat";
import { deployAll, createFundedLoan, USDC, GPU_H100 } from "../helpers/fixtures";
import { increaseTime } from "../helpers/time";

describe("integration 4: default and liquidation", function () {
  it("declareDefault moves NFT to vault; liquidate splits recovery by shares", async function () {
    const c = await deployAll();
    const curePeriod = 3 * 24 * 60 * 60;
    const { loan, vault, shares, collateralId } = await createFundedLoan(c, {
      curePeriod,
      reserveTarget: USDC(10_000),
    });

    await c.oracle.setMarketIndex(GPU_H100, 6500);
    await loan.checkCovenant();
    expect(await loan.status()).to.equal(3n); // Breach

    await increaseTime(curePeriod + 1);
    await loan.declareDefault();
    expect(await loan.status()).to.equal(4n); // Defaulted
    expect(await c.registry.ownerOf(collateralId)).to.equal(await vault.getAddress());

    const price = USDC(5_200_000);
    // Liquidator (deployer / admin) pays USDC and receives the NFT.
    await c.usdc.mint(await c.deployer.getAddress(), price);
    await c.usdc.connect(c.deployer).approve(await vault.getAddress(), price);

    const LIQUIDATOR_ROLE = await vault.LIQUIDATOR_ROLE();
    expect(await vault.hasRole(LIQUIDATOR_ROLE, await c.deployer.getAddress())).to.equal(true);

    await vault.connect(c.deployer).liquidate(price);
    expect(await loan.status()).to.equal(6n); // Closed
    expect(await c.registry.ownerOf(collateralId)).to.equal(await c.deployer.getAddress());
    expect(await c.registry.lienHolder(collateralId)).to.equal(ethers.ZeroAddress);

    // Recovery split proportional to shares (plus any prior reserve distribute).
    const pendingA = await vault.pending(await c.lenderA.getAddress());
    const pendingB = await vault.pending(await c.lenderB.getAddress());
    const pendingC = await vault.pending(await c.lenderC.getAddress());
    // A:B:C = 3:2:1
    expect(pendingA).to.be.closeTo((pendingA + pendingB + pendingC) * 3n / 6n, 10n);
    expect(await shares.balanceOf(await c.lenderA.getAddress())).to.equal(USDC(3_000_000));
  });
});
