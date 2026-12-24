# VeilPay — Documentation

Confidential payroll on BNB Smart Chain testnet, built with the Zama
Protocol (FHEVM) by alifuru for Zama Developer Program Season 6 (BNB
Privacy Hackathon, Zama FHE track; submissions close 15 January 2027).

## Problem

A company cannot pay salaries that everyone can read. On a transparent
chain every salary, raise and bonus is public forever, so payroll — one
of the most basic finance functions — cannot move on-chain. Zama's
Season 6 announcement names this exact example and lists "confidential
stablecoin payments and payroll" as a target direction. VeilPay is that
application: salaries are computed and moved homomorphically, and nobody
learns an amount they are not entitled to.

## Confidentiality design — what stays encrypted, who can decrypt

Encrypted at all times on-chain (`euint64` handles, ERC-7984 token):

- each employee's salary (`_salary[employee]`),
- the vault's cUSDC balance and every funding amount,
- every salary payment amount,
- the aggregate total ever paid (`_totalPaid`),
- each employee's cUSDC balance (granted by the token itself).

Who can decrypt what (FHEVM ACL, `FHE.allow` grants in `VeilPay.sol`):

| Role | Can decrypt | Cannot decrypt |
| --- | --- | --- |
| Employer | Every salary they set; aggregate total paid; vault balance | — |
| Employee | Own salary; own cUSDC balance | Colleagues' salaries; total; vault balance |
| Auditor | Aggregate total paid only | Individual salaries; any balance, incl. the vault |
| Public / outsider | Nothing (ciphertext handles only) | Every amount |

The vault balance is the subtle case. The ERC-7984 token grants each
fresh balance handle to its holder only — for the vault that holder is
the VeilPay contract itself, not the employer. VeilPay therefore
re-grants `token.confidentialBalanceOf(address(this))` to the employer
with `FHE.allow` at the end of `fundVault` and of every `paySalary`
(each transfer mints a new handle, so the grant must be repeated). The
grant goes to the employer alone: the auditor, employees and the public
receive no grant on the vault handle. Tests prove both directions —
employer decrypts 50,000 base units after funding and 47,000 after
paying Alice; auditor/employee/outsider decryption of the vault is
rejected.

**Amount scale:** cUSDC has **6 decimals** (verified on-chain against
the official cUSDCMock on BSC testnet, chain 97). All encrypted amounts
in VeilPay are raw base units; callers must scale human amounts by 10^6
before encryption (3,000 cUSDC = 3,000,000,000 base units). Test numbers
(50,000 fund; 3,000 / 4,500 salaries) are raw base units chosen for
readable arithmetic, not whole cUSDC.

Public by design (metadata, not amounts): employer/employee/auditor
addresses, transaction timing, per-employee payment counts
(`paymentsOf`), payroll run count, and the ciphertext handles
themselves. Events (`VaultFunded`, `SalarySet`, `SalaryPaid`,
`PayrollRun`, `EmployeeRemoved`, `AuditorSet`, `EmployerTransferred`)
carry addresses and counters only — never amounts.

Two deliberate anti-probing choices:

- Underfunded payments silently transfer 0 instead of reverting
  (ERC-7984 safe-math semantics), so nobody can binary-search the vault
  balance through revert behaviour.
- `totalPaid` accumulates the amount *actually transferred* (the return
  value of `confidentialTransfer`), not the nominal salary, so the
  auditor's total stays truthful even when a payment moved 0.

## How it works

1. **Shield & fund.** The employer shields public stablecoins into
   confidential cUSDC with the Zama SDK, calls
   `token.setOperator(veilPay, until)`, then
   `fundVault(encryptedAmount, inputProof)`. The amount is an encrypted
   input verified against its proof (`FHE.fromExternal`); VeilPay gets a
   transient ACL grant to pass it to the token, then re-grants the new
   vault-balance handle to the employer so they can decrypt it.
2. **Set salaries.** `setSalary(employee, encryptedSalary, inputProof)`
   (employer only) stores the encrypted salary and grants decryption to
   exactly two parties: the employer and that employee.
3. **Pay.** `paySalary(employee)` or batch `runPayroll()` (employer only)
   confidentially transfers each active employee's encrypted salary from
   the vault, adds the transferred amount to the encrypted `totalPaid`,
   re-grants the new total handle to employer + auditor, and re-grants
   the fresh vault-balance handle to the employer only.
4. **Decrypt client-side.** Employees user-decrypt their own salary and
   balance with the Zama SDK (`balanceOf` for the balance); the employer
   user-decrypts salaries, the total, and the vault balance; the auditor
   user-decrypts `totalPaid` only. Any holder can also `unshield` their
   own cUSDC back to public USDCMock (unwrap + finalize, SDK-orchestrated);
   shield/unshield amounts are public by design — the boundary, not a leak.
   Decryption requests are authorized by the ACL — a request from anyone
   else is rejected (proven in tests).
5. **Manage.** `removeEmployee` zeroes the salary and excludes the
   employee from future runs; `setAuditor` rotates the auditor (the new
   auditor is granted the current total handle); `transferEmployer`
   hands over the employer role.

