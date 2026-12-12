// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Waterfall
/// @notice Pure revenue split per Section 5.5.
library Waterfall {
    struct Split {
        uint256 toInterest;
        uint256 toPrincipal;
        uint256 toReserve;
        uint256 toBorrower;
        uint256 toPrepay;
    }

    /// @notice Allocate `amount` across interest, scheduled principal, reserve, borrower / prepay.
    /// @param isBreach When true, remainder after reserve is principal prepay (cash sweep).
    function compute(
        uint256 amount,
        uint256 accruedInterest,
        uint256 scheduledPrincipal,
        uint256 outstandingPrincipal,
        uint256 reserveBalance,
        uint256 reserveTarget,
        bool isBreach
    ) internal pure returns (Split memory s) {
        uint256 remaining = amount;

        // 1. Accrued interest
        s.toInterest = remaining < accruedInterest ? remaining : accruedInterest;
        remaining -= s.toInterest;

        // 2. Scheduled principal due (cannot exceed outstanding after interest path)
        uint256 principalCap = outstandingPrincipal;
        uint256 sched = scheduledPrincipal < principalCap ? scheduledPrincipal : principalCap;
        s.toPrincipal = remaining < sched ? remaining : sched;
        remaining -= s.toPrincipal;

        uint256 principalLeft = outstandingPrincipal - s.toPrincipal;

        // 3. Top up reserve
        if (reserveBalance < reserveTarget) {
            uint256 need = reserveTarget - reserveBalance;
            s.toReserve = remaining < need ? remaining : need;
            remaining -= s.toReserve;
        }

        // 4. Remainder
        if (remaining > 0) {
            if (isBreach) {
                s.toPrepay = remaining < principalLeft ? remaining : principalLeft;
                remaining -= s.toPrepay;
                // Principal exhausted: leftover has nowhere in the sweep; send to borrower.
                if (remaining > 0) {
                    s.toBorrower = remaining;
                }
            } else {
                s.toBorrower = remaining;
            }
        }
    }

    /// @notice Sum of allocated buckets (may be less than input if breach prepay capped by principal).
    function totalAllocated(Split memory s) internal pure returns (uint256) {
        return s.toInterest + s.toPrincipal + s.toReserve + s.toBorrower + s.toPrepay;
    }
}
