import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { ethers, fhevm } from "hardhat";
import { expect } from "chai";
import { FhevmType } from "@fhevm/hardhat-plugin";

describe("VeilPay", function () {
  let employer: HardhatEthersSigner;
  let alice: HardhatEthersSigner; // employee
  let bob: HardhatEthersSigner; // employee
  let auditor: HardhatEthersSigner;
  let outsider: HardhatEthersSigner;
  let token: any;
  let tokenAddress: string;
  let veilPay: any;
  let veilPayAddress: string;

  async function enc(contractAddress: string, user: HardhatEthersSigner, amount: bigint) {
    const input = fhevm.createEncryptedInput(contractAddress, user.address);
    input.add64(amount);
    return input.encrypt();
  }

  async function decrypt(handle: string, contractAddress: string, user: HardhatEthersSigner) {
    return fhevm.userDecryptEuint(FhevmType.euint64, handle, contractAddress, user);
  }

  before(async function () {
    [employer, alice, bob, auditor, outsider] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("This test suite runs on the Hardhat FHEVM mock only");
      this.skip();
    }
    token = await (await ethers.getContractFactory("MockConfidentialUSDC")).deploy();
    tokenAddress = await token.getAddress();
    veilPay = await (await ethers.getContractFactory("VeilPay")).deploy(tokenAddress, auditor.address);
    veilPayAddress = await veilPay.getAddress();

    // Employer receives 100_000 cUSDC (mock mint), approves VeilPay as
    // operator, funds the vault with 50_000.
    let e = await enc(tokenAddress, employer, 100_000n);
    await (await token.mint(employer.address, e.handles[0], e.inputProof)).wait();
    const until = Math.floor(Date.now() / 1000) + 3600;
    await (await token.setOperator(veilPayAddress, until)).wait();
    e = await enc(veilPayAddress, employer, 50_000n);
    await (await veilPay.fundVault(e.handles[0], e.inputProof)).wait();

    // Salaries: Alice 3_000, Bob 4_500 (encrypted).
    e = await enc(veilPayAddress, employer, 3_000n);
    await (await veilPay.setSalary(alice.address, e.handles[0], e.inputProof)).wait();
    e = await enc(veilPayAddress, employer, 4_500n);
    await (await veilPay.setSalary(bob.address, e.handles[0], e.inputProof)).wait();
  });

  it("employee can decrypt own salary; other employee cannot", async function () {
    const aliceSalary = await veilPay.salaryOf(alice.address);
    expect(await decrypt(aliceSalary, veilPayAddress, alice)).to.eq(3_000n);
    expect(await decrypt(aliceSalary, veilPayAddress, employer)).to.eq(3_000n);
    await expect(decrypt(aliceSalary, veilPayAddress, bob)).to.be.rejected;
    await expect(decrypt(aliceSalary, veilPayAddress, outsider)).to.be.rejected;
  });

  it("paySalary moves the encrypted amount; employee decrypts own balance", async function () {
    await (await veilPay.paySalary(alice.address)).wait();
    const bal = await token.confidentialBalanceOf(alice.address);
    expect(await decrypt(bal, tokenAddress, alice)).to.eq(3_000n);
    expect(await veilPay.paymentsOf(alice.address)).to.eq(1n);
  });

  it("runPayroll pays everyone; auditor decrypts total only, not salaries", async function () {
    await (await veilPay.runPayroll()).wait();
    expect(await decrypt(await token.confidentialBalanceOf(alice.address), tokenAddress, alice)).to.eq(3_000n);
    expect(await decrypt(await token.confidentialBalanceOf(bob.address), tokenAddress, bob)).to.eq(4_500n);

    const total = await veilPay.totalPaid();
    expect(await decrypt(total, veilPayAddress, auditor)).to.eq(7_500n);
    expect(await decrypt(total, veilPayAddress, employer)).to.eq(7_500n);
    await expect(decrypt(total, veilPayAddress, alice)).to.be.rejected;
    // Auditor has no ACL on individual salaries.
    await expect(decrypt(await veilPay.salaryOf(alice.address), veilPayAddress, auditor)).to.be.rejected;
    expect(await veilPay.payrollRuns()).to.eq(1n);
  });

  it("only employer can fund, set salaries and pay", async function () {
    const e = await enc(veilPayAddress, alice, 1n);
    await expect(veilPay.connect(alice).setSalary(alice.address, e.handles[0], e.inputProof)).to.be.reverted;
    await expect(veilPay.connect(alice).paySalary(alice.address)).to.be.reverted;
    await expect(veilPay.connect(outsider).runPayroll()).to.be.reverted;
  });

  it("removed employee is skipped by runPayroll", async function () {
    await (await veilPay.removeEmployee(bob.address)).wait();
    await (await veilPay.runPayroll()).wait();
    expect(await veilPay.paymentsOf(bob.address)).to.eq(0n);
    expect(await veilPay.paymentsOf(alice.address)).to.eq(1n);
    const total = await veilPay.totalPaid();
    expect(await decrypt(total, veilPayAddress, auditor)).to.eq(3_000n);
  });

  it("employer can decrypt the vault balance after funding and after paying", async function () {
    // beforeEach funded the vault with 50_000 (raw base units).
    let vault = await veilPay.vaultBalance();
    expect(vault).to.eq(await token.confidentialBalanceOf(veilPayAddress));
    expect(await decrypt(vault, tokenAddress, employer)).to.eq(50_000n);

    // Paying Alice (salary 3_000) creates a fresh vault-balance handle;
    // paySalary must re-grant it to the employer: 50_000 - 3_000 = 47_000.
    await (await veilPay.paySalary(alice.address)).wait();
    vault = await veilPay.vaultBalance();
    expect(await decrypt(vault, tokenAddress, employer)).to.eq(47_000n);
  });

  it("auditor, employee and outsider cannot decrypt the vault balance", async function () {
    const vault = await veilPay.vaultBalance();
    // Sanity: the employer grant exists on this exact handle.
    expect(await decrypt(vault, tokenAddress, employer)).to.eq(50_000n);
    // The auditor's grant covers totalPaid only — never the vault.
    await expect(decrypt(vault, tokenAddress, auditor)).to.be.rejected;
    await expect(decrypt(vault, tokenAddress, alice)).to.be.rejected;
    await expect(decrypt(vault, tokenAddress, outsider)).to.be.rejected;

    // Same after a payment moves the vault to a fresh handle.
    await (await veilPay.paySalary(alice.address)).wait();
    const vaultAfterPay = await veilPay.vaultBalance();
    await expect(decrypt(vaultAfterPay, tokenAddress, auditor)).to.be.rejected;
    await expect(decrypt(vaultAfterPay, tokenAddress, outsider)).to.be.rejected;
  });

  it("re-registered employee is paid only once per payroll run (no double pay)", async function () {
    // Alice was registered in beforeEach. Remove her, then register her
    // again with the same salary — repeatedly, to prove the employee list
    // never gains duplicate entries.
    for (let i = 0; i < 3; i++) {
      await (await veilPay.removeEmployee(alice.address)).wait();
      const e = await enc(veilPayAddress, employer, 3_000n);
      await (await veilPay.setSalary(alice.address, e.handles[0], e.inputProof)).wait();
    }
    expect(await veilPay.everRegistered(alice.address)).to.eq(true);
    expect(await veilPay.isEmployee(alice.address)).to.eq(true);
    // Still exactly Alice + Bob, no duplicates.
    expect(await veilPay.employeeCount()).to.eq(2n);
    const list: string[] = await veilPay.employees();
    expect(list.filter((a) => a.toLowerCase() === alice.address.toLowerCase())).to.have.length(1);

    await (await veilPay.runPayroll()).wait();
    // Alice receives exactly one salary payment, not one per re-registration.
    expect(await veilPay.paymentsOf(alice.address)).to.eq(1n);
    expect(await decrypt(await token.confidentialBalanceOf(alice.address), tokenAddress, alice)).to.eq(3_000n);
    expect(await veilPay.paymentsOf(bob.address)).to.eq(1n);
    const total = await veilPay.totalPaid();
    expect(await decrypt(total, veilPayAddress, auditor)).to.eq(7_500n);
  });

  it("events carry no amounts", async function () {
    const tx = await veilPay.paySalary(alice.address);
    await expect(tx).to.emit(veilPay, "SalaryPaid").withArgs(alice.address, 1n);
  });
});
