# VeilPay — Confidential Payroll on BNB Chain

Built by **alifuru** for Zama Developer Program Season 6 (BNB Privacy
Hackathon, Zama FHE track). Deadline: 15 January 2027.

**A company cannot pay salaries that everyone can read.** VeilPay lets an
employer fund a payroll vault with a confidential stablecoin (ERC-7984
cUSDC), set each employee's salary as an encrypted value, and run payroll
with confidential transfers on BNB Smart Chain testnet using the Zama
Protocol (FHEVM). Salary amounts and balances never appear in plaintext
on-chain. If the amounts were public, the product could not exist —
confidentiality is the core, not a feature added on. This is exactly the
direction Zama named for Season 6: "confidential stablecoin payments and
payroll".

## Who can decrypt what

| Role | Can decrypt | Cannot see |
| --- | --- | --- |
| Employer | Salaries they set, aggregate total paid, vault balance | — |
| Employee | Only their own salary and their own cUSDC balance | Colleagues' salaries, total payroll, vault balance |
| Auditor | Only the aggregate total paid | Individual salaries, any balance incl. the vault |
| Public | Addresses, timing, payment counts, ciphertext handles | Any amount |

Enforced with FHEVM ACL grants (`FHE.allow` / `FHE.allowTransient`) in
`contracts/VeilPay.sol`. The vault balance needs care: the token grants
each fresh balance handle to its holder (the VeilPay contract) only, so
`fundVault` and `paySalary` explicitly re-grant
`token.confidentialBalanceOf(address(this))` to the employer — and to
nobody else — after every funding and every payment. The test suite
proves the negative cases (another employee, the auditor, and an
outsider are all rejected when decrypting a salary, and the auditor, an
employee, and an outsider are all rejected when decrypting the vault
balance). Events carry no amounts. If the vault balance is too low, a
payment silently moves 0 (ERC-7984 safe-math semantics) instead of
reverting, so the vault balance cannot be probed through reverts.

## How it works

1. Employer shields public stablecoins into cUSDC with the Zama SDK
   (`shield`), approves VeilPay as operator on the token (`setOperator`),
   and funds the vault (`fundVault`, encrypted amount + input proof).
2. Employer sets each salary as an encrypted `euint64` (`setSalary`).
   ACL: only the employer and that employee can decrypt it.
3. `paySalary(employee)` or batch `runPayroll()` moves the encrypted
   salary from the vault to the employee via `confidentialTransfer`, and
   re-grants the fresh vault-balance handle to the employer alone.
4. The encrypted aggregate `totalPaid` accumulates every amount actually
   transferred; ACL: employer + auditor only.
5. Employees decrypt their own salary/balance client-side with the Zama
   SDK (user decryption, `balanceOf` for the balance). The employer
   decrypts salaries, the total, and the vault balance
   (`vaultBalance()` handle). The auditor decrypts the total only —
   never salaries, never the vault.
6. Any holder can `unshield` their own cUSDC back to the public
   underlying USDCMock (SDK unwrap + finalize). Shield/unshield are the
   public boundary — those amounts are visible; payroll amounts between
   them stay encrypted.

**Amount scale:** cUSDC has **6 decimals** (verified on-chain against the
official cUSDCMock on BSC testnet). Every encrypted amount in VeilPay is
in raw base units, so a human amount must be scaled by 10^6 before
encryption: a 3,000 cUSDC salary is encrypted as 3,000,000,000. The mock
tests use small raw base-unit numbers (fund 50,000; salaries 3,000 /
4,500) to keep the arithmetic readable — those are base units, not whole
cUSDC.

## Repository layout

- `contracts/VeilPay.sol` — payroll vault, 207 lines (roles, encrypted
  salaries, batch payroll, auditor aggregate).
- `contracts/VeilPayConfig.sol` — FHEVM coprocessor config for BSC testnet
  (chain 97) and the local Hardhat mock (31337). The installed
  fhevm-solidity 0.11.1 ships no BSC config, so it is defined explicitly;
  the three BSC addresses were re-verified against the official Zama docs
  on 24 Dec 2026 and match exactly (see `docs/DOCS.md`).
- `contracts/mocks/MockConfidentialUSDC.sol` — local test stand-in for the
  official cUSDCMock (`0xbD875FBC6048461f703691793049Da082CeF9e78`).
- `test/VeilPay.ts` — Hardhat FHEVM mock tests, 8 tests (below).
- `scripts/deploy-bsc-testnet.ts` + `hardhat.deploy.config.ts` — BSC
  testnet deployment (see below for why a separate config exists).
- Web root — static dApp (employer / employee / auditor views,
  branding by alifuru). Demo mode while `VEILPAY_ADDRESS` is zero;
  live mode (`src/live.js`, @zama-fhe/sdk + viem, bundled by
  `npm run build:frontend` into `live.js` + `encrypt.worker.js`)
  connects a wallet on chain 97 and reads/writes the real contract.
  Deploy this repository root; `vercel.json` sets the
  COOP/COEP headers the FHE WASM needs.
- `docs/DOCS.md` — full documentation. `docs/SOURCES.md` — every
  official Zama/Goldsky source mapped to where it is applied + honest
  status. `docs/goldsky-pipeline.example.yaml` — optional auditor
  indexing example (secret-free, not deployed). `docs/X-THREAD.md` — X thread
  draft. `docs/veilpay-demo-3min.mp4` — 3-minute demo video (180.0 s,
  1280×720). `SUBMIT-DRAFT.md` — HackQuest submission draft.

## Run locally

