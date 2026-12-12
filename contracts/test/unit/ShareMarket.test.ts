import { expect } from "chai";
import { ethers } from "hardhat";
import { deployAll, createFundedLoan, USDC } from "../helpers/fixtures";

const PRICE_ONE_DOLLAR = USDC(1);

describe("ShareMarket", function () {
  async function deployFixture() {
    const c = await deployAll();
    return { c, market: c.shareMarket };
  }

  it("stores the USDC address", async function () {
    const { c, market } = await deployFixture();
    expect(await market.usdc()).to.equal(await c.usdc.getAddress());
  });

  it("lists shares without escrowing them", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const seller = c.lenderA;
    const sellerAddress = await seller.getAddress();
    const sharesAddress = await shares.getAddress();
    const balanceBefore = await shares.balanceOf(sellerAddress);
    const amount = USDC(1_000_000);
    const price = 970_000n;

    await expect(market.connect(seller).list(sharesAddress, amount, price))
      .to.emit(market, "Listed")
      .withArgs(1n, sellerAddress, sharesAddress, amount, price);

    expect(await shares.balanceOf(sellerAddress)).to.equal(balanceBefore);

    const listings = await market.listingsFor(sharesAddress);
    expect(listings.length).to.equal(1);
    expect(listings[0].seller).to.equal(sellerAddress);
    expect(listings[0].shareToken).to.equal(sharesAddress);
    expect(listings[0].amount).to.equal(amount);
    expect(listings[0].pricePerShare).to.equal(price);
    expect(listings[0].active).to.equal(true);
  });

  it("rejects listings with a zero amount or zero price", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const sharesAddress = await shares.getAddress();

    await expect(
      market.connect(c.lenderA).list(sharesAddress, 0n, 970_000n)
    ).to.be.revertedWithCustomError(market, "ZeroAmount");
    await expect(
      market.connect(c.lenderA).list(sharesAddress, USDC(1_000), 0n)
    ).to.be.revertedWithCustomError(market, "ZeroAmount");
  });

  it("buys a full listing and pays the seller", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const seller = c.lenderA;
    const buyer = c.customer;
    const sellerAddress = await seller.getAddress();
    const buyerAddress = await buyer.getAddress();
    const sharesAddress = await shares.getAddress();
    const marketAddress = await market.getAddress();

    const amount = USDC(1_000_000);
    const price = 970_000n;
    const totalPrice = (amount * price) / USDC(1);

    await market.connect(seller).list(sharesAddress, amount, price);
    await shares.connect(seller).approve(marketAddress, amount);
    await c.usdc.mint(buyerAddress, totalPrice);
    await c.usdc.connect(buyer).approve(marketAddress, totalPrice);

    const sellerSharesBefore = await shares.balanceOf(sellerAddress);
    const sellerUsdcBefore = await c.usdc.balanceOf(sellerAddress);

    await expect(market.connect(buyer).buy(1n, amount))
      .to.emit(market, "Bought")
      .withArgs(1n, buyerAddress, amount, totalPrice);

    expect(await shares.balanceOf(buyerAddress)).to.equal(amount);
    expect(await shares.balanceOf(sellerAddress)).to.equal(sellerSharesBefore - amount);
    expect(await c.usdc.balanceOf(buyerAddress)).to.equal(0n);
    expect(await c.usdc.balanceOf(sellerAddress)).to.equal(sellerUsdcBefore + totalPrice);

    const listings = await market.listingsFor(sharesAddress);
    expect(listings[0].amount).to.equal(0n);
    expect(listings[0].active).to.equal(false);
  });

  it("supports partial fills and deactivates the listing at zero", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const seller = c.lenderA;
    const buyer = c.customer;
    const buyerAddress = await buyer.getAddress();
    const sharesAddress = await shares.getAddress();
    const marketAddress = await market.getAddress();

    const amount = USDC(1_000_000);
    const price = 970_000n;
    const firstFill = USDC(400_000);
    const secondFill = amount - firstFill;

    await market.connect(seller).list(sharesAddress, amount, price);
    await shares.connect(seller).approve(marketAddress, amount);
    await c.usdc.mint(buyerAddress, (amount * price) / USDC(1));
    await c.usdc.connect(buyer).approve(marketAddress, (amount * price) / USDC(1));

    await market.connect(buyer).buy(1n, firstFill);
    let listings = await market.listingsFor(sharesAddress);
    expect(listings[0].amount).to.equal(secondFill);
    expect(listings[0].active).to.equal(true);
    expect(await shares.balanceOf(buyerAddress)).to.equal(firstFill);

    await market.connect(buyer).buy(1n, secondFill);
    listings = await market.listingsFor(sharesAddress);
    expect(listings[0].amount).to.equal(0n);
    expect(listings[0].active).to.equal(false);
    expect(await shares.balanceOf(buyerAddress)).to.equal(amount);
  });

  it("rejects buys for unknown or inactive listings", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const sharesAddress = await shares.getAddress();

    await expect(
      market.connect(c.customer).buy(999n, 1n)
    ).to.be.revertedWithCustomError(market, "InactiveListing");

    await market.connect(c.lenderA).list(sharesAddress, USDC(1_000), 970_000n);
    await market.connect(c.lenderA).cancel(1n);
    await expect(
      market.connect(c.customer).buy(1n, 1n)
    ).to.be.revertedWithCustomError(market, "InactiveListing");
  });

  it("rejects a zero-amount buy", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);

    await market.connect(c.lenderA).list(await shares.getAddress(), USDC(1_000), 970_000n);
    await expect(
      market.connect(c.customer).buy(1n, 0n)
    ).to.be.revertedWithCustomError(market, "ZeroAmount");
  });

  it("reverts ZeroPrice when rounding makes the total price zero", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);

    await market.connect(c.lenderA).list(await shares.getAddress(), 1n, 100n);
    await expect(
      market.connect(c.customer).buy(1n, 1n)
    ).to.be.revertedWithCustomError(market, "ZeroPrice");
  });

  it("rejects a buy above the remaining listing amount", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const amount = USDC(1_000);

    await market.connect(c.lenderA).list(await shares.getAddress(), amount, 970_000n);
    await expect(
      market.connect(c.customer).buy(1n, amount + 1n)
    ).to.be.revertedWithCustomError(market, "ExceedsListing");
  });

  it("reverts ListingUnfillable when the seller lacks shares", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const seller = c.lenderA;
    const buyer = c.customer;
    const sellerAddress = await seller.getAddress();
    const buyerAddress = await buyer.getAddress();
    const sharesAddress = await shares.getAddress();
    const marketAddress = await market.getAddress();

    const tooMany = (await shares.balanceOf(sellerAddress)) + 1n;
    await market.connect(seller).list(sharesAddress, tooMany, 970_000n);
    await shares.connect(seller).approve(marketAddress, tooMany);
    await c.usdc.mint(buyerAddress, (tooMany * 970_000n) / USDC(1));
    await c.usdc.connect(buyer).approve(marketAddress, (tooMany * 970_000n) / USDC(1));

    await expect(
      market.connect(buyer).buy(1n, tooMany)
    ).to.be.revertedWithCustomError(market, "ListingUnfillable");
  });

  it("reverts ListingUnfillable when the seller allowance is too low", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const seller = c.lenderA;
    const buyer = c.customer;
    const buyerAddress = await buyer.getAddress();
    const sharesAddress = await shares.getAddress();
    const marketAddress = await market.getAddress();

    const amount = USDC(1_000);
    await market.connect(seller).list(sharesAddress, amount, 970_000n);
    await shares.connect(seller).approve(marketAddress, amount - 1n);
    await c.usdc.mint(buyerAddress, (amount * 970_000n) / USDC(1));
    await c.usdc.connect(buyer).approve(marketAddress, (amount * 970_000n) / USDC(1));

    await expect(
      market.connect(buyer).buy(1n, amount)
    ).to.be.revertedWithCustomError(market, "ListingUnfillable");
  });

  it("lets only the seller cancel and deactivates the listing", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const seller = c.lenderA;
    const sellerAddress = await seller.getAddress();
    const sharesAddress = await shares.getAddress();

    await market.connect(seller).list(sharesAddress, USDC(1_000), 970_000n);

    await expect(
      market.connect(c.customer).cancel(1n)
    ).to.be.revertedWithCustomError(market, "NotSeller");

    await expect(market.connect(seller).cancel(1n))
      .to.emit(market, "Cancelled")
      .withArgs(1n, sellerAddress);

    const listings = await market.listingsFor(sharesAddress);
    expect(listings[0].active).to.equal(false);
    expect(listings[0].amount).to.equal(0n);
  });

  it("rejects cancelling an inactive listing", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const seller = c.lenderA;

    await expect(
      market.connect(seller).cancel(999n)
    ).to.be.revertedWithCustomError(market, "InactiveListing");

    await market.connect(seller).list(await shares.getAddress(), USDC(1_000), 970_000n);
    await market.connect(seller).cancel(1n);
    await expect(
      market.connect(seller).cancel(1n)
    ).to.be.revertedWithCustomError(market, "InactiveListing");
  });

  it("groups listings by share token", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const sharesAddress = await shares.getAddress();
    const usdcAddress = await c.usdc.getAddress();

    await market.connect(c.lenderA).list(sharesAddress, USDC(1_000), 970_000n);
    await market.connect(c.lenderB).list(sharesAddress, USDC(2_000), 980_000n);
    await market.connect(c.lenderA).list(usdcAddress, USDC(3_000), 990_000n);

    expect((await market.listingsFor(sharesAddress)).length).to.equal(2);
    expect((await market.listingsFor(usdcAddress)).length).to.equal(1);
    expect((await market.listingsFor(await c.lenderC.getAddress())).length).to.equal(0);
  });

  it("returns listing ids in the same order as listingsFor", async function () {
    const { c, market } = await deployFixture();
    const { shares } = await createFundedLoan(c);
    const sharesAddress = await shares.getAddress();
    const usdcAddress = await c.usdc.getAddress();

    await market.connect(c.lenderA).list(sharesAddress, USDC(1_000), 970_000n);
    await market.connect(c.lenderB).list(sharesAddress, USDC(2_000), 980_000n);
    await market.connect(c.lenderA).list(usdcAddress, USDC(3_000), 990_000n);

    const ids = await market.listingIdsFor(sharesAddress);
    const listings = await market.listingsFor(sharesAddress);
    expect(ids.length).to.equal(listings.length);
    expect(ids).to.deep.equal([1n, 2n]);
    for (let i = 0; i < ids.length; i++) {
      expect(listings[i].shareToken).to.equal(sharesAddress);
    }

    expect(await market.listingIdsFor(usdcAddress)).to.deep.equal([3n]);
    expect(await market.listingIdsFor(await c.lenderC.getAddress())).to.deep.equal([]);
  });

  it("keeps distributions earned while listed with the seller", async function () {
    const { c, market } = await deployFixture();
    const { loan, vault, shares } = await createFundedLoan(c, { reserveTarget: 0n });
    const seller = c.lenderA;
    const buyer = c.customer;
    const sellerAddress = await seller.getAddress();
    const buyerAddress = await buyer.getAddress();
    const sharesAddress = await shares.getAddress();
    const marketAddress = await market.getAddress();

    const half = USDC(1_500_000);
    const price = PRICE_ONE_DOLLAR;
    await shares.connect(seller).approve(marketAddress, half);
    await market.connect(seller).list(sharesAddress, half, price);

    const revenue = USDC(100_000);
    await c.usdc.mint(buyerAddress, revenue);
    await c.usdc.connect(buyer).approve(await loan.getAddress(), revenue);
    await loan.connect(buyer).payRevenue(revenue);

    const pendingBefore = await vault.pending(sellerAddress);
    expect(pendingBefore).to.be.gt(0n);

    const totalPrice = (half * price) / USDC(1);
    await c.usdc.mint(buyerAddress, totalPrice);
    await c.usdc.connect(buyer).approve(marketAddress, totalPrice);
    await market.connect(buyer).buy(1n, half);

    expect(await vault.pending(sellerAddress)).to.be.closeTo(pendingBefore, 2n);
    expect(await vault.pending(buyerAddress)).to.equal(0n);

    const pendingAfterBuy = await vault.pending(sellerAddress);
    const usdcBefore = await c.usdc.balanceOf(sellerAddress);
    await vault.connect(seller).claim();
    expect(await c.usdc.balanceOf(sellerAddress)).to.equal(usdcBefore + pendingAfterBuy);
    expect(await vault.pending(sellerAddress)).to.equal(0n);
  });
});