## Contract API (`contracts/VeilPay.sol`, 207 lines, 5,343 bytes deployed)

| Function | Caller | Effect |
| --- | --- | --- |
| `constructor(token, auditor)` | deployer | Sets cUSDC token, employer = deployer, optional auditor; total starts at encrypted 0 |
| `fundVault(encAmount, proof)` | employer | Pulls encrypted cUSDC from employer into the vault (operator approval required); re-grants vault-balance handle to employer |
| `setSalary(employee, encSalary, proof)` | employer | Sets/updates encrypted salary; ACL: employer + employee |
| `removeEmployee(employee)` | employer | Zeroes salary, excludes from payroll runs |
| `paySalary(employee)` | employer | Confidential transfer of the salary; updates encrypted total; re-grants vault-balance handle to employer only |
| `runPayroll()` | employer | Pays every active employee in one transaction |
| `setAuditor(newAuditor)` | employer | Rotates auditor; grants current total handle |
| `transferEmployer(newEmployer)` | employer | Transfers employer role |
| `salaryOf(employee)` | anyone | Returns the encrypted salary handle (decryptable only per ACL) |
| `totalPaid()` | anyone | Returns the encrypted total handle (employer + auditor) |
| `vaultBalance()` | anyone | Returns the vault's encrypted balance handle (decryptable by the employer only; auditor/employee/public rejected) |
| `employeeCount()` / `employees()` / `isEmployee` / `paymentsOf` / `payrollRuns` | anyone | Public metadata (no amounts) |

`contracts/VeilPayConfig.sol` selects the FHEVM coprocessor configuration
by chain id: 97 (BSC testnet) or 31337 (local Hardhat mock), reverting on
any other chain. The installed fhevm-solidity 0.11.1 ships no BSC config,
so the BSC addresses are set explicitly from the official Zama docs
(chains-and-rpc reference, testnet group) and were re-verified against
the live docs page on 24 Dec 2026 — exact match:

- ACL `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`
- FHEVMExecutor `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`
- InputVerifier `0xDd378841F0125656b97818d9d371e1027Df4c424`
- KMSVerifier `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`

All four also match the `@zama-fhe/sdk` `bscTestnet` preset. Full
source mapping: `docs/SOURCES.md`.

## Network

- BNB Smart Chain testnet, chainId 97
- RPC: https://bsc-testnet-dataseed.bnbchain.org
- Explorer: https://testnet.bscscan.com
- cUSDCMock (official, from the Season 6 page):
  `0xbD875FBC6048461f703691793049Da082CeF9e78` — decimals **6**
  (verified on-chain); amounts are base units, scale human amounts by
  10^6 before encrypting
- Underlying USDCMock: `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`
  (returned by `cUSDCMock.underlying()`; decimals 6, symbol USDCMock —
  verified on-chain 25 Dec 2026)
- Confidential token registry: `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`
  (`getConfidentialTokenAddress(underlying)` → cUSDC and
  `getTokenAddress(cUSDC)` → underlying, verified on-chain; the web app
  re-checks this + coprocessor code presence at runtime via RPC)
- Zama testnet relayer: https://relayer.testnet.zama.org
  (no API key for the `bscTestnet` SDK preset)
- VeilPay contract: **deployed** `0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4` (25 Dec 2026;
  employer/auditor `0x87469220a29CBa566660c7854D6772f29966Cf48`,
  token cUSDCMock, runtime bytecode = local build + immutable token
  address). Read-only RPC checks confirmed chain 97 and contract code
  present at VeilPay, cUSDCMock, ACL, FHEVMExecutor, KMSVerifier and
  the registry.

## Components

- `contracts/VeilPay.sol` — payroll vault
- `contracts/VeilPayConfig.sol` — FHEVM coprocessor config (97 / 31337)
- `contracts/mocks/MockConfidentialUSDC.sol` — local ERC-7984 test token
- `test/VeilPay.ts` — 9 Hardhat FHEVM mock tests
- `scripts/deploy-bsc-testnet.ts` + `hardhat.deploy.config.ts` — deploy
- `frontend/` — web demo + live mode (employer / employee / auditor
  views; shield / send / unshield; official-address runtime check)
- `docs/SOURCES.md` — official sources → application + honest status
- `docs/goldsky-pipeline.example.yaml` — optional Goldsky auditor
  indexing example (secret-free; no pipeline/delegate key exists)
- `../veilpay-android/` — Android app, same ACL rules
- `docs/veilpay-demo-3min.mp4` — demo video, 180.0 s, 1280×720

## Tests

```bash
npm install
npx hardhat compile
npx hardhat test
```

Verified 25 Dec 2026: **8 passing, 0 failing** (FHEVM mock,
chain 31337). Scenario, in raw base units (cUSDC decimals = 6): vault
funded with 50,000; Alice's salary 3,000, Bob's 4,500 (all encrypted).

1. Employee decrypts own salary (3,000); the other employee and an
   outsider are rejected; employer can decrypt.
2. `paySalary` moves the encrypted amount; Alice decrypts her balance
   (3,000); payment count = 1.
