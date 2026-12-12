// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IAssetBackedLoan} from "../interfaces/IAssetBackedLoan.sol";
import {ILoanVault} from "../interfaces/ILoanVault.sol";
import {ICollateralRegistry} from "../interfaces/ICollateralRegistry.sol";
import {IValuationOracle} from "../interfaces/IValuationOracle.sol";
import {LoanMath} from "../libraries/LoanMath.sol";
import {Waterfall} from "../libraries/Waterfall.sol";

/// @title AssetBackedLoan
/// @notice Loan state machine: funding, accrual, covenant, waterfall, default, repayment.
contract AssetBackedLoan is Initializable, ReentrancyGuard, IAssetBackedLoan {
    using SafeERC20 for IERC20;

    // --- immutable-after-init config ---
    address public borrower;
    address public vault; // public getter for registry encumbered-transfer rule (CR-001)
    IERC20 public usdc;
    ICollateralRegistry public registry;
    IValuationOracle public oracle;
    uint256 public collateralId;

    uint256 public principal;
    uint16 public aprBps;
    uint32 public numPeriods;
    uint32 public periodLength;
    uint32 public gracePeriod;
    uint16 public maxLtvBps;
    uint16 public originationMaxLtvBps;
    uint32 public curePeriod;
    uint64 public fundingDeadline;
    uint256 public reserveTarget;
    bytes32 public agreementHash;

    // --- mutable state ---
    Status private _status;
    uint256 private _outstandingPrincipal;
    uint256 public interestAccrued;
    uint256 public principalPaid;
    uint256 public reserveBal;
    uint64 public lastAccrual;
    uint64 public activatedAt;
    uint64 private _cureDeadline;

    error NotFunding();
    error NotActiveOrBreach();
    error NotBreach();
    error FundingNotComplete();
    error FundingStillOpen();
    error FullyFunded();
    error OriginationLtvExceeded();
    error Overpayment();
    error ZeroAmount();
    error CureNotExpired();
    error BadStatus();
    error NotVault();
    error ZeroCollateralValue();

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    struct InitParams {
        address borrower;
        address vault;
        address usdc;
        address registry;
        address oracle;
        uint256 collateralId;
        uint256 principal;
        uint16 aprBps;
        uint32 numPeriods;
        uint32 periodLength;
        uint32 gracePeriod;
        uint16 maxLtvBps;
        uint16 originationMaxLtvBps;
        uint32 curePeriod;
        uint64 fundingDeadline;
        uint256 reserveTarget;
        bytes32 agreementHash;
    }

    function initialize(InitParams calldata p) external initializer {
        borrower = p.borrower;
        vault = p.vault;
        usdc = IERC20(p.usdc);
        registry = ICollateralRegistry(p.registry);
        oracle = IValuationOracle(p.oracle);
        collateralId = p.collateralId;
        principal = p.principal;
        _outstandingPrincipal = p.principal;
        aprBps = p.aprBps;
        numPeriods = p.numPeriods;
        periodLength = p.periodLength;
        gracePeriod = p.gracePeriod;
        maxLtvBps = p.maxLtvBps;
        originationMaxLtvBps = p.originationMaxLtvBps;
        curePeriod = p.curePeriod;
        fundingDeadline = p.fundingDeadline;
        reserveTarget = p.reserveTarget;
        agreementHash = p.agreementHash;
        _status = Status.Funding;
    }

    // -------------------------------------------------------------------------
    // External actions
    // -------------------------------------------------------------------------

    function activate() external nonReentrant {
        if (_status != Status.Funding) revert NotFunding();
        if (ILoanVault(vault).totalRaised() < principal) revert FundingNotComplete();

        uint256 ltv = _ltvBps();
        if (ltv > originationMaxLtvBps) revert OriginationLtvExceeded();

        _status = Status.Active;
        activatedAt = uint64(block.timestamp);
        lastAccrual = uint64(block.timestamp);

        ILoanVault(vault).releaseToBorrower();
        emit LoanActivated();
    }

    function cancelFunding() external nonReentrant {
        if (_status != Status.Funding) revert NotFunding();
        if (block.timestamp <= fundingDeadline) revert FundingStillOpen();
        if (ILoanVault(vault).totalRaised() >= principal) revert FullyFunded();

        _status = Status.Cancelled;
        _returnCollateralToBorrower();
        emit FundingCancelled();
    }

    function payRevenue(uint256 amount) external nonReentrant {
        if (_status != Status.Active && _status != Status.Breach) revert NotActiveOrBreach();
        if (amount == 0) revert ZeroAmount();

        _accrue();
        usdc.safeTransferFrom(msg.sender, address(this), amount);

        bool isBreach = _status == Status.Breach;
        uint256 schedDue = _scheduledPrincipalDue();
        Waterfall.Split memory s = Waterfall.compute(
            amount,
            interestAccrued,
            schedDue,
            _outstandingPrincipal,
            reserveBal,
            reserveTarget,
            isBreach
        );

        interestAccrued -= s.toInterest;
        _outstandingPrincipal -= s.toPrincipal + s.toPrepay;
        principalPaid += s.toPrincipal + s.toPrepay;
        reserveBal += s.toReserve;

        uint256 toVault = s.toInterest + s.toPrincipal + s.toPrepay;
        if (toVault > 0) {
            usdc.safeTransfer(vault, toVault);
            ILoanVault(vault).distribute(toVault);
        }
        if (s.toBorrower > 0) {
            usdc.safeTransfer(borrower, s.toBorrower);
        }

        emit WaterfallExecuted(amount, s.toInterest, s.toPrincipal, s.toReserve, s.toBorrower, s.toPrepay);

        _tryCompleteRepayment();
        if (_status == Status.Active || _status == Status.Breach) {
            _updateCovenantAfterPayment();
        }
    }

    function repay(uint256 amount) external nonReentrant {
        if (_status != Status.Active && _status != Status.Breach) revert NotActiveOrBreach();
        if (amount == 0) revert ZeroAmount();

        _accrue();
        uint256 debt = interestAccrued + _outstandingPrincipal;
        if (amount == type(uint256).max) {
            amount = debt;
        } else if (amount > debt) {
            revert Overpayment();
        }

        usdc.safeTransferFrom(msg.sender, address(this), amount);

        uint256 toInterest = amount < interestAccrued ? amount : interestAccrued;
        uint256 toPrincipal = amount - toInterest;
        interestAccrued -= toInterest;
        _outstandingPrincipal -= toPrincipal;
        principalPaid += toPrincipal;

        usdc.safeTransfer(vault, amount);
        ILoanVault(vault).distribute(amount);

        emit Repayment(msg.sender, toInterest, toPrincipal);

        _tryCompleteRepayment();
        if (_status == Status.Active || _status == Status.Breach) {
            _updateCovenantAfterPayment();
        }
    }

    function checkCovenant() external returns (Status) {
        if (_status != Status.Active && _status != Status.Breach) {
            return _status;
        }
        _accrue();
        return _updateCovenant();
    }

    function declareDefault() external nonReentrant {
        if (_status != Status.Breach) revert NotBreach();
        if (block.timestamp <= _cureDeadline) revert CureNotExpired();

        _accrue();
        _status = Status.Defaulted;

        // NFT -> vault; reserve -> vault as recovery
        IERC721(address(registry)).transferFrom(address(this), vault, collateralId);

        uint256 reserve = reserveBal;
        reserveBal = 0;
        if (reserve > 0) {
            usdc.safeTransfer(vault, reserve);
            ILoanVault(vault).distribute(reserve);
        }

        ILoanVault(vault).onDefault();
        emit LoanDefaulted();
    }

    /// @notice Called by the vault after liquidation. Releases lien and moves to Closed.
    function markClosed() external {
        if (msg.sender != vault) revert NotVault();
        if (_status != Status.Defaulted) revert BadStatus();
        _status = Status.Closed;
        registry.releaseLien(collateralId);
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    function status() external view returns (Status) {
        return _status;
    }

    function outstandingPrincipal() external view returns (uint256) {
        return _outstandingPrincipal;
    }

    function accruedInterest() external view returns (uint256) {
        if (_status != Status.Active && _status != Status.Breach) {
            return interestAccrued;
        }
        uint256 dt = block.timestamp - lastAccrual;
        return interestAccrued + LoanMath.accrueInterest(_outstandingPrincipal, aprBps, dt);
    }

    function currentLtvBps() external view returns (uint256) {
        return _ltvBps();
    }

    function nextDueDate() external view returns (uint64) {
        return LoanMath.nextDueDate(activatedAt, periodLength, numPeriods, uint64(block.timestamp));
    }

    function scheduledPrincipalDue() external view returns (uint256) {
        return _scheduledPrincipalDue();
    }

    function reserveBalance() external view returns (uint256) {
        return reserveBal;
    }

    function cureDeadline() external view returns (uint64) {
        return _cureDeadline;
    }

    // -------------------------------------------------------------------------
    // Internal
    // -------------------------------------------------------------------------

    function _accrue() internal {
        if (_status != Status.Active && _status != Status.Breach) return;
        uint64 nowTs = uint64(block.timestamp);
        if (nowTs <= lastAccrual) return;
        uint256 dt = nowTs - lastAccrual;
        interestAccrued += LoanMath.accrueInterest(_outstandingPrincipal, aprBps, dt);
        lastAccrual = nowTs;
    }

    function _scheduledPrincipalDue() internal view returns (uint256) {
        if (_status != Status.Active && _status != Status.Breach) return 0;
        uint32 k = LoanMath.periodsElapsed(activatedAt, periodLength, numPeriods, uint64(block.timestamp));
        return LoanMath.scheduledPrincipalDue(principal, principalPaid, _outstandingPrincipal, k, numPeriods);
    }

    function _ltvBps() internal view returns (uint256) {
        uint256 value = oracle.valueOf(address(registry), collateralId);
        if (value == 0) revert ZeroCollateralValue();
        return LoanMath.ltvBps(_outstandingPrincipal, reserveBal, value);
    }

    /// @dev Soft oracle read for payment paths. Stale/zero value returns success=false
    ///      so payments never revert; LTV is skipped until a valid price is available.
    function _tryCollateralValue() internal view returns (bool success, uint256 value) {
        try oracle.valueOf(address(registry), collateralId) returns (uint256 v) {
            if (v == 0) {
                return (false, 0);
            }
            return (true, v);
        } catch {
            return (false, 0);
        }
    }

    function _hasMissedPayment() internal view returns (bool) {
        if (activatedAt == 0) return false;
        uint64 nowTs = uint64(block.timestamp);
        for (uint32 k = 1; k <= numPeriods; k++) {
            uint64 due = activatedAt + uint64(uint256(k) * uint256(periodLength));
            if (nowTs <= due + gracePeriod) {
                break;
            }
            uint256 cumDue = LoanMath.cumulativePrincipalDue(principal, k, numPeriods);
            if (principalPaid < cumDue) {
                return true;
            }
        }
        return false;
    }

    function _applyCovenant(uint256 ltv, bool haveLtv) internal returns (Status) {
        bool ltvBreach = haveLtv && ltv > maxLtvBps;
        bool missed = _hasMissedPayment();
        bool inBreach = ltvBreach || missed;

        if (_status == Status.Active && inBreach) {
            _status = Status.Breach;
            _cureDeadline = uint64(block.timestamp) + curePeriod;
            emit CovenantBreached(ltv, ltvBreach ? BreachReason.LTV : BreachReason.MISSED_PAYMENT);
        } else if (_status == Status.Breach && !inBreach && haveLtv) {
            // Do not cure without a valid price (cannot confirm LTV is under the covenant).
            _status = Status.Active;
            _cureDeadline = 0;
            emit BreachCured(ltv);
        }
        return _status;
    }

    function _updateCovenant() internal returns (Status) {
        return _applyCovenant(_ltvBps(), true);
    }

    function _updateCovenantAfterPayment() internal returns (Status) {
        (bool ok, uint256 value) = _tryCollateralValue();
        if (!ok) {
            return _applyCovenant(0, false);
        }
        uint256 ltv = LoanMath.ltvBps(_outstandingPrincipal, reserveBal, value);
        return _applyCovenant(ltv, true);
    }

    function _tryCompleteRepayment() internal {
        if (_outstandingPrincipal == 0 && interestAccrued == 0 && (_status == Status.Active || _status == Status.Breach)) {
            _status = Status.Repaid;
            _returnCollateralToBorrower();

            uint256 reserve = reserveBal;
            reserveBal = 0;
            if (reserve > 0) {
                usdc.safeTransfer(borrower, reserve);
            }
            emit LoanRepaid();
        }
    }

    function _returnCollateralToBorrower() internal {
        registry.releaseLien(collateralId);
        IERC721(address(registry)).transferFrom(address(this), borrower, collateralId);
    }
}
