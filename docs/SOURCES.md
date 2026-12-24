# VeilPay — official sources → where each is applied (honest status)

Checked 25 Dec 2026. "Applied" means real code/UI/docs in this repo, not
just a link. Anything not yet proven on BSC testnet is marked as such:
the VeilPay contract is **not deployed yet** (blocker: tBNB-funded
deployer wallet from Crisye; no wallet/key was created for this work),
so live-mode paths are code-complete and build-verified, not yet
smoke-tested on chain 97.

## Address book (BSC testnet, chain 97) — verified three ways

| Item | Address / value |
| --- | --- |
| ACL | `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36` |
| FHEVMExecutor | `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08` |
| InputVerifier | `0xDd378841F0125656b97818d9d371e1027Df4c424` |
| KMSVerifier | `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB` |
| Relayer | `https://relayer.testnet.zama.org` (testnet: no API key) |
| cUSDCMock (decimals 6) | `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| Underlying USDCMock (decimals 6) | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` |
| Confidential token registry | `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` |

Verification: (1) Zama docs chains-and-rpc testnet table; (2) the
installed `@zama-fhe/sdk` 3.10.0 `bscTestnet` preset (ACL, KMS,
InputVerifier, registry, relayer all match exactly); (3) read-only RPC
on chain 97, 25 Dec 2026 — code present at ACL / executor /
InputVerifier / KMS / registry / cUSDC / underlying,
`cUSDCMock.underlying()` returns the USDCMock above,
`decimals()` = 6 and symbols `cUSDCMock` / `USDCMock` on both,
registry `getConfidentialTokenAddress(underlying)` → cUSDC and
`getTokenAddress(cUSDC)` → underlying. The web app re-runs check (3)
at runtime on every load (Roles & ACL → Official Zama addresses) in
both demo and live mode. Applied in: `frontend/config.js`,
`frontend/app.js` (runtime RPC check), `frontend/src/live.js`
(`verifyOfficial`), `contracts/VeilPayConfig.sol` (ACL/executor/KMS).

## Source-by-source mapping

### Zama Protocol docs — https://docs.zama.org/protocol
- Applied: FHEVM mental model (coprocessor, ciphertext handles, ACL
  `FHE.allow`/`allowTransient`, encrypted inputs with input proofs,
  user decryption vs public decryption). `contracts/VeilPay.sol`
  (euint64 salaries/total, ACL table, no amounts in events),
  `contracts/VeilPayConfig.sol` (explicit BSC coprocessor config —
  installed fhevm-solidity 0.11.1 ships no BSC config), docs ACL table.
- Status: contract + 8/8 Hardhat mock tests pass locally. Not yet
  deployed/smoke-tested on chain 97 (tBNB deployer blocker).

### Chains & RPC reference — https://docs.zama.org/protocol/solidity-guides/foundry/reference/chains-and-rpc
- Applied: the address book above (testnet group, BNB Smart Chain
  testnet). Coprocessor addresses in `VeilPayConfig.sol`; full set in
  `frontend/config.js` + Official-addresses panel with runtime check.
- Status: verified as above. Note the Foundry-flavoured URL is where
  the table lives; VeilPay itself is Hardhat (next items).

### Hardhat guide / quickstart / tutorial — https://docs.zama.org/protocol/solidity-guides/hardhat/overview
- Applied: Hardhat + `@fhevm/hardhat-plugin` mock testing pattern
  (`test/VeilPay.ts`, encrypted inputs + user-decrypt assertions incl.
  negative ACL cases), `hardhat.config.ts`.
- Honest gap: installed plugin 0.4.2 rejects the `bscTestnet` network,
  so deployment uses `hardhat.deploy.config.ts` without the plugin
  (documented in README/DOCS). The current upstream template targets
  Hardhat 3 + plugin-v3; VeilPay stays on its working Hardhat 2 stack
  rather than migrating mid-hackathon.

### Hardhat template — https://github.com/zama-ai/fhevm-hardhat-template
- Applied as reference for project shape (contracts/test/scripts,
  compile→test flow). Not cloned wholesale: VeilPay's config, BSC
  coprocessor config and deploy script are its own, because the
  template pre-configures Sepolia, not BSC testnet.