3. `runPayroll` pays both (3,000 / 4,500); auditor and employer decrypt
   the total (7,500); Alice cannot decrypt the total; the auditor cannot
   decrypt Alice's salary.
4. Only the employer can set salaries, pay, or run payroll.
5. A removed employee is skipped (Bob paid 0 times, total = 3,000).
6. Employer decrypts the vault balance after funding (50,000) and
   after paying Alice (47,000 = 50,000 − 3,000) — the `FHE.allow`
   re-grant in `fundVault`/`paySalary` works on each fresh handle.
7. Auditor, employee (Alice) and outsider are all rejected when
   decrypting the vault balance, both after funding and after a payment.
8. `SalaryPaid` event carries only (employee, paymentCount) — no amount.

## Deploy

```bash
DEPLOYER_PRIVATE_KEY=<key> AUDITOR_ADDRESS=<addr> npm run deploy:bsc-testnet
```

Equivalent to `hardhat run scripts/deploy-bsc-testnet.ts --network
bscTestnet --config hardhat.deploy.config.ts`. The separate deploy config
exists because `@fhevm/hardhat-plugin` 0.4.2 rejects the bscTestnet
network (supports hardhat/localhost/anvil/sepolia/mainnet only; verified
24 Dec 2026) — deployment does not need the plugin. The deployer needs
tBNB from the official faucet
(https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/, max
0.3/day); measured deployment estimate was 1,424,491 gas ≈ 0.000142 tBNB
at 0.1 gwei (24 Dec 2026, read-only `eth_estimateGas`, pre-vault-grant
bytecode; current bytecode is 5,343 bytes deployed, so re-estimate at
deploy time — still far below one faucet claim). The script checks
chain id, deployer presence, non-zero balance, auditor address validity,
and code at cUSDCMock before sending anything, then prints the contract
address and explorer link. Afterwards set `VEILPAY_ADDRESS` in
`frontend/config.js`. Never commit the private key.

## Season 6 submission requirements — status

| Requirement | Status (24 Dec 2026) |
| --- | --- |
| Functioning app on Zama Protocol, deployed on BSC testnet | **Deployed 25 Dec 2026**: `0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4` (bytecode verified vs local build) |
| Smart contract + frontend codebase | Done in this repo |
| Working demo deployed on a website | Live mode: https://veilpay-livid.vercel.app (live bundle + encrypt worker built on Vercel, HTTP 200 verified) |
| Clear, structured documentation | This file + README |
| 3-minute video demo | File ready: `docs/veilpay-demo-3min.mp4`, exactly 180.0 s |
| X thread/article introducing the project | Draft ready: `docs/X-THREAD.md` (post after deploy, with links) |

Judging criteria mapping is in `README.md`.

## Auditor indexing (optional, Goldsky — not active)

Goldsky Turbo `zama.decrypted_transfers` (chain_id 97) can stream
decrypted ERC-7984 amounts to an auditor's database, but only for
holders who delegated decryption rights per token to a dedicated,
unfunded delegate wallet whose key lives in a Turbo secret; testnet
needs no relayer API key. Columns: `zama_amount` (raw base units),
`zama_delegator`, `zama_error`. VeilPay ships only the explanation in
the web app + `docs/goldsky-pipeline.example.yaml` (secret-free). No
delegate key or pipeline exists; enabling it is Crisye's decision.
The built-in auditor path remains the ACL aggregate total.

## Known limitations (honest)

- The employer can decrypt every salary they set — by design (they set
  them), but VeilPay does not hide salaries from the employer.
- Addresses, timing and payment counts are public metadata; only amounts
  are confidential.
- A `SalaryPaid` event / payment count does not prove a non-zero amount
  moved (underfunded payments move 0 silently). The encrypted total is
  the source of truth for the auditor.
- ACL grants are historical: rotating the auditor or employer does not
  revoke decryption of handles already granted (e.g. an old auditor can
  still decrypt the total as of the last handle they received; a removed
  employee keeps access to their old salary handle). New handles go only
  to the current role holders. A newly transferred employer receives the
  vault-balance grant on the next `fundVault`/`paySalary`, not
  retroactively.
- The employer vault-balance grant is refreshed by `fundVault` and
  `paySalary` only. A direct confidential transfer to the VeilPay
  address outside `fundVault` creates a new balance handle the employer
  cannot decrypt until the next funding or payment re-grants it.
- `runPayroll` loops over all employees in one transaction; very large
  headcounts should use per-employee `paySalary` calls (batching/pagination
  is future work).
- Not audited. Testnet only; do not use with real funds.

## Status (honest, 25 Dec 2026)

Contracts compile, 9/9 tests pass, coprocessor/token/registry addresses
re-verified three ways (docs, SDK preset, on-chain RPC) and re-checked
at runtime by the web app, deploy scripted and gas-estimated, video
file ready at 180.0 s, demo website live. Optional Goldsky auditor
indexing is documented + example-configured only (no delegate key, no
pipeline, no paid service).
VeilPay is deployed on BSC testnet at `0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4` and the
live website is wired to it. The wallet-signed shield → fund → set
salary → pay → decrypt smoke test by the employer is still pending;
nothing here claims that end-to-end run until it actually happens.
