// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title LoanMath
/// @notice Accrual, schedule, and LTV helpers. Units: USDC 6dp, rates in bps, time in seconds.
library LoanMath {
    uint256 internal constant BPS = 10_000;
    uint256 internal constant YEAR = 365 days;
    uint256 internal constant ACC_PRECISION = 1e18;

    /// @notice Simple interest accrued over `dt` seconds on `principal` at `aprBps`.
    function accrueInterest(uint256 principal, uint16 aprBps, uint256 dt) internal pure returns (uint256) {
        if (principal == 0 || aprBps == 0 || dt == 0) {
            return 0;
        }
        return (principal * uint256(aprBps) * dt) / (BPS * YEAR);
    }

    /// @notice Cumulative straight-line principal due after period `k` completes (1-indexed).
    function cumulativePrincipalDue(
        uint256 principal,
        uint32 k,
        uint32 numPeriods
    ) internal pure returns (uint256) {
        if (k == 0 || numPeriods == 0) {
            return 0;
        }
        if (k >= numPeriods) {
            return principal;
        }
        return (principal * uint256(k)) / uint256(numPeriods);
    }

    /// @notice Periods fully elapsed since activation (capped at numPeriods).
    function periodsElapsed(
        uint64 activatedAt,
        uint32 periodLength,
        uint32 numPeriods,
        uint64 nowTs
    ) internal pure returns (uint32) {
        if (activatedAt == 0 || nowTs <= activatedAt || periodLength == 0) {
            return 0;
        }
        uint256 elapsed = uint256(nowTs - activatedAt);
        uint256 k = elapsed / uint256(periodLength);
        if (k > numPeriods) {
            return numPeriods;
        }
        return uint32(k);
    }

    /// @notice Next schedule due timestamp (unix seconds).
    function nextDueDate(
        uint64 activatedAt,
        uint32 periodLength,
        uint32 numPeriods,
        uint64 nowTs
    ) internal pure returns (uint64) {
        if (activatedAt == 0 || periodLength == 0 || numPeriods == 0) {
            return 0;
        }
        uint32 k = periodsElapsed(activatedAt, periodLength, numPeriods, nowTs);
        if (k >= numPeriods) {
            return activatedAt + uint64(uint256(numPeriods) * uint256(periodLength));
        }
        return activatedAt + uint64(uint256(k + 1) * uint256(periodLength));
    }

    /// @notice LTV in bps: (principal - reserve) * 10_000 / collateralValue. Zero collateral reverts by caller.
    function ltvBps(uint256 outstandingPrincipal, uint256 reserve, uint256 collateralValue)
        internal
        pure
        returns (uint256)
    {
        uint256 netDebt = outstandingPrincipal > reserve ? outstandingPrincipal - reserve : 0;
        return (netDebt * BPS) / collateralValue;
    }

    /// @notice Scheduled principal still owed under the cumulative schedule, capped by outstanding.
    function scheduledPrincipalDue(
        uint256 principal,
        uint256 principalPaid,
        uint256 outstandingPrincipal,
        uint32 k,
        uint32 numPeriods
    ) internal pure returns (uint256) {
        uint256 cumulative = cumulativePrincipalDue(principal, k, numPeriods);
        if (principalPaid >= cumulative) {
            return 0;
        }
        uint256 due = cumulative - principalPaid;
        return due > outstandingPrincipal ? outstandingPrincipal : due;
    }
}
