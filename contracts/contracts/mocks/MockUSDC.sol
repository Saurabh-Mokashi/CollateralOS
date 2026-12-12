// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockUSDC
/// @notice 6-decimal demo USDC. The open mint is for the local demo only, never production.
contract MockUSDC is ERC20 {
    constructor() ERC20("Mock USD Coin", "mUSDC") {}

    /// @dev USDC uses 6 decimals; keep every USDC amount in this unit across the system.
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Open mint for the demo. Documented as unsafe outside local/demo use.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
