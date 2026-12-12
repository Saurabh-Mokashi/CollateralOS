import { ethers, network } from "hardhat";

/** Advance the local chain by `seconds` and mine one block. */
export async function increaseTime(seconds: number): Promise<void> {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine");
}

/** Timestamp of the latest mined block. */
export async function latest(): Promise<number> {
  const block = await ethers.provider.getBlock("latest");
  if (!block) {
    throw new Error("latest: no block found");
  }
  return block.timestamp;
}