```bash
npm install
npx hardhat compile
npx hardhat test        # FHEVM mock, 8 passing
```

Verified 25 Dec 2026: compile OK, **9/9 tests pass**. Amounts below are
raw base units (see Amount scale). The tests cover: employee decrypts
own salary (3,000) while another employee and an outsider are rejected;
`paySalary` moves the encrypted amount and the employee decrypts their
balance; `runPayroll` pays 3,000 + 4,500 and the auditor decrypts the
7,500 total but not individual salaries; only the employer can
fund/set/pay; a removed employee is skipped; the employer decrypts the
vault balance after funding (50,000) and after paying Alice (47,000),
while the auditor, an employee, and an outsider are rejected on the
vault handle; events carry no amounts.

## Deploy to BSC testnet (chain 97)

```bash
DEPLOYER_PRIVATE_KEY=<key> AUDITOR_ADDRESS=<addr> npm run deploy:bsc-testnet
```

- The deployer needs tBNB from the official BNB Chain faucet
  (https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/, max
  0.3 tBNB/day). Estimated deployment gas, measured read-only against BSC
  testnet RPC on 24 Dec 2026 for the then-current bytecode:
  **1,424,491 gas ≈ 0.000142 tBNB** at the then-current 0.1 gwei gas
  price; the current bytecode is slightly larger (5,343 bytes deployed),
  so re-estimate at deploy time — one faucet claim is still far more
  than enough. Never commit the private key; pass it via env only.
- `AUDITOR_ADDRESS` is optional and defaults to the deployer.
- Why `hardhat.deploy.config.ts`: the installed
  `@fhevm/hardhat-plugin` 0.4.2 only supports hardhat/localhost/anvil/
  sepolia/mainnet and throws on `--network bscTestnet` (verified
  24 Dec 2026). Deployment needs no plugin, so the deploy config omits
  it; tests keep using `hardhat.config.ts`.
- The script refuses to run on the wrong chain, with no deployer, with a
  0 tBNB balance, or if no code exists at the official cUSDCMock address.
  After deployment, put the printed address in `config.js`
  (`VEILPAY_ADDRESS`, plus `DEPLOY_BLOCK`), run `npm run build:frontend`,
  and publish this repository root — the site then runs live against chain 97.

Network facts: BNB Smart Chain testnet, chainId 97, cUSDC decimals 6
(verified on-chain), RPC
`https://bsc-testnet-dataseed.bnbchain.org`, explorer
https://testnet.bscscan.com, official cUSDCMock
`0xbD875FBC6048461f703691793049Da082CeF9e78`, underlying USDCMock
`0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` (from
`cUSDCMock.underlying()`, decimals 6), confidential token registry
`0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` (mapping verified both
ways on-chain), ACL `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`,
FHEVMExecutor `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`,
InputVerifier `0xDd378841F0125656b97818d9d371e1027Df4c424`,
KMSVerifier `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`, Zama testnet
relayer `https://relayer.testnet.zama.org` (no API key on testnet).
The web app re-verifies these at runtime via read-only RPC; see
`docs/SOURCES.md`. Live: https://veilpay-livid.vercel.app — VeilPay deployed on BSC
testnet at `0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4` (employer/auditor
`0x87469220a29CBa566660c7854D6772f29966Cf48`, token cUSDCMock;
runtime bytecode verified 25 Dec 2026 = local build + immutable
token address). Vercel builds the ~6 MB live bundle + ~4.7 MB encrypt
worker server-side (`npm run build:frontend`).

## Judging criteria (Season 6) — how VeilPay answers them

- **Use case:** payroll breaks if salaries are public; Zama's own Season 6
  post uses this exact example. Confidentiality unlocks on-chain payroll.
- **Confidentiality design:** salaries, balances, vault funding and the
  aggregate total stay encrypted (`euint64`); the decrypt table above is
  enforced by ACL and proven by negative tests, including the vault
  balance (employer only; auditor/employee/outsider rejected). Only
  addresses, timing and payment counts are public.
- **Functionality:** contract deployed on BSC testnet and the live
  web app is wired to it; wallet-signed shield/pay/decrypt smoke test
  by the employer is the remaining end-to-end proof.
- **UX:** three role views (employer / employee / auditor); each role only
  ever sees what it may decrypt.
- **Mainnet readiness:** small, single-purpose contract (207 lines,
  5,343 bytes deployed), documented limitations in `docs/DOCS.md`,
  honest status below. Not audited.

## Status (honest, 25 Dec 2026)

Contracts compile and 9/9 mock tests pass (incl. re-registration double-pay guard). Coprocessor addresses
re-verified against official Zama docs + SDK `bscTestnet` preset;
cUSDCMock/underlying/ACL/FHEVMExecutor/InputVerifier/KMSVerifier/
registry all have code on chain 97 and the registry mapping checks out
both ways (read-only RPC, 25 Dec 2026; also re-checked at runtime by
the web app). Frontend includes shield / confidentialTransfer /
unshield / balanceOf / setOperator live paths + demo mirror, official-
address panel, and optional Goldsky auditor-indexing explanation +
secret-free example config (no pipeline/delegate key exists). Demo
video file exists at exactly 180.0 s. **Deployed to BSC testnet**
25 Dec 2026 at `0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4` by the employer wallet via OKX;
employer/auditor/token read back on-chain and runtime bytecode
matches the local build (immutable token address aside). Live website
runs against chain 97; X thread + HackQuest submission follow
Crisye's approval.

This project is not audited, endorsed, or operated by Zama or BNB Chain.
Use at your own risk.
