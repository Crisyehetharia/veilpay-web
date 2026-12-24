// VeilPay configuration — BNB Smart Chain testnet (chain 97).
// VeilPay deployed on BSC testnet 25 Dec 2026 (employer/auditor =
// 0x87469220a29CBa566660c7854D6772f29966Cf48, token = cUSDCMock;
// runtime bytecode verified = local build + immutable token address).
// While it is the zero address the app runs in demo mode (localStorage,
// same ACL rules, no chain writes) and never loads the live bundle. With a
// real address, app.js loads live.js (src/live.js: @zama-fhe/sdk + viem).
// Official addresses below: Zama docs chains-and-rpc (BSC testnet) +
// Season 6 token/registry; re-verified on-chain read-only 25 Dec 2026
// (code present, underlying()/decimals()/symbol(), registry mapping both
// ways) and re-checked at runtime by app.js / live.js via RPC.
window.VEILPAY_CONFIG = {
  VEILPAY_ADDRESS: "0x74B6Eb0a71E1Cb60FF874f33851BBdB9594A82c4",
  // Official cUSDCMock on BSC testnet (Zama Season 6 page), decimals 6.
  CUSDC_ADDRESS: "0xbD875FBC6048461f703691793049Da082CeF9e78",
  // Underlying public ERC-20 returned by cUSDCMock.underlying() on-chain:
  // USDCMock, decimals 6. Shield wraps this into cUSDC; unshield returns it.
  UNDERLYING_ADDRESS: "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC",
  UNDERLYING_SYMBOL: "USDCMock",
  // Confidential token registry (also the @zama-fhe/sdk bscTestnet preset
  // registryAddress). getConfidentialTokenAddress(underlying) -> cUSDC and
  // getTokenAddress(cUSDC) -> underlying, verified on-chain.
  TOKEN_REGISTRY: "0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43",
  // Zama Protocol coprocessor contracts, BSC testnet (docs chains-and-rpc;
  // ACL/KMS/inputVerifier also match the SDK bscTestnet preset exactly).
  ACL_ADDRESS: "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36",
  EXECUTOR_ADDRESS: "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08",
  INPUT_VERIFIER_ADDRESS: "0xDd378841F0125656b97818d9d371e1027Df4c424",
  KMS_ADDRESS: "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB",
  CHAIN_ID: 97,
  CHAIN_ID_HEX: "0x61",
  CHAIN_NAME: "BNB Smart Chain Testnet",
  RPC_URL: "https://bsc-testnet-dataseed.bnbchain.org",
  EXPLORER_URL: "https://testnet.bscscan.com",
  // Testnet relayer: no API key needed (mainnet would require one).
  RELAYER_URL: "https://relayer.testnet.zama.org",
  CURRENCY: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  // cUSDC decimals, verified on-chain (chain 97) and re-read at runtime.
  DECIMALS: 6,
  // Block VeilPay was deployed at (for event history). null = last 100k blocks.
  DEPLOY_BLOCK: null,
};
