// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {ICollateralRegistry} from "../interfaces/ICollateralRegistry.sol";
import {AssetBackedLoan} from "./AssetBackedLoan.sol";
import {LoanVault} from "./LoanVault.sol";
import {LoanShareToken} from "./LoanShareToken.sol";

/// @title LoanFactory
/// @notice Clones loan, vault, and share token implementations; registers lien and escrows NFT.
contract LoanFactory {
    using Clones for address;

    struct LoanParams {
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
        uint256 minTicket;
        uint256 reserveTarget;
        bytes32 agreementHash;
    }

    address public immutable loanImplementation;
    address public immutable vaultImplementation;
    address public immutable shareImplementation;
    ICollateralRegistry public immutable registry;
    address public immutable oracle;
    address public immutable usdc;
    address public immutable admin;

    address[] private _allLoans;
    uint256 public loanCount;

    event LoanCreated(
        address indexed loan,
        address indexed vault,
        address shares,
        address indexed borrower,
        uint256 collateralId,
        uint256 principal
    );

    error NotCollateralOwner();
    error AlreadyEncumbered();
    error ZeroAddress();
    error InvalidParams();

    constructor(
        address loanImplementation_,
        address vaultImplementation_,
        address shareImplementation_,
        address registry_,
        address oracle_,
        address usdc_,
        address admin_
    ) {
        if (
            loanImplementation_ == address(0) || vaultImplementation_ == address(0)
                || shareImplementation_ == address(0) || registry_ == address(0) || oracle_ == address(0)
                || usdc_ == address(0) || admin_ == address(0)
        ) {
            revert ZeroAddress();
        }
        loanImplementation = loanImplementation_;
        vaultImplementation = vaultImplementation_;
        shareImplementation = shareImplementation_;
        registry = ICollateralRegistry(registry_);
        oracle = oracle_;
        usdc = usdc_;
        admin = admin_;
    }

    function createLoan(LoanParams calldata p) external returns (address loan, address vault, address shares) {
        if (p.principal == 0 || p.numPeriods == 0 || p.periodLength == 0 || p.minTicket == 0) {
            revert InvalidParams();
        }
        if (IERC721(address(registry)).ownerOf(p.collateralId) != msg.sender) {
            revert NotCollateralOwner();
        }
        if (registry.lienHolder(p.collateralId) != address(0)) {
            revert AlreadyEncumbered();
        }

        loan = loanImplementation.clone();
        vault = vaultImplementation.clone();
        shares = shareImplementation.clone();

        loanCount += 1;
        string memory name_ = string.concat("CollateralOS Loan #", _uToString(loanCount));
        string memory symbol_ = string.concat("COS-", _uToString(loanCount));

        LoanShareToken(shares).initialize(name_, symbol_, vault);

        LoanVault(vault).initialize(
            loan,
            shares,
            usdc,
            msg.sender,
            address(registry),
            p.collateralId,
            admin,
            p.principal,
            p.minTicket
        );

        AssetBackedLoan(loan).initialize(
            AssetBackedLoan.InitParams({
                borrower: msg.sender,
                vault: vault,
                usdc: usdc,
                registry: address(registry),
                oracle: oracle,
                collateralId: p.collateralId,
                principal: p.principal,
                aprBps: p.aprBps,
                numPeriods: p.numPeriods,
                periodLength: p.periodLength,
                gracePeriod: p.gracePeriod,
                maxLtvBps: p.maxLtvBps,
                originationMaxLtvBps: p.originationMaxLtvBps,
                curePeriod: p.curePeriod,
                fundingDeadline: p.fundingDeadline,
                reserveTarget: p.reserveTarget,
                agreementHash: p.agreementHash
            })
        );

        registry.registerLoan(loan);
        registry.setLien(p.collateralId, loan);
        IERC721(address(registry)).transferFrom(msg.sender, loan, p.collateralId);

        _allLoans.push(loan);
        emit LoanCreated(loan, vault, shares, msg.sender, p.collateralId, p.principal);
    }

    function allLoans() external view returns (address[] memory) {
        return _allLoans;
    }

    function _uToString(uint256 v) private pure returns (string memory) {
        if (v == 0) return "0";
        uint256 temp = v;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (v != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + (v % 10)));
            v /= 10;
        }
        return string(buffer);
    }
}
