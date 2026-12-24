# Zama Season 6 / BNB Privacy Hackathon — submission draft

DO NOT SUBMIT without Crisye's approval. Deadline: **15 Jan 2027**
(official; hour/timezone not stated — target submit before 15 Jan 00:00 WIB).
Platform: HackQuest, BNB Privacy Hackathon, Zama (FHE) track.
Prizes: 10,000 cUSDT / up to 5 winners (3,500 / 2,500 / 2,000 / 1,000 / 1,000).
**Repo must be under GitHub account Crisyehetharia** (same account as the
Season 5 Cipher Vale submission) to stay eligible for the 10,000 cUSDT
returning-builder bonus pool.

Official requirements (zama.org Season 6 post): functioning app built on
the Zama Protocol and deployed on BNB Smart Chain testnet; smart contract
+ frontend codebase; working demo deployed on a website; clear structured
documentation; 3-minute video demo; X thread/article introducing the
project (tag @zama @BNBCHAIN, #ZamaDeveloperProgram encouraged).
HackQuest requires 4 links: codebase, website app, X post, video pitch.

## Project name

```
VeilPay — Confidential Payroll on BNB Chain (by alifuru)
```

## One-liner

```
Payroll where salaries stay encrypted: employees decrypt only their own pay, auditors see only the total.
```

## Description

```
A company cannot pay salaries that everyone can read. VeilPay is
confidential payroll on BNB Smart Chain testnet, built with the Zama
Protocol (FHEVM). The employer funds a vault with confidential cUSDC
(ERC-7984), sets each salary as an encrypted euint64, and runs batch
payroll with confidential transfers. The employer decrypts the salaries
they set, the aggregate total, and the vault balance (VeilPay re-grants
each fresh vault-balance handle to the employer alone after funding and
after every payment). Employees decrypt only their own salary and
balance; colleagues and the public see ciphertext handles, never
amounts. An auditor role can decrypt the aggregate total paid — never
individual salaries and never the vault balance — so compliance does
not require exposure. cUSDC has 6 decimals (verified on-chain), so
encrypted amounts are base units scaled by 10^6 from human amounts.
Events carry no amounts, and underfunded payments silently move 0
(ERC-7984 semantics) so the vault balance cannot be probed through
reverts; the encrypted total only counts what actually moved. The ACL
design is proven by 8 Hardhat FHEVM mock tests, including the negative
cases: another employee, the auditor and an outsider are all rejected
when trying to decrypt a salary, and the auditor, an employee and an
outsider are rejected on the vault balance while the employer decrypts
it after funding (50,000 base units) and after a payment (47,000). If salary data were public, the product would not
exist: confidentiality is the core, not a feature added on. VeilPay
ships with a web demo (employer / employee / auditor views) and an
Android app following the same ACL rules.
```

## Judging criteria — pitch points

- Use case: payroll is impossible with public salaries; Zama's Season 6
  post uses this exact example and names confidential payroll as a target
  direction.
- Confidentiality design: salaries, balances, funding and total stay
  encrypted; employer decrypts salaries + total + vault balance,
  employee only their own salary/balance, auditor only the aggregate
  (never salaries, never the vault), public only metadata.
- Functionality: contract + frontend + Android; 9/9 Hardhat FHEVM mock
  tests pass. Honest status: **not yet deployed** — BSC testnet
  deployment is blocked on Crisye claiming tBNB from the faucet to a
  deployer wallet; deployment + live smoke test before submit (do not
  submit before this is actually done).
- UX: three role views; each role sees only what it may decrypt.
- Mainnet readiness: 207-line single-purpose contract, documented
  limitations, honest status; not audited.

## Links (fill after deploy — all four HackQuest links required)

- Live demo (website): https://veilpay-livid.vercel.app (live mode, BSC testnet)
- GitHub repo: https://github.com/Crisyehetharia/veilpay-web (app: https://github.com/Crisyehetharia/veilpay-app)
- VeilPay contract (BSC testnet): 0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4 — https://testnet.bscscan.com/address/0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4
- cUSDCMock (official): 0xbD875FBC6048461f703691793049Da082CeF9e78
- Video demo (3 min): TBD (local file docs/veilpay-demo-3min.mp4, 180.0 s, 1280×720 — upload and paste link)
- X thread: TBD (draft docs/X-THREAD.md; tag @zama @BNBCHAIN, #ZamaDeveloperProgram)

## Checklist

- [x] Contracts compile; 9/9 Hardhat FHEVM mock tests pass (re-verified 25 Dec 2026), incl. employer-only vault-balance decrypt (50,000 after fund, 47,000 after paying Alice; auditor/employee/outsider rejected)
- [x] BSC testnet coprocessor addresses re-verified vs official Zama docs (24 Dec 2026, exact match)
- [x] Deploy script fixed for chain 97 (hardhat.deploy.config.ts; plugin 0.4.2 rejects bscTestnet) + gas estimated 1,424,491 ≈ 0.000142 tBNB (24 Dec, pre-vault-grant bytecode; re-estimate at deploy)
- [x] Documentation: README.md + docs/DOCS.md (who decrypts what, judging mapping, limitations)
- [x] Video file ready: docs/veilpay-demo-3min.mp4 = 180.0 s exactly (upload link still TBD)
- [x] X thread draft ready: docs/X-THREAD.md, 7 posts, each ≤280 chars (links TBD)
- [ ] Crisye: register HackQuest + join BNB Privacy Hackathon Zama track;
      verify event rulebook / Indonesia eligibility behind login
- [x] Crisye funded deployer wallet with tBNB and deployed VeilPay to
      BSC testnet (chain 97) via OKX: `0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4`
- [ ] Live smoke test: shield → fundVault → setSalary → runPayroll →
      employer decrypts vault balance + total, employee decrypts own,
      auditor decrypts total only (not salaries, not vault)
- [x] Wire @zama-fhe/sdk bscTestnet preset in frontend (shield / confidentialTransfer / unshield / balanceOf / setOperator / encrypt euint64 / user decrypt), publish demo website (live bundle + encrypt worker built on Vercel, HTTP 200 verified)
- [x] Set VEILPAY_ADDRESS in config.js after deploy, redeployed website (live mode; DEPLOY_BLOCK left null = last-100k-blocks window)
- [x] Official addresses verified (docs + SDK preset + on-chain RPC) + runtime check in web app; docs/SOURCES.md mapping; Goldsky example config only (no delegate key/pipeline)
- [ ] Upload video, post X thread with real links
- [ ] Submit on HackQuest well before 15 Jan 2027 (Crisye approval)
