# CollateralOS: Technical Plan

Programmable asset-backed lending with tokenized loan shares.
Primary use case: GPU-backed loans (data center / neocloud financing).
Course: CS-GY 9223 Intro to Blockchain, Fall 2026 (solo project, owner: SD).

This document is the single source of truth for every agent working on the repo.
Read it fully before writing code. If something here conflicts with code, this file wins
until the owner updates it.

---

## 0. Rules for agents

1. **Interfaces are frozen first.** Section 5 defines every public function, event and error.
   Implement exactly those signatures. If you need a change, write it in `docs/CHANGE_REQUESTS.md`
   and stop; do not change an interface on your own.
2. **Every contract ships with tests.** No PR / handoff without passing `npx hardhat test`.
3. **Stay in your lane.** Each workstream (Section 10) lists the files it owns. Do not edit files
   owned by another workstream except to fix a compile error, and note it in your handoff.
4. **Units are fixed** (Section 3). Never mix decimals.
5. **Security defaults:** Solidity `^0.8.24`, OpenZeppelin v5, `SafeERC20`, `ReentrancyGuard` on every
   function that moves tokens, checks-effects-interactions order, custom errors (no revert strings).
6. **No em-dashes in any docs or UI copy** (owner preference).
7. Handoff note at the end of each task: what was built, what is tested, known gaps.

---

## 1. Product summary

A borrower (e.g. a GPU cloud company) pledges an asset (an H100 cluster) as collateral.
Many lenders fund the loan together and receive ERC-20 **loan shares**. Customer revenue from
the GPUs flows into the loan contract, which pays lenders automatically through a **waterfall**.
A price oracle plus a depreciation curve tracks collateral value. If loan-to-value (LTV) goes
above the covenant limit, the loan enters **Breach**, a cure period starts, and if not cured the
loan **Defaults**: the collateral moves to the lenders' vault and recovery money is split by shares.
Lenders can sell shares on a simple **secondary market** at any time.

The core is asset-agnostic. GPUs are the demo; real estate, auto and student loans are roadmap items.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| Contracts | Solidity 0.8.24, OpenZeppelin Contracts v5 (+ `Clones`) |
| Framework | Hardhat + TypeScript, ethers v6, chai, `@nomicfoundation/hardhat-toolbox` |
| Extra tooling | `hardhat-gas-reporter`, `solidity-coverage`, Slither (static analysis) |
| Network | Hardhat local node for dev and demo; Sepolia for one public deployment |
| Frontend | Vite + React + TypeScript, wagmi v2 + viem, TailwindCSS, Recharts |
| Package manager | pnpm (workspace with `contracts/` and `frontend/`) |

---

## 3. Units and conventions

| Quantity | Unit |
|---|---|
| USDC amounts | 6 decimals (`1e6` = $1) |
| Loan share amounts | 6 decimals; 1 share minted per 1 USDC funded |
| Rates, LTV, haircuts, indices | basis points, `10_000` = 100% |
| Time | `uint64` unix seconds |
| Year | `365 days` |
| Accumulator precision | `1e18` (`ACC_PRECISION`) |

Naming: contracts `PascalCase`; short custom errors like `error NotBorrower();` (no
`ContractName__Reason` prefixes); events in past tense (`LoanActivated`).

---

## 4. Architecture

```
                 +--------------------+
                 | CollateralRegistry |  ERC-721, one NFT per physical asset, lien flags
                 +---------+----------+
                           | lien set/release (only factory-registered loans)
+---------------+   clones  v
|  LoanFactory  |------> AssetBackedLoan  <--- ValuationOracle (market index per asset type)
+-------+-------+          |   ^  state machine, accrual, covenant, waterfall, NFT escrow
        |                  |   |
        | clones           v   | before/afterShareTransfer hooks
        +-------------> LoanVault <------> LoanShareToken (ERC-20, one per loan)
                           | funding, refunds, distribution accumulator, claims, recovery
                           v
                      ShareMarket  (list / buy / cancel shares for USDC)

MockUSDC (ERC-20, 6 dp, open mint for demo)
```

One loan = one clone each of `AssetBackedLoan`, `LoanVault`, `LoanShareToken`.
Implementations are deployed once; `LoanFactory` uses OZ `Clones` (EIP-1167) plus `initialize()`.
Reason: keeps the factory under the 24 KB contract size limit and makes each new loan cheap.
(This is a presentation talking point.)

