// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IAssetBackedLoan} from "../interfaces/IAssetBackedLoan.sol";

/// @dev Pulls exact current debt and repays in one transaction (avoids inter-tx accrual dust).
contract RepayHelper {
    using SafeERC20 for IERC20;

    function repayAll(IAssetBackedLoan loan, IERC20 usdc) external {
        uint256 debt = loan.outstandingPrincipal() + loan.accruedInterest();
        if (debt == 0) return;
        usdc.safeTransferFrom(msg.sender, address(this), debt);
        usdc.forceApprove(address(loan), debt);
        loan.repay(debt);
    }
}
