# Change Requests

Interface changes that must be approved before they are applied to the frozen files in
`contracts/contracts/interfaces/`. Until then the implementations work around the gap.

## CR-1: Loan must expose `vault()` for encumbered transfers

**Requested by:** WS1 (CollateralRegistry)
**Affects:** `IAssetBackedLoan` (or a separate minimal interface)
**Status:** WS2 added `vault()` to `AssetBackedLoan`; the interface file is unchanged.

Section 5.2 requires an encumbered NFT to move only to or from its lien holder or that loan's
vault. The registry therefore needs to read the vault address from the loan. `IAssetBackedLoan`
does not currently declare a getter.

**Assumption used in CollateralRegistry.sol:**

```solidity
interface ILoanVaultView {
    function vault() external view returns (address);
}
```

The registry performs a low-level staticcall to `loan.vault()`. If the getter is missing or the
call fails, the vault is treated as `address(0)` and only transfers to or from the lien holder are
allowed. WS2 must add `function vault() external view returns (address);` to the loan
implementation (it can live on the contract without changing `IAssetBackedLoan`).

**WS2 status:** Done. `AssetBackedLoan` exposes `address public vault`.

## CR-2: IValuationOracle is missing the admin max-staleness setter

**Requested by:** WS1 (ValuationOracle)
**Affects:** `IValuationOracle`

Section 5.3 says `maxStaleness` is "default 1 days, admin-settable", but the frozen interface only
declares the getter. `ValuationOracle` adds:

```solidity
function setMaxStaleness(uint64 newMaxStaleness) external; // DEFAULT_ADMIN_ROLE
event MaxStalenessUpdated(uint64 maxStaleness);
```

No existing signature changes. If the interface is updated, the setter and event should be moved
into it.

## CR-3: Extra implementation errors for invalid inputs

**Requested by:** WS1 (CollateralRegistry)
**Affects:** none (implementation-only, interface unchanged)

`ICollateralRegistry` only declares `AlreadyEncumbered` and `Encumbered`. The registry adds two
errors for inputs the interface does not cover:

```solidity
error InvalidLoan();   // setLien/registerLoan with address(0)
error NotLienHolder(); // releaseLien by anyone except the current lien holder
```

These can be promoted to the interface in a future revision if the team wants one canonical error
list.

## Tooling note: `valueOf` collides with `Object.prototype.valueOf`

**Affects:** tests and frontend, not the contract

`IValuationOracle.valueOf` is part of the frozen interface, but in JavaScript and TypeScript an
ethers contract proxy resolves `.valueOf` to `Object.prototype.valueOf`, which returns the contract
object instead of calling the Solidity function. Call it explicitly:

```ts
const value = await oracle.getFunction("valueOf")(registryAddress, tokenId);
```

The WS1 tests use this pattern. Frontend code must do the same.


## CR-4: Missed-payment interest wording (Section 5.5)

**Requested by:** WS2 (AssetBackedLoan)
**Affects:** docs/TECH_PLAN.md Section 5.5 (clarification; no interface change)

Continuous per-second accrual means `accruedInterest() > 0` almost always after a due date, even
when interest due at that date was paid. Treating "accrued interest older than the due date is
unpaid" as `interestAccrued > 0` would false-trigger `MISSED_PAYMENT`.

**WS2 behavior:** `MISSED_PAYMENT` uses the principal schedule only: for the largest `k` with
`now > dueDate(k) + gracePeriod`, breach if `principalPaid < principal * k / numPeriods`.

**Proposal:** clarify Section 5.5 to match principal-schedule detection, or define a per-period
interest snapshot at each `dueDate(k)`.

## CR-5: Compiler 0.8.28 with evmVersion cancun

**Requested by:** WS1
**Affects:** `contracts/hardhat.config.ts` (Section 2 pins 0.8.24)

OpenZeppelin 5.6.1 `Bytes.sol` uses the `mcopy` opcode, which solc 0.8.24 rejects. The config
now compiles with solc 0.8.28 and `evmVersion: "cancun"`. Contract pragmas stay `^0.8.24`.
**Status:** Pending owner approval.

## CR-6: `repay(type(uint256).max)` means full payoff (Aave convention)

**Requested by:** WS2 (AssetBackedLoan)
**Affects:** `IAssetBackedLoan.repay` semantics (docs/TECH_PLAN.md Section 5.5); signature unchanged
**Status:** Approved by owner.

`repay(uint256 amount)` treats `amount == type(uint256).max` as "pay the full current debt".
On that path the loan accrues first, then pulls exactly `interestAccrued + outstandingPrincipal`
via `safeTransferFrom` (never the approved allowance), applies interest then principal, and
completes repayment in the same transaction via `_tryCompleteRepayment` (lien released, NFT
returned, leftover reserve to borrower, status `Repaid`).

Any finite amount above debt still reverts `Overpayment()`. `amount == 0` still reverts
`ZeroAmount()`. Exact-amount same-transaction payoff (e.g. via `RepayHelper`) remains valid.