---

## 5. Contract specifications

### 5.1 MockUSDC.sol
- ERC-20 "Mock USD Coin" / "mUSDC", 6 decimals.
- `mint(address to, uint256 amount)` open to anyone (demo only, documented as such).

### 5.2 CollateralRegistry.sol (ERC-721 + AccessControl)

Roles: `DEFAULT_ADMIN_ROLE`, `REGISTRAR_ROLE` (mints assets), `LOAN_MANAGER_ROLE` (granted to LoanFactory only).

```solidity
struct Asset {
    bytes32 assetType;        // keccak256("GPU_H100"), keccak256("REAL_ESTATE"), ...
    string  externalId;       // e.g. cluster serial / parcel ID
    uint256 purchaseValue;    // USDC 6dp
    uint64  acquiredAt;
    uint64  usefulLife;       // seconds, for straight-line depreciation
    uint16  residualBps;      // value floor as % of purchase value
    bytes32 docHash;          // hash of off-chain appraisal / invoice
}

function mintAsset(address owner, Asset calldata a) external returns (uint256 tokenId); // REGISTRAR_ROLE
function getAsset(uint256 tokenId) external view returns (Asset memory);
function setLien(uint256 tokenId, address loan) external;      // LOAN_MANAGER_ROLE or registered loan
function releaseLien(uint256 tokenId) external;                 // only current lienHolder
function lienHolder(uint256 tokenId) external view returns (address); // address(0) = free
function registerLoan(address loan) external;                   // LOAN_MANAGER_ROLE (factory)
```
Rules:
- `setLien` reverts `AlreadyEncumbered()` if `lienHolder != 0`. **This is the double-pledge guard.**
- Transfers of an encumbered NFT are allowed only to/from its lienHolder or that loan's vault
  (override `_update`). Otherwise revert `Encumbered()`.
Events: `AssetMinted(tokenId, owner, assetType, purchaseValue)`, `LienSet(tokenId, loan)`, `LienReleased(tokenId, loan)`.

### 5.3 ValuationOracle.sol (AccessControl)

Role: `UPDATER_ROLE`.
```solidity
function setMarketIndex(bytes32 assetType, uint16 indexBps) external; // UPDATER_ROLE, 10_000 = market at par
function marketIndex(bytes32 assetType) external view returns (uint16 indexBps, uint64 updatedAt);
function valueOf(address registry, uint256 tokenId) external view returns (uint256 usdcValue);
function maxStaleness() external view returns (uint64); // default 1 days, admin-settable
```
Valuation formula:
```
age          = min(now - acquiredAt, usefulLife)
deprFactor   = 10_000 - (10_000 - residualBps) * age / usefulLife      // straight line to residual
value        = purchaseValue * deprFactor / 10_000 * indexBps / 10_000
```
`valueOf` reverts `StalePrice()` if `now - updatedAt > maxStaleness`.
Event: `MarketIndexUpdated(assetType, indexBps, timestamp)`.

### 5.4 LoanFactory.sol

Holds implementation addresses for loan, vault, share token. Has `LOAN_MANAGER_ROLE` on the registry.
```solidity
struct LoanParams {
    uint256 collateralId;
    uint256 principal;          // funding target, USDC
    uint16  aprBps;             // e.g. 1000 = 10% APR
    uint32  numPeriods;         // e.g. 12
    uint32  periodLength;       // seconds, e.g. 30 days (demo: can be minutes)
    uint32  gracePeriod;        // after due date before missed payment = breach
    uint16  maxLtvBps;          // covenant, e.g. 8000
    uint16  originationMaxLtvBps; // must be satisfied to activate, e.g. 7000
    uint32  curePeriod;         // seconds
    uint64  fundingDeadline;
    uint256 minTicket;          // minimum single deposit, USDC
    uint256 reserveTarget;      // USDC kept in reserve from revenue
    bytes32 agreementHash;      // hash of off-chain loan agreement PDF
}
function createLoan(LoanParams calldata p) external returns (address loan, address vault, address shares);
function allLoans() external view returns (address[] memory);
```
Flow inside `createLoan`:
1. Caller must own `collateralId`; registry `lienHolder == 0`.
2. Clone loan, vault, share token; initialize each with cross references.
3. `registry.registerLoan(loan)`, `registry.setLien(collateralId, loan)`.
4. Pull NFT from borrower into the loan contract (escrow). Borrower must `approve` factory first.
Event: `LoanCreated(loan, vault, shares, borrower, collateralId, principal)`.

