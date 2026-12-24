// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {CoprocessorConfig} from "@fhevm/solidity/lib/Impl.sol";

/// @title VeilPayConfig
/// @notice FHEVM coprocessor configuration for BNB Smart Chain testnet
///         (chain ID 97) and the local Hardhat mock (31337).
/// @dev The installed fhevm-solidity 0.11.1 `ZamaConfig` only ships
///      Ethereum/Sepolia/local configs, so the BSC testnet addresses below
///      are taken from the official Zama docs (chains-and-rpc reference,
///      testnet group, BNB Smart Chain testnet):
///      https://docs.zama.org/protocol/solidity-guides/foundry/reference/chains-and-rpc
///      ACL 0x9Adac873Ae2f737AF011f0778305Cff0B220ac36
///      FHEVMExecutor 0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08
///      KMSVerifier 0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB
///      Re-verified against the live docs page on 24 Dec 2026: all three
///      addresses match the testnet/bnb_smart_chain_testnet table exactly.
abstract contract VeilPayConfig {
    error UnsupportedChain(uint256 chainId);

    constructor() {
        if (block.chainid == 97) {
            // BNB Smart Chain testnet (official Zama docs, see above).
            FHE.setCoprocessor(
                CoprocessorConfig({
                    ACLAddress: 0x9Adac873Ae2f737AF011f0778305Cff0B220ac36,
                    CoprocessorAddress: 0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08,
                    KMSVerifierAddress: 0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB
                })
            );
        } else if (block.chainid == 31337) {
            // Local Hardhat FHEVM mock (same addresses as ZamaConfig local).
            FHE.setCoprocessor(
                CoprocessorConfig({
                    ACLAddress: 0x50157CFfD6bBFA2DECe204a89ec419c23ef5755D,
                    CoprocessorAddress: 0xe3a9105a3a932253A70F126eb1E3b589C643dD24,
                    KMSVerifierAddress: 0x901F8942346f7AB3a01F6D7613119Bca447Bb030
                })
            );
        } else {
            revert UnsupportedChain(block.chainid);
        }
    }
}
