// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {VeilPayConfig} from "./VeilPayConfig.sol";

/// @title VeilPay — confidential payroll on BNB Chain (Zama Protocol FHEVM)
/// @notice An employer funds a payroll vault with a confidential stablecoin
///         (ERC-7984 cUSDC on BSC testnet), sets each employee's salary as an
///         encrypted euint64, and pays salaries with confidential transfers.
///         Salary amounts and balances never appear in plaintext on-chain:
///         an employee can decrypt only their own salary and balance, other
///         employees and the public see ciphertext handles only, and an
///         optional auditor can decrypt the encrypted total payroll paid —
///         never individual salaries.
///
/// @dev Why this needs confidentiality: a company cannot pay salaries that
///      everyone can read. On a transparent chain every salary, raise and
///      bonus would be public forever, which breaks payroll in practice.
///      Here the amounts are computed and moved homomorphically.
///
///      Roles:
///      - employer: funds the vault, sets salaries, runs payroll, sets the
///        auditor. Can decrypt salaries it set, the total paid, and the
///        vault balance (this contract re-grants each new vault-balance
///        handle to the employer after funding and after every payment).
///      - employee: decrypts only their own salary handle and their own
///        confidential token balance (granted by the token itself).
///      - auditor: decrypts only `totalPaid` (aggregate), nothing else —
///        never individual salaries and never the vault balance.
///
///      Funding flow (frontend): employer shields public USDC into cUSDC
///      with the Zama SDK, calls `token.setOperator(veilPay, until)`, then
///      `fundVault(encryptedAmount, proof)`.
contract VeilPay is VeilPayConfig {
    IERC7984 public immutable token;
    address public employer;
    address public auditor;

    mapping(address employee => euint64) private _salary;
    mapping(address employee => bool) public isEmployee;
    /// @notice True once an address has ever been pushed to `_employees`.
    /// @dev Guards against double payment: `removeEmployee` only flips
    ///      `isEmployee` to false and never removes the entry from
    ///      `_employees`, so re-registering must not push a second entry,
    ///      otherwise `runPayroll` would pay that employee once per entry.
    mapping(address employee => bool) public everRegistered;
    mapping(address employee => uint256) public paymentsOf;
    address[] private _employees;

    /// @notice Encrypted aggregate of every salary ever paid from this vault.
    euint64 private _totalPaid;
    uint256 public payrollRuns;

    // Events deliberately carry no amounts.
    event VaultFunded(address indexed employer);
    event SalarySet(address indexed employee);
    event EmployeeRemoved(address indexed employee);
    event SalaryPaid(address indexed employee, uint256 paymentCount);
    event PayrollRun(uint256 employeeCount, uint256 runId);
    event AuditorSet(address indexed auditor);
    event EmployerTransferred(address indexed newEmployer);

    error NotEmployer();
    error ZeroAddress();
    error NotEmployee(address employee);

    modifier onlyEmployer() {
        if (msg.sender != employer) revert NotEmployer();
        _;
    }

    constructor(IERC7984 token_, address auditor_) {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = token_;
        employer = msg.sender;
        auditor = auditor_;
        _totalPaid = FHE.asEuint64(0);
        FHE.allowThis(_totalPaid);
        FHE.allow(_totalPaid, employer);
        if (auditor_ != address(0)) FHE.allow(_totalPaid, auditor_);
    }

    /// @notice Fund the vault with confidential tokens. The employer must
    ///         first shield stablecoins via the Zama SDK and approve this
    ///         contract as operator on the token (`setOperator`).
    function fundVault(externalEuint64 encryptedAmount, bytes calldata inputProof) external onlyEmployer {
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowTransient(amount, address(token));
        token.confidentialTransferFrom(msg.sender, address(this), amount);
        // The token grants the new vault-balance handle to its holder
        // (this contract) only. Re-grant it to the employer — and nobody
        // else — so the employer can decrypt the vault balance. Each
        // transfer creates a fresh handle, so this runs after every
        // funding and every payment.
        FHE.allow(token.confidentialBalanceOf(address(this)), employer);
        emit VaultFunded(msg.sender);
    }

    /// @notice Set (or update) an employee's encrypted salary.
    /// @dev Only the employer and the employee themselves can decrypt it.
    function setSalary(
        address employee,
        externalEuint64 encryptedSalary,
        bytes calldata inputProof
    ) external onlyEmployer {
        if (employee == address(0)) revert ZeroAddress();
        euint64 salary = FHE.fromExternal(encryptedSalary, inputProof);
        _salary[employee] = salary;
        FHE.allowThis(salary);
        FHE.allow(salary, employer);
        FHE.allow(salary, employee);
        isEmployee[employee] = true;
        if (!everRegistered[employee]) {
            everRegistered[employee] = true;
            _employees.push(employee);
        }
        emit SalarySet(employee);
    }

    /// @notice Remove an employee from future payroll runs. Past payments
    ///         and the aggregate total are unaffected.
    function removeEmployee(address employee) external onlyEmployer {
        if (!isEmployee[employee]) revert NotEmployee(employee);
        isEmployee[employee] = false;
        _salary[employee] = FHE.asEuint64(0);
        FHE.allowThis(_salary[employee]);
        emit EmployeeRemoved(employee);
    }

    /// @notice Pay one employee their encrypted salary from the vault.
    /// @dev ERC-7984 safe-math semantics: if the vault balance is too low,
    ///      the transfer silently moves 0 instead of reverting, so the
    ///      vault balance cannot be probed through reverts.
    function paySalary(address employee) public onlyEmployer {
        if (!isEmployee[employee]) revert NotEmployee(employee);
        euint64 salary = _salary[employee];
        FHE.allowTransient(salary, address(token));
        euint64 transferred = token.confidentialTransfer(employee, salary);

        _totalPaid = FHE.add(_totalPaid, transferred);
        FHE.allowThis(_totalPaid);
        FHE.allow(_totalPaid, employer);
        if (auditor != address(0)) FHE.allow(_totalPaid, auditor);

        // The payment created a fresh vault-balance handle granted by the
        // token to this contract only. Re-grant it to the employer alone
        // (never the auditor, employees, or the public) so the employer
        // can keep decrypting the vault balance after each payment.
        FHE.allow(token.confidentialBalanceOf(address(this)), employer);

        paymentsOf[employee] += 1;
        emit SalaryPaid(employee, paymentsOf[employee]);
    }

    /// @notice Pay every active employee in one transaction (batch payroll).
    function runPayroll() external onlyEmployer {
        uint256 paid = 0;
        for (uint256 i = 0; i < _employees.length; i++) {
            address employee = _employees[i];
            if (isEmployee[employee]) {
                paySalary(employee);
                paid++;
            }
        }
        payrollRuns += 1;
        emit PayrollRun(paid, payrollRuns);
    }

    /// @notice Set/replace the auditor. The auditor can decrypt only the
    ///         aggregate total paid, never individual salaries.
    function setAuditor(address newAuditor) external onlyEmployer {
        auditor = newAuditor;
        if (newAuditor != address(0)) FHE.allow(_totalPaid, newAuditor);
        emit AuditorSet(newAuditor);
    }

    function transferEmployer(address newEmployer) external onlyEmployer {
        if (newEmployer == address(0)) revert ZeroAddress();
        employer = newEmployer;
        FHE.allow(_totalPaid, newEmployer);
        emit EmployerTransferred(newEmployer);
    }

    /// @notice Encrypted salary handle. Decryptable only by the employer
    ///         and that employee (ACL); everyone else sees a handle.
    function salaryOf(address employee) external view returns (euint64) {
        return _salary[employee];
    }

    /// @notice Encrypted total payroll paid. Decryptable only by the
    ///         employer and the auditor (ACL).
    function totalPaid() external view returns (euint64) {
        return _totalPaid;
    }

    /// @notice Encrypted vault balance handle (from the token).
    /// @dev Decryptable only by the employer: `fundVault` and `paySalary`
    ///      re-grant each fresh balance handle to the employer via
    ///      `FHE.allow`. The auditor, employees and the public get no
    ///      grant on it and see a ciphertext handle only.
    function vaultBalance() external view returns (euint64) {
        return token.confidentialBalanceOf(address(this));
    }

    function employeeCount() external view returns (uint256) {
        return _employees.length;
    }

    function employees() external view returns (address[] memory) {
        return _employees;
    }
}
