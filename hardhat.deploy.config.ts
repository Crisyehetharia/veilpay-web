import "@nomicfoundation/hardhat-ethers";
import type { HardhatUserConfig } from "hardhat/config";

// Deploy-only config for BNB Smart Chain testnet (chain 97).
//
// Why a separate config: the installed @fhevm/hardhat-plugin 0.4.2 only
// supports the hardhat/localhost/anvil/sepolia/mainnet networks and throws
// during the compile task on --network bscTestnet (verified 24 Dec 2026).
// Deployment does not need the plugin (no mock, no encrypted inputs), so
// this config omits it. Tests keep using hardhat.config.ts with the plugin.
//
// Usage:
//   DEPLOYER_PRIVATE_KEY=<key> npx hardhat run scripts/deploy-bsc-testnet.ts \
//     --network bscTestnet --config hardhat.deploy.config.ts
const config: HardhatUserConfig = {
  defaultNetwork: "bscTestnet",
  networks: {
    bscTestnet: {
      url: process.env.BSC_TESTNET_RPC_URL ?? "https://bsc-testnet-dataseed.bnbchain.org",
      chainId: 97,
      accounts: process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [],
    },
  },
  paths: { artifacts: "./artifacts", cache: "./cache", sources: "./contracts", tests: "./test" },
  solidity: {
    version: "0.8.27",
    settings: {
      metadata: { bytecodeHash: "none" },
      optimizer: { enabled: true, runs: 800 },
      evmVersion: "cancun",
    },
  },
};

export default config;
