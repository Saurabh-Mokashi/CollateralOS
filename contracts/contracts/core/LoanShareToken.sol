// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ILoanShareToken} from "../interfaces/ILoanShareToken.sol";
import {ILoanVault} from "../interfaces/ILoanVault.sol";

/// @title LoanShareToken
/// @notice ERC-20 loan shares (6 decimals). Mint/burn only by the vault; transfers settle via vault hooks.
contract LoanShareToken is Initializable, ERC20, ILoanShareToken {
    address public vault;

    string private _nameOverride;
    string private _symbolOverride;

    error NotVault();
    error ZeroAddress();

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() ERC20("", "") {
        _disableInitializers();
    }

    function initialize(string memory name_, string memory symbol_, address vault_) external initializer {
        if (vault_ == address(0)) revert ZeroAddress();
        _nameOverride = name_;
        _symbolOverride = symbol_;
        vault = vault_;
    }

    function name() public view override returns (string memory) {
        return _nameOverride;
    }

    function symbol() public view override returns (string memory) {
        return _symbolOverride;
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != vault) revert NotVault();
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external {
        if (msg.sender != vault) revert NotVault();
        _burn(from, amount);
    }

    function _update(address from, address to, uint256 amount) internal override {
        ILoanVault(vault).beforeShareTransfer(from, to);
        super._update(from, to, amount);
        ILoanVault(vault).afterShareTransfer(from, to);
    }
}