### 5.5 AssetBackedLoan.sol (core)

State machine:
```
Funding --(target met, activate)--> Active
Funding --(deadline passed, not met)--> Cancelled      [NFT returned, lien released, lenders refund]
Active  --(LTV > max OR missed payment)--> Breach      [cureDeadline = now + curePeriod]
Breach  --(LTV ok AND payments current)--> Active       [via checkCovenant / repay]
Breach  --(now > cureDeadline)--> Defaulted             [NFT -> vault]
Active|Breach --(principal == 0 and interest == 0)--> Repaid   [NFT -> borrower, lien released]
Defaulted --(vault finishes recovery)--> Closed
```
```solidity
enum Status { Funding, Cancelled, Active, Breach, Defaulted, Repaid, Closed }

function activate() external;                 // anyone; requires vault fully funded, LTV <= originationMaxLtvBps
function cancelFunding() external;            // anyone; after fundingDeadline if not fully funded
function payRevenue(uint256 amount) external; // anyone (the GPU customer); runs waterfall
function repay(uint256 amount) external;      // borrower; interest first, then principal (prepay allowed)
function checkCovenant() external returns (Status); // anyone; updates Active<->Breach
function declareDefault() external;           // anyone; Breach and now > cureDeadline

// views
function status() external view returns (Status);
function outstandingPrincipal() external view returns (uint256);
function accruedInterest() external view returns (uint256);
function currentLtvBps() external view returns (uint256);  // (principal - reserve) * 10_000 / collateralValue
function nextDueDate() external view returns (uint64);
function scheduledPrincipalDue() external view returns (uint256); // cumulative schedule minus principal paid
function reserveBalance() external view returns (uint256);
function cureDeadline() external view returns (uint64);
```
Interest: simple interest accrued per second on outstanding principal:
`accrued += principal * aprBps * dt / (10_000 * 365 days)`, updated in an internal `_accrue()` before any state change.

Schedule: straight-line principal. Cumulative principal due after period k = `principal * k / numPeriods`.
Missed payment = `now > dueDate(k) + gracePeriod` and `principalPaid < cumulativeDue(k)` or accrued interest older than the due date is unpaid.

**Waterfall (`payRevenue`)**, in order:
1. Accrued interest -> vault (`vault.distribute`)
2. Scheduled principal due -> vault
3. Top up reserve to `reserveTarget` (held in loan contract)
4. Remainder:
   - if `Active`: send to borrower
   - if `Breach`: **cash sweep**, 100% goes to principal prepayment -> vault
Emit `WaterfallExecuted(amount, toInterest, toPrincipal, toReserve, toBorrower, toPrepay)`.

`declareDefault`: transfer NFT to vault, transfer reserve USDC to vault as recovery, call `vault.onDefault()`.
On `Repaid`: release lien, return NFT to borrower, return leftover reserve to borrower.

Events: `LoanActivated`, `FundingCancelled`, `Repayment(payer, interest, principal)`, `WaterfallExecuted`,
`CovenantBreached(ltvBps, reason)`, `BreachCured(ltvBps)`, `LoanDefaulted`, `LoanRepaid`.
`reason` is an enum: `LTV`, `MISSED_PAYMENT`.