### Foundry guide — https://docs.zama.org/protocol/solidity-guides/foundry/reference/chains-and-rpc
- Applied: only as the chains-and-rpc address source (above).
- Honest gap: no Foundry (`forge`) setup in this repo; Hardhat is the
  single toolchain. Adding a second toolchain was judged churn, not
  functionality, for Season 6.

### Zama SDK (vanilla) — https://github.com/zama-ai/sdk (quick start: docs/gitbook/src/tutorials/quick-start.md)
- Applied: `@zama-fhe/sdk` 3.10.0 vanilla + viem adapter + `web()`
  relayer transport with encrypt worker, `bscTestnet` preset,
  `indexedDBStorage` permits. `frontend/src/live.js`:
  `createWrappedToken(cUSDC)` → `shield` (top-up), `setOperator` +
  `isOperator` (vault pull approval), `confidentialTransfer` (send),
  `unshield` with unwrap/finalize callbacks (withdraw own cUSDC →
  USDCMock), `balanceOf` (own-balance user decryption),
  `sdk.encrypt` euint64 + input proof bound to VeilPay + sender
  (fund/setSalary), `sdk.decryption.decryptValues` (salary/total/vault
  user decryption). Bundled by `npm run build:frontend` into
  `frontend/live.js` + `frontend/encrypt.worker.js`; COOP/COEP headers
  in `frontend/vercel.json` for the FHE WASM/worker.
- Status: builds clean (`live.js` 6.05 MiB + `encrypt.worker.js`
  4.64 MiB); demo mode mirrors the same flows locally. The bundle is
  not on Vercel yet: the connector inline-deploy path cannot carry
  multi-MB files (single-argument limit ~128 KB), so publishing it
  needs a git-linked or Vercel-CLI deploy. Live calls not yet
  exercised on chain 97 (contract not deployed; shield/unshield
  additionally need a holder wallet with test tokens).

### OpenZeppelin Confidential Contracts — https://docs.openzeppelin.com/confidential-contracts (repo: https://github.com/OpenZeppelin/openzeppelin-confidential-contracts)
- Applied: `@openzeppelin/confidential-contracts` ERC-7984 interfaces/
  semantics — `IERC7984` confidentialTransfer return-value accounting
  (totalPaid counts what actually moved; underfunded = moves 0, no
  revert probing), operator model, wrapper `underlying()` /
  wrap-unwrap boundary (shield/unshield), local mock token for tests.
  VeilPay does not deploy its own token: it uses the official
  cUSDCMock wrapper.
- Honest note: the library is experimental upstream; VeilPay pins the
  installed version and documents limitations in `docs/DOCS.md`.

### Zama agent skills (community skill packs, e.g. zama-skills / fhevm skill)
- Applied as checklists only: no cleartext leaks (no decrypt-then-branch,
  no `require` on encrypted values), ACL re-grant on every fresh
  handle (vault balance), input-proof binding, negative ACL tests.
- Honest status: third-party skills were treated as untrusted
  reference, never installed/run as code, and never override the
  official docs above where they disagree (e.g. legacy relayer-sdk
  patterns vs current `@zama-fhe/sdk`).

### Goldsky decrypted transfers — https://docs.goldsky.com/turbo-pipelines/sources/zama-decrypted-transfers (+ https://docs.goldsky.com/turbo-pipelines/secrets, https://www.zama.org/post/goldsky-integrates-zama-confidential-tokens-into-its-data-platform)
- Applied: explanation card in the web app (Roles & ACL → Auditor
  indexing, optional/not active) + secret-free example
  `docs/goldsky-pipeline.example.yaml` (`zama.decrypted_transfers`,
  `chain_id: 97`, cUSDCMock token filter, Turbo secret referenced by
  name only, columns `zama_amount` raw/unscaled + `zama_delegator` +
  `zama_error`).
- Honest status: **not deployed**. No delegate wallet/key was created,
  no Turbo secret exists, no paid pipeline was started. Enabling it
  needs Crisye's approval plus: dedicated unfunded delegate wallet,
  per-token on-chain delegation by each opting-in holder, Turbo secret
  setup. Testnet needs no relayer API key; mainnet would.

### Season 6 / BNB Privacy Hackathon (cUSDCMock + registry addresses)
- Applied: token/registry in config + runtime verification (above),
  payroll use case, submission draft `SUBMIT-DRAFT.md`.
- Status: demo website live; contract deploy + live smoke test +
  HackQuest submit all pending Crisye (tBNB deployer, approval).
  Nothing was submitted or posted for this work.
