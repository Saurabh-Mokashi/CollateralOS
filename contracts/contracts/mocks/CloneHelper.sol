// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";

/// @dev Test helper to EIP-1167 clone implementations.
contract CloneHelper {
    function clone(address implementation) external returns (address) {
        return Clones.clone(implementation);
    }
}
