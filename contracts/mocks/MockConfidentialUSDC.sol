// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {VeilPayConfig} from "../VeilPayConfig.sol";

/// @notice Local test stand-in for the official cUSDCMock on BSC testnet
///         (0xbD875FBC6048461f703691793049Da082CeF9e78). Test-only mint.
contract MockConfidentialUSDC is ERC7984, VeilPayConfig {
    constructor() ERC7984("Confidential USDC (mock)", "cUSDC", "") {}

    function mint(address to, externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        _mint(to, FHE.fromExternal(encryptedAmount, inputProof));
    }
}
