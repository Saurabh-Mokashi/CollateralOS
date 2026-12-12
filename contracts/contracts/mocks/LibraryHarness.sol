// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {LoanMath} from "../libraries/LoanMath.sol";
import {Waterfall} from "../libraries/Waterfall.sol";

/// @dev Test-only harness to exercise pure library logic.
contract LibraryHarness {
    function accrueInterest(uint256 principal, uint16 aprBps, uint256 dt) external pure returns (uint256) {
        return LoanMath.accrueInterest(principal, aprBps, dt);
    }

    function cumulativePrincipalDue(uint256 principal, uint32 k, uint32 numPeriods)
        external
        pure
        returns (uint256)
    {
        return LoanMath.cumulativePrincipalDue(principal, k, numPeriods);
    }

    function periodsElapsed(uint64 activatedAt, uint32 periodLength, uint32 numPeriods, uint64 nowTs)
        external
        pure
        returns (uint32)
    {
        return LoanMath.periodsElapsed(activatedAt, periodLength, numPeriods, nowTs);
    }

    function nextDueDate(uint64 activatedAt, uint32 periodLength, uint32 numPeriods, uint64 nowTs)
        external
        pure
        returns (uint64)
    {
        return LoanMath.nextDueDate(activatedAt, periodLength, numPeriods, nowTs);
    }

    function ltvBps(uint256 outstandingPrincipal, uint256 reserve, uint256 collateralValue)
        external
        pure
        returns (uint256)
    {
        return LoanMath.ltvBps(outstandingPrincipal, reserve, collateralValue);
    }

    function scheduledPrincipalDue(
        uint256 principal,
        uint256 principalPaid,
        uint256 outstandingPrincipal,
        uint32 k,
        uint32 numPeriods
    ) external pure returns (uint256) {
        return LoanMath.scheduledPrincipalDue(principal, principalPaid, outstandingPrincipal, k, numPeriods);
    }

    function waterfallCompute(
        uint256 amount,
        uint256 accruedInterest,
        uint256 scheduledPrincipal,
        uint256 outstandingPrincipal,
        uint256 reserveBalance,
        uint256 reserveTarget,
        bool isBreach
    )
        external
        pure
        returns (uint256 toInterest, uint256 toPrincipal, uint256 toReserve, uint256 toBorrower, uint256 toPrepay)
    {
        Waterfall.Split memory s = Waterfall.compute(
            amount,
            accruedInterest,
            scheduledPrincipal,
            outstandingPrincipal,
            reserveBalance,
            reserveTarget,
            isBreach
        );
        return (s.toInterest, s.toPrincipal, s.toReserve, s.toBorrower, s.toPrepay);
    }
}
