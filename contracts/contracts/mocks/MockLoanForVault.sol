// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ILoanVault} from "../interfaces/ILoanVault.sol";
import {IAssetBackedLoan} from "../interfaces/IAssetBackedLoan.sol";

/// @dev Minimal loan stub so vault unit/fuzz tests can drive distribute without the full loan.
contract MockLoanForVault {
    IAssetBackedLoan.Status public status = IAssetBackedLoan.Status.Funding;
    ILoanVault public vault;

    function setStatus(IAssetBackedLoan.Status s) external {
        status = s;
    }

    function setVault(address v) external {
        vault = ILoanVault(v);
    }

    function callDistribute(uint256 amount) external {
        vault.distribute(amount);
    }

    function callOnDefault() external {
        vault.onDefault();
    }

    function callReleaseToBorrower() external {
        vault.releaseToBorrower();
    }

    function markClosed() external {
        // no-op for vault liquidate tests that need the callback
    }
}