### 5.6 LoanShareToken.sol (ERC-20)
- Name `"CollateralOS Loan #<id>"`, symbol `"COS-<id>"`, 6 decimals.
- `mint` / `burn` only by its vault.
- Override `_update(from, to, amount)`:
  1. `vault.beforeShareTransfer(from, to)` (settles both users' earnings at the old balances)
  2. `super._update(from, to, amount)`
  3. `vault.afterShareTransfer(from, to)` (refreshes both users' `rewardDebt` at the new balances)
  `from == 0` (mint) and `to == 0` (burn) go through the same hooks; the vault skips address(0).
- Optional (stretch S3): `allowlist` check on transfers.

### 5.7 LoanVault.sol (funding + distributions)

```solidity
function deposit(uint256 amount) external;   // Funding only; amount >= minTicket; total <= principal
function refund() external;                  // Cancelled only; burns shares, returns USDC
function releaseToBorrower() external;       // only loan, on activate; sends raised USDC to borrower
function distribute(uint256 amount) external;// only loan; USDC already transferred in
function claim() external returns (uint256); // any holder
function pending(address user) external view returns (uint256);
function beforeShareTransfer(address from, address to) external; // only share token
function afterShareTransfer(address from, address to) external;  // only share token
function onDefault() external;               // only loan
function liquidate(uint256 price) external;  // LIQUIDATOR_ROLE (demo buyer); buyer pays USDC, gets NFT
function totalRaised() external view returns (uint256);
function fundingProgressBps() external view returns (uint256);
```

**Reward-per-share accumulator** (the key algorithm, document it in the report):
```
state: accPerShare (uint256, scaled 1e18), rewardDebt[user], owed[user], dust

distribute(amount):
    total = shares.totalSupply()
    accPerShare += (amount * 1e18 + dust) / total
    dust = (amount * 1e18 + dust) % total           // carry rounding remainder forward

_settle(user):
    accrued = shares.balanceOf(user) * accPerShare / 1e18
    owed[user] += accrued - rewardDebt[user]

after any balance change of user:
    rewardDebt[user] = shares.balanceOf(user) * accPerShare / 1e18

beforeShareTransfer(from, to):   // balances not yet changed
    _settle(from); _settle(to)       // skip address(0)

afterShareTransfer(from, to):    // balances updated
    rewardDebt[from] = balanceOf(from) * accPerShare / 1e18
    rewardDebt[to]   = balanceOf(to)   * accPerShare / 1e18

claim(): _settle(msg.sender); pay owed; owed = 0; refresh rewardDebt
pending(user): owed[user] + balance*accPerShare/1e18 - rewardDebt[user]
```
Guarantee to test: a buyer of shares never receives distributions made before the purchase;
the seller keeps them. Total claimed across all users never exceeds total distributed.

Recovery on default: `liquidate(price)` pulls `price` USDC from buyer, sends NFT to buyer,
releases lien, then `distribute(price)` so holders split recovery pro rata. Loan moves to `Closed`.

Events: `Deposited(lender, amount)`, `Refunded(lender, amount)`, `Distributed(amount, accPerShare)`,
`Claimed(user, amount)`, `Liquidated(buyer, price)`.

### 5.8 ShareMarket.sol
```solidity
struct Listing { address seller; address shareToken; uint256 amount; uint256 pricePerShare; bool active; }
// pricePerShare: USDC (6dp) per 1 whole share (1e6 units). 970_000 = $0.97

function list(address shareToken, uint256 amount, uint256 pricePerShare) external returns (uint256 id); // escrows shares
function buy(uint256 id, uint256 amount) external;   // partial fills allowed
function cancel(uint256 id) external;                // seller only, returns remaining shares
function listingsFor(address shareToken) external view returns (Listing[] memory);
```
**Decision: no escrow.** A listing only records intent. The seller approves the market for the
share token; `buy` does `shareToken.transferFrom(seller, buyer, amount)` and
`usdc.transferFrom(buyer, seller, amount * pricePerShare / 1e6)`. Shares stay in the seller's wallet
until sold, so distributions earned while listed correctly stay with the seller.
`buy` reverts `ListingUnfillable()` if seller balance or allowance is insufficient.
(An escrow version is stretch goal S4.)
Events: `Listed`, `Bought(id, buyer, amount, totalPrice)`, `Cancelled`.

---

## 6. Repository layout

```
collateralos/
  contracts/
    contracts/
      interfaces/        ICollateralRegistry.sol, IValuationOracle.sol, IAssetBackedLoan.sol,
                         ILoanVault.sol, ILoanShareToken.sol, IShareMarket.sol
      core/              AssetBackedLoan.sol, LoanVault.sol, LoanShareToken.sol, LoanFactory.sol
      registry/          CollateralRegistry.sol
      oracle/            ValuationOracle.sol
      market/            ShareMarket.sol
      mocks/             MockUSDC.sol
      libraries/         LoanMath.sol (accrual, schedule), Waterfall.sol (pure split logic)
    test/
      unit/              one file per contract
      integration/       fullLifecycle.test.ts, defaultFlow.test.ts, secondaryMarket.test.ts
      security/          reentrancy.test.ts, access.test.ts, doublePledge.test.ts,
                         oracle.test.ts, accumulator.fuzz.test.ts
      helpers/           fixtures.ts (deployAll, createFundedLoan), time.ts
    scripts/
      deploy.ts          deploys everything, writes deployments/<network>.json
      demo-seed.ts       runs the demo scenario up to step 3 (Section 8)
      gas-report.ts      runs actions, writes gas table + $ cost on L1 vs L2
    deployments/
    hardhat.config.ts
  frontend/
    src/
      config/            wagmi.ts, contracts.ts (reads deployments json + ABIs)
      pages/             Dashboard, CreateLoan, LoanDetail, Market, OracleAdmin
      components/        LtvGauge, FundingBar, WaterfallChart, StatusBadge, HoldersTable
  docs/
    TECH_PLAN.md         (this file)
    CHANGE_REQUESTS.md
    SECURITY.md          Slither output + findings + fixes
    GAS.md
  README.md
```

---

## 7. Testing requirements

Coverage target: 90%+ lines on `core/`, 85%+ overall.

**Unit (each contract):** every function happy path + every custom error path.

**Integration:**
1. Full lifecycle: mint asset, create loan, 3 lenders fund ($3M/$2M/$1M), activate, 12 periods of revenue,
   repaid, NFT back to borrower, lien cleared, lenders claimed principal + interest exactly (allow 1 unit dust per user).
2. Funding failure: deadline passes at 70% funded, cancel, all refunds, NFT returned.
3. Breach and cure: price index drops to push LTV above max, `checkCovenant` -> Breach, cash sweep prepays, borrower repays, back to Active.
4. Default: breach not cured, `declareDefault`, NFT in vault, `liquidate`, recovery split by shares.
5. Secondary sale: lender B sells half mid-loan; later distributions split correctly; earlier ones stay with B.
6. Missed payment breach: no revenue past due date + grace -> Breach with reason MISSED_PAYMENT.

**Security (must exist, presentation material):**
- Reentrancy: malicious ERC-20 / receiver attempting re-entry on `claim`, `refund`, `payRevenue`.
- Access control: non-borrower `repay` allowed? (yes, anyone can pay on behalf, but funds credited correctly);
  non-vault `mint`; non-loan `distribute`; non-lienHolder `releaseLien`; non-updater oracle write.
- Double pledge: second `createLoan` on same NFT reverts `AlreadyEncumbered`.
- Encumbered transfer: borrower cannot transfer escrowed / liened NFT.
- Stale oracle: `checkCovenant` / `activate` revert on stale price.
- Accumulator fuzz: random sequences of distribute / transfer / claim; invariant `sum(claimed) + sum(pending) <= sum(distributed)` and difference < number of users (dust bound).
- Funding cap: deposit beyond principal reverts; below minTicket reverts.
- Over-repayment: excess beyond debt is refunded or rejected (pick: reject with `Overpayment()`).

**Static analysis:** run Slither, record findings and resolutions in `docs/SECURITY.md`.

---

## 8. Demo scenario (scripts/demo-seed.ts + live clicks)

Use short periods for demo: `periodLength = 5 minutes`, `curePeriod = 3 minutes`, and Hardhat `evm_increaseTime`.

1. Registrar mints "H100 Cluster #A17", purchase value $10,000,000, useful life 5 years, residual 15%.
2. Oracle sets `GPU_H100` index = 10_000.
3. Borrower creates loan: $6M, 11% APR, 12 periods, maxLtv 80%, originationMaxLtv 70%, minTicket $10K.
4. Lenders A, B, C deposit $3M, $2M, $1M (Funding bar fills). Activate. Borrower receives $6M.
5. **Live:** GPU customer pays $700K revenue. Waterfall chart shows the split. Lenders claim.
6. **Live:** Lender B lists 1M shares at $0.99, new investor D buys.
7. **Live:** Oracle slider drops index to 6_500. LTV ~ 92%. `checkCovenant` -> Breach. Countdown appears.
8. **Live:** B relists at $0.85 (risk priced in).
9. Path A: borrower repays $1.5M, LTV back under 80%, Active.
   Path B (second run): no cure, `declareDefault`, liquidation buyer pays $5.2M, holders A, B, C, D split recovery.
10. Show gas table and roadmap slide.

---

## 9. Frontend spec

Pages:
- **Dashboard:** list of loans (status badge, principal, LTV, funding %).
- **CreateLoan:** borrower selects owned NFT, fills params, approve + create (2 transactions).
- **LoanDetail:** status, LTV gauge (green < 70, amber 70 to max, red > max), cure countdown,
  funding bar + deposit box (Funding), waterfall history chart (from `WaterfallExecuted` events),
  holders table (balance, pending, claim button for connected wallet), action buttons by role.
- **Market:** listings per loan, list form, buy with amount input.
- **OracleAdmin:** slider for `GPU_H100` index (only shown for updater wallet), "advance time" button
  (local node only, calls `evm_increaseTime` + `evm_mine` via RPC).

Wallets: use Hardhat default accounts imported in MetaMask, or wagmi `mock` connector with
account switcher for demo (preferred: no MetaMask popups during the live demo).

---

## 10. Workstreams (for parallel agents)

Order: WS0 first (blocking). Then WS1, WS2, WS4 in parallel. WS3 after WS2 compiles. WS5 last.

| WS | Owner files | Depends on | Done when |
|---|---|---|---|
| **WS0 Scaffold + interfaces** | repo setup, `hardhat.config.ts`, `contracts/interfaces/*`, `test/helpers/*`, `MockUSDC.sol` | none | compiles, interfaces match Section 5, fixture stubs exist |
| **WS1 Registry + Oracle** | `registry/`, `oracle/`, their unit tests | WS0 | unit + double-pledge + stale-oracle tests pass |
| **WS2 Loan core** | `core/*`, `libraries/*`, unit + integration tests 1 to 6 | WS0 (WS1 for integration) | all integration tests pass, accumulator fuzz passes |
| **WS3 Market + security** | `market/`, `test/security/*`, `docs/SECURITY.md` | WS2 | security suite passes, Slither run documented |
| **WS4 Frontend** | `frontend/*` | WS0 ABIs (regenerate after WS2) | all pages work against local node with demo-seed |
| **WS5 Scripts, gas, docs** | `scripts/*`, `docs/GAS.md`, `README.md` | WS2, WS3 | deploy + demo-seed run clean; Sepolia deployment recorded; gas table with L1 vs L2 $ cost |

Day mapping (6 days): D1 WS0 + WS1 start, D2 WS2, D3 WS2 finish + WS4 start, D4 WS3 + WS5 gas,
D5 WS4 finish + Sepolia deploy, D6 slides, README, rehearsal.

---

## 11. Gas and cost report (WS5)

Measure gas for: `mintAsset`, `createLoan`, `deposit`, `activate`, `payRevenue`, `claim`, `checkCovenant`,
`list`, `buy`, `declareDefault`, `liquidate`. Convert to USD using fixed, documented assumptions
(gas price and ETH price written in GAS.md with the date). Compare L1 vs an L2 (estimate using the
L2's published fee model, documented). Headline line for slides:
"A 12-period loan with 3 lenders costs $X in total on L1 vs $Y on L2."

---

## 12. Stretch goals (only after everything above is done)

- **S1 Tranches:** senior and junior share tokens; waterfall pays senior interest, junior interest,
  senior principal, junior principal; losses hit junior first.
- **S2 Second asset type:** `REAL_ESTATE` with 30-year life, 80% residual, to prove the core is asset-agnostic.
- **S3 Compliance allowlist:** share transfers only between allowlisted (KYC'd) wallets.
- **S4 Market escrow version** with correct distribution attribution while listed.

---

## 13. Known limits (for the "honest" slide)

- The oracle is trusted (single updater). Production: multiple signed feeds, medianized.
- The registrar is trusted to mint NFTs that match real assets. Legal title lives off-chain.
- Loan shares would be securities in the US; real deployment needs permissioned holders (S3).
- Production would likely run on a permissioned chain or a permissioned L2 among lenders, servicer, trustee.
- Simple interest and straight-line depreciation are simplifications of real deal terms.
