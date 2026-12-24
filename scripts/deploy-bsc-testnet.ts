import { ethers, network } from "hardhat";

// Deploy VeilPay to BNB Smart Chain testnet (chain 97).
//
// Run with the deploy-only config (the @fhevm/hardhat-plugin 0.4.2 in
// hardhat.config.ts rejects the bscTestnet network):
//
//   DEPLOYER_PRIVATE_KEY=<key> AUDITOR_ADDRESS=<addr> \
//     npx hardhat run scripts/deploy-bsc-testnet.ts \
//     --network bscTestnet --config hardhat.deploy.config.ts
//
// The deployer needs tBNB from the official BNB Chain faucet
// (https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/,
// max 0.3 tBNB/day). Never commit the private key; pass it via env only.
// AUDITOR_ADDRESS is optional and defaults to the deployer; the auditor can
// decrypt only the aggregate totalPaid, never individual salaries.
//
// Official cUSDCMock on BSC testnet (Zama Season 6 page):
const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";

async function main() {
  if (network.config.chainId !== 97) throw new Error("Use --network bscTestnet (chain 97)");
  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error(
      "No deployer account: set DEPLOYER_PRIVATE_KEY in env (funded with tBNB from the faucet)",
    );
  }
  const auditor = process.env.AUDITOR_ADDRESS ?? deployer.address;
  if (!ethers.isAddress(auditor)) throw new Error(`AUDITOR_ADDRESS is not an address: ${auditor}`);

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Network: bscTestnet (chain 97)");
  console.log("Deployer (employer):", deployer.address);
  console.log("Deployer balance:", ethers.formatEther(balance), "tBNB");
  console.log("Auditor:", auditor);
  console.log("cUSDCMock:", CUSDC);
  if (balance === 0n) {
    throw new Error("Deployer has 0 tBNB — claim the BNB Chain testnet faucet first");
  }
  const tokenCode = await ethers.provider.getCode(CUSDC);
  if (tokenCode === "0x") throw new Error(`No contract code at cUSDCMock ${CUSDC} on chain 97`);

  const VeilPay = await ethers.getContractFactory("VeilPay");
  const veilPay = await VeilPay.deploy(CUSDC, auditor);
  await veilPay.waitForDeployment();
  const addr = await veilPay.getAddress();
  console.log("VeilPay deployed:", addr);
  console.log("Explorer: https://testnet.bscscan.com/address/" + addr);
  console.log("Next: put this address in frontend/config.js VEILPAY_ADDRESS");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
