// VeilPay LIVE mode — real BSC testnet (chain 97) implementation.
//
// Loaded by app.js only when VEILPAY_ADDRESS in config.js is non-zero.
// Bundled with esbuild (npm run build:frontend) into ../live.js.
//
// Stack: viem for chain reads/writes + @zama-fhe/sdk vanilla (bscTestnet
// preset, web() relayer transport): shield / confidentialTransfer /
// unshield / balanceOf / setOperator on the WrappedToken, sdk.encrypt
// (euint64 + input proof) for VeilPay inputs, and user decryption via
// sdk.decryption.decryptValues. Official addresses are re-verified at
// runtime (underlying/decimals/symbol, registry mapping, coprocessor code).
// Amounts are euint64 in cUSDC base units; cUSDC decimals = 6 (verified
// on-chain, and re-read from the token at runtime).
//
// ACL mirrored exactly from VeilPay.sol + ERC-7984 token grants:
//   employer : decrypts salaries they set + totalPaid + vault balance
//              (re-granted after fund/pay); NOT employee balances.
//   employee : decrypts only own salary + own cUSDC balance.
//   auditor  : decrypts only totalPaid.
//   public   : handles/events/addresses only.
import { ZamaSDK, bscTestnet, indexedDBStorage } from "@zama-fhe/sdk";
import { web } from "@zama-fhe/sdk/web";
import { createConfig } from "@zama-fhe/sdk/viem";
import {
  createPublicClient, createWalletClient, custom, http, defineChain,
  isAddress, getAddress, parseAbi,
} from "viem";

const cfg = window.VEILPAY_CONFIG;
const VEILPAY = getAddress(cfg.VEILPAY_ADDRESS);
const CUSDC = getAddress(cfg.CUSDC_ADDRESS);
const MASK = "••••••";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a) => (a ? a.slice(0, 8) + "…" + a.slice(-4) : "");
const eq = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
function log(msg) { $("log").textContent = msg; }

const chain = defineChain({
  id: cfg.CHAIN_ID,
  name: cfg.CHAIN_NAME,
  nativeCurrency: cfg.CURRENCY,
  rpcUrls: { default: { http: [cfg.RPC_URL] } },
  blockExplorers: { default: { name: "BscScan Testnet", url: cfg.EXPLORER_URL } },
});

const VEILPAY_ABI = parseAbi([
  "function employer() view returns (address)",
  "function auditor() view returns (address)",
  "function token() view returns (address)",
  "function payrollRuns() view returns (uint256)",
  "function employees() view returns (address[])",
  "function isEmployee(address) view returns (bool)",
  "function paymentsOf(address) view returns (uint256)",
  "function salaryOf(address) view returns (bytes32)",
  "function totalPaid() view returns (bytes32)",
  "function vaultBalance() view returns (bytes32)",
  "function fundVault(bytes32 encryptedAmount, bytes inputProof)",
  "function setSalary(address employee, bytes32 encryptedSalary, bytes inputProof)",
  "function paySalary(address employee)",
  "function runPayroll()",
  "event VaultFunded(address indexed employer)",
  "event SalarySet(address indexed employee)",
  "event EmployeeRemoved(address indexed employee)",
  "event SalaryPaid(address indexed employee, uint256 paymentCount)",
  "event PayrollRun(uint256 employeeCount, uint256 runId)",
  "event AuditorSet(address indexed auditor)",
  "event EmployerTransferred(address indexed newEmployer)",
]);
const TOKEN_ABI = parseAbi([
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function underlying() view returns (address)",
  "function confidentialBalanceOf(address) view returns (bytes32)",
]);
const ERC20_ABI = parseAbi([
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
]);
const REGISTRY_ABI = parseAbi([
  "function getConfidentialTokenAddress(address) view returns (bool, address)",
  "function getTokenAddress(address) view returns (bool, address)",
]);

const publicClient = createPublicClient({ chain, transport: http(cfg.RPC_URL) });

// ---------- state ----------
let account = null;        // connected wallet address (checksummed)
let walletClient = null;
let sdk = null;            // ZamaSDK, built after connect
let token = null;          // SDK WrappedToken (cUSDC is an ERC-7984 wrapper)
let busy = false;
let decimals = cfg.DECIMALS ?? 6;
let data = null;           // on-chain snapshot
let history = [];          // on-chain events (amounts never present)
let historyError = null;
const decrypted = new Map(); // handle (lowercase) -> bigint base units
let myBalanceHandle = null;

// Local-only employee name labels (names are NOT on-chain).
const NAME_KEY = "veilpay-live-names-v1";
let names = {};
try { names = JSON.parse(localStorage.getItem(NAME_KEY) || "{}"); } catch { names = {}; }
function saveNames() { try { localStorage.setItem(NAME_KEY, JSON.stringify(names)); } catch {} }

// ---------- amount helpers (decimal string <-> base units) ----------
function parseAmount(str) {
  const s = String(str ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error("Enter a valid amount.");
  const [whole, frac = ""] = s.split(".");
  if (frac.length > decimals) throw new Error(`Max ${decimals} decimal places (cUSDC decimals).`);
  const value = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
  if (value <= 0n) throw new Error("Amount must be greater than 0.");
  if (value >= 2n ** 64n) throw new Error("Amount exceeds euint64 range.");
  return value;
}
function fmtAmount(value) {
  if (value === undefined || value === null) return MASK;
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const frac = (value % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return whole.toLocaleString("en-US") + (frac ? "." + frac : "");
}

// ---------- roles (from chain, not a picker) ----------
const isEmployer = () => !!data && eq(account, data.employer);
const isAuditor = () => !!data && eq(account, data.auditor);
const myEmployeeRow = () => data?.employees.find((e) => eq(e.address, account) && e.active) ?? null;
function roleLabel() {
  if (!account) return "Public (not connected)";
  const roles = [];
  if (isEmployer()) roles.push("Employer");
  if (myEmployeeRow()) roles.push("Employee");
  if (isAuditor()) roles.push("Auditor");
  return roles.length ? roles.join(" + ") : "Public";
}
function roleHint() {
  if (!account) return "Connect a wallet: role is read from the contract.";
  if (isEmployer()) return "Decrypt salaries you set, vault balance + total. Employee balances stay sealed.";
  if (myEmployeeRow()) return "Decrypt only your own salary & balance.";
  if (isAuditor()) return "Decrypt only the aggregate total paid.";
  return "This wallet holds no VeilPay role: every amount is ciphertext.";
}

// ---------- on-chain reads ----------
async function refresh() {
  const read = (functionName, args = []) =>
    publicClient.readContract({ address: VEILPAY, abi: VEILPAY_ABI, functionName, args });
  const [employer, auditor, runs, employeeAddrs, totalHandle, vaultHandle, tokenAddr] =
    await Promise.all([
      read("employer"), read("auditor"), read("payrollRuns"), read("employees"),
      read("totalPaid"), read("vaultBalance"), read("token"),
    ]);
  if (!eq(tokenAddr, CUSDC)) {
    log(`Warning: contract token ${short(tokenAddr)} differs from config cUSDC ${short(CUSDC)}.`);
  }
  const employees = await Promise.all(employeeAddrs.map(async (address) => {
    const [active, payments, salaryHandle] = await Promise.all([
      read("isEmployee", [address]), read("paymentsOf", [address]), read("salaryOf", [address]),
    ]);
    return { address, active, payments, salaryHandle };
  }));
  try {
    decimals = Number(await publicClient.readContract(
      { address: CUSDC, abi: TOKEN_ABI, functionName: "decimals" }));
  } catch { /* keep config decimals */ }
  data = { employer, auditor, runs, employees, totalHandle, vaultHandle };
  if (account) {
    try {
      myBalanceHandle = await publicClient.readContract(
        { address: CUSDC, abi: TOKEN_ABI, functionName: "confidentialBalanceOf", args: [account] });
    } catch { myBalanceHandle = null; }
  }
  await refreshHistory();
  render();
  verifyOfficial().catch(() => {});
}

// Read-only runtime check of the official Zama addresses in config.js:
// cUSDC underlying()/decimals()/symbol(), underlying decimals/symbol,
// registry mapping both ways, code at ACL/executor/inputVerifier/KMS.
let officialChecked = false;
async function verifyOfficial() {
  if (officialChecked) return;
  officialChecked = true;
  const el = $("officialVerify");
  try {
    const read = (address, abi, functionName, args = []) =>
      publicClient.readContract({ address, abi, functionName, args });
    const [underlying, cDec, cSym, uDec, uSym, regFwd, regBack, codes] = await Promise.all([
      read(CUSDC, TOKEN_ABI, "underlying"), read(CUSDC, TOKEN_ABI, "decimals"),
      read(CUSDC, TOKEN_ABI, "symbol"),
      read(cfg.UNDERLYING_ADDRESS, ERC20_ABI, "decimals"),
      read(cfg.UNDERLYING_ADDRESS, ERC20_ABI, "symbol"),
      read(cfg.TOKEN_REGISTRY, REGISTRY_ABI, "getConfidentialTokenAddress", [cfg.UNDERLYING_ADDRESS]),
      read(cfg.TOKEN_REGISTRY, REGISTRY_ABI, "getTokenAddress", [CUSDC]),
      Promise.all([cfg.ACL_ADDRESS, cfg.EXECUTOR_ADDRESS, cfg.INPUT_VERIFIER_ADDRESS,
        cfg.KMS_ADDRESS, cfg.TOKEN_REGISTRY].map((a) => publicClient.getCode({ address: a }))),
    ]);
    const checks = [
      ["cUSDC.underlying() = USDCMock", eq(underlying, cfg.UNDERLYING_ADDRESS)],
      [`cUSDC ${cSym} decimals ${cDec}`, cSym === "cUSDCMock" && Number(cDec) === cfg.DECIMALS],
      [`underlying ${uSym} decimals ${uDec}`, uSym === cfg.UNDERLYING_SYMBOL && Number(uDec) === cfg.DECIMALS],
      ["registry underlying→cUSDC", regFwd[0] && eq(regFwd[1], CUSDC)],
      ["registry cUSDC→underlying", regBack[0] && eq(regBack[1], cfg.UNDERLYING_ADDRESS)],
      ["code at ACL/executor/inputVerifier/KMS/registry", codes.every((c) => c && c !== "0x")],
    ];
    const failed = checks.filter((c) => !c[1]);
    if (el) el.textContent = failed.length
      ? "⚠ Runtime check FAILED: " + failed.map((c) => c[0]).join(", ")
      : "✓ Verified on-chain just now (read-only RPC): " + checks.map((c) => c[0]).join(" · ") + ".";
  } catch (e) {
    officialChecked = false; // retry on next refresh
    if (el) el.textContent = "Runtime verification unavailable (RPC error): " +
      (e.shortMessage || e.message || e) + " — see docs/SOURCES.md.";
  }
}

async function refreshHistory() {
  historyError = null;
  try {
    const latest = await publicClient.getBlockNumber();
    const fromBlock = cfg.DEPLOY_BLOCK != null
      ? BigInt(cfg.DEPLOY_BLOCK)
      : (latest > 100000n ? latest - 100000n : 0n);
    const logs = await publicClient.getLogs({
      address: VEILPAY, events: VEILPAY_ABI.filter((x) => x.type === "event"),
      fromBlock, toBlock: latest,
    });
    history = logs.slice(-50).reverse();
  } catch (e) {
    history = [];
    historyError = "Event history unavailable from this RPC (range limit). " +
      "Set DEPLOY_BLOCK in config.js or view the contract on the explorer.";
    console.warn("VeilPay history:", e);
  }
}

// ---------- rendering ----------
function decryptedOf(handle) {
  return handle ? decrypted.get(handle.toLowerCase()) : undefined;
}
function employeeItem(e) {
  const mine = eq(e.address, account);
  const salary = decryptedOf(e.salaryHandle);
  const balance = mine ? decryptedOf(myBalanceHandle) : undefined;
  const name = names[e.address.toLowerCase()] || "Employee";
  const canDecryptSalary = isEmployer() || mine;
  return "<li><div class='row'><span class='avatar'>" + esc(name.charAt(0).toUpperCase()) + "</span>" +
    "<div><div class='who'>" + esc(name) + (mine ? " · you" : "") + (e.active ? "" : " · removed") + "</div>" +
    "<div class='sub mono'>" + esc(short(e.address)) + " · paid " + e.payments.toString() + "×</div></div></div>" +
    "<div class='row'><div class='amt'>Salary " + fmtAmount(salary) +
    "<small>Balance " + fmtAmount(balance) + " cUSDC</small></div>" +
    (canDecryptSalary && salary === undefined
      ? "<button class='btn small' data-decrypt-salary='" + esc(e.address) + "'>Decrypt</button>" : "") +
    (e.active ? "<button class='btn small' data-pay='" + esc(e.address) + "'" +
      (isEmployer() && !busy ? "" : " disabled") + ">Pay</button>" : "") +
    "</div></li>";
}
function eventItem(l) {
  const a = l.args ?? {};
  const labels = {
    VaultFunded: "Vault funded · " + short(a.employer),
    SalarySet: "Encrypted salary set · " + short(a.employee),
    EmployeeRemoved: "Employee removed · " + short(a.employee),
    SalaryPaid: "Salary paid · " + short(a.employee) + " (payment #" + (a.paymentCount ?? "?") + ")",
    PayrollRun: "Payroll run #" + (a.runId ?? "?") + " · " + (a.employeeCount ?? "?") + " employees",
    AuditorSet: "Auditor set · " + short(a.auditor),
    EmployerTransferred: "Employer transferred · " + short(a.newEmployer),
  };
  return "<li><div><div class='who'>" + esc(labels[l.eventName] ?? l.eventName) + "</div>" +
    "<div class='sub'>Block " + l.blockNumber.toString() + " · <a href='" + cfg.EXPLORER_URL +
    "/tx/" + l.transactionHash + "' target='_blank' rel='noopener'>tx " +
    esc(short(l.transactionHash)) + "</a> · amount encrypted on-chain</div></div>" +
    "<div class='amt'>" + MASK + "<small>cUSDC</small></div></li>";
}
function render() {
  if (!data) return;
  const total = decryptedOf(data.totalHandle);
  const myBalance = decryptedOf(myBalanceHandle);
  const me = myEmployeeRow();

  const vault = decryptedOf(data.vaultHandle);
  if (isEmployer()) {
    $("balanceLabel").textContent = "Vault balance · cUSDC";
    $("balanceValue").textContent = fmtAmount(vault);
    $("balanceHint").textContent =
      "Employer ACL decrypts the vault (eye), every salary set, and the total. Employee balances stay sealed. Your own wallet balance: Roles & ACL → Decrypt mine.";
  } else if (account && !isAuditor()) {
    $("balanceLabel").textContent = "My wallet balance · cUSDC";
    $("balanceValue").textContent = fmtAmount(myBalance);
    $("balanceHint").textContent = "Only you can decrypt this. Colleagues and the employer see ciphertext.";
  } else {
    $("balanceLabel").textContent = isAuditor() ? "Total payroll paid · cUSDC" : "Vault balance · cUSDC";
    $("balanceValue").textContent = isAuditor() ? fmtAmount(total) : MASK;
    $("balanceHint").textContent = isAuditor()
      ? "Aggregate only. Individual salaries stay sealed from the auditor."
      : "Public view: amounts are ciphertext. No ACL, no decryption.";
  }
  $("eyeBtn").textContent = (myBalance !== undefined || total !== undefined || vault !== undefined) ? "🙈" : "👁";

  $("statEmployees").textContent = data.employees.filter((e) => e.active).length;
  $("statRuns").textContent = data.runs.toString();
  $("statTotal").textContent = fmtAmount(total);
  $("statRole").textContent = roleLabel();
  $("statRoleHint").textContent = roleHint();

  const list = data.employees.map(employeeItem).join("") ||
    "<li><div class='sub'>No employees yet — employer sets a salary in Payroll.</div></li>";
  $("employeeList").innerHTML = list;
  $("payrollList").innerHTML = list;
  $("empHint").textContent = isEmployer()
    ? "You set these salaries, so your ACL can decrypt them. Employee balances stay " + MASK + " — even for you."
    : me ? "You can decrypt only your own row. Every colleague stays " + MASK + "."
    : isAuditor() ? "Aggregate only: individual salaries are never decryptable by the auditor."
    : "Public view: every salary and balance is ciphertext.";

  const hist = historyError
    ? "<li><div class='sub'>" + esc(historyError) + "</div></li>"
    : history.map(eventItem).join("") || "<li><div class='sub'>No on-chain events yet.</div></li>";
  $("historyList").innerHTML = hist;
  $("recentList").innerHTML = historyError ? hist
    : history.slice(0, 4).map(eventItem).join("") || hist;

  $("mySalary").textContent = me ? fmtAmount(decryptedOf(me.salaryHandle)) : MASK;
  $("myBalance").textContent = fmtAmount(myBalance);
  $("totalPaid").textContent = fmtAmount(total);

  const employer = isEmployer() && !busy;
  ["fundBtn", "setSalaryBtn", "runPayrollBtn"].forEach((id) => { $(id).disabled = !employer; });
  $("sendBtn").disabled = !account || busy; // send = own wallet confidentialTransfer
  $("unshieldBtn").disabled = !account || busy; // unshield = own wallet cUSDC -> USDCMock
  $("resetBtn").style.display = "none";     // demo-only
  $("revealBtn").disabled = !account || busy;
  $("auditBtn").disabled = !(isEmployer() || isAuditor()) || busy;
  $("decryptSalariesBtn").disabled = !(isEmployer() || me) || busy;

  document.querySelectorAll("[data-pay]").forEach((btn) => {
    btn.onclick = () => payOne(btn.dataset.pay);
  });
  document.querySelectorAll("[data-decrypt-salary]").forEach((btn) => {
    btn.onclick = () => decryptSalaries([btn.dataset.decryptSalary]);
  });
}

// ---------- wallet + SDK ----------
async function ensureChain97() {
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain",
      params: [{ chainId: cfg.CHAIN_ID_HEX }] });
  } catch (e) {
    if (e && e.code === 4902) {
      await window.ethereum.request({ method: "wallet_addEthereumChain", params: [{
        chainId: cfg.CHAIN_ID_HEX, chainName: cfg.CHAIN_NAME,
        rpcUrls: [cfg.RPC_URL], blockExplorerUrls: [cfg.EXPLORER_URL],
        nativeCurrency: cfg.CURRENCY }] });
    } else { throw e; }
  }
}
function buildSdk() {
  const fheChain = { ...bscTestnet, network: cfg.RPC_URL, relayerUrl: cfg.RELAYER_URL };
  const config = createConfig({
    chains: [fheChain],
    publicClient,
    walletClient,
    ethereum: window.ethereum,
    relayers: { [fheChain.id]: web({
      // Ship the SDK encrypt worker next to this bundle (build script copies
      // it) so ZK proof generation runs off the main thread.
      offloadWorker: new URL("encrypt.worker.js", import.meta.url),
    }) },
    storage: indexedDBStorage,
  });
  sdk = new ZamaSDK(config);
  token = sdk.createWrappedToken(CUSDC);
}
async function connect() {
  if (!window.ethereum) { log("No wallet found in this browser. Install MetaMask (or similar) to use live mode."); return; }
  const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
  await ensureChain97();
  account = getAddress(accounts[0]);
  walletClient = createWalletClient({ account, chain, transport: custom(window.ethereum) });
  buildSdk();
  $("connectBtn").textContent = short(account);
  await refresh();
  $("walletStatus").textContent = "Connected " + short(account) + " on " + cfg.CHAIN_NAME +
    " · role: " + roleLabel();
  log("Wallet connected on chain 97. Role: " + roleLabel() + ".");
}
$("connectBtn").onclick = () => connect().catch((e) => {
  console.error(e); log("Wallet connection failed: " + (e.shortMessage || e.message || e));
});
if (window.ethereum?.on) {
  window.ethereum.on("accountsChanged", () => { if (account) connect().catch(() => {}); });
  window.ethereum.on("chainChanged", () => { if (account) refresh().catch(() => {}); });
}

// ---------- FHE helpers ----------
function requireSdk() {
  if (!sdk || !account) throw new Error("Connect your wallet first.");
}
async function encryptForVeilPay(amount) {
  requireSdk();
  const { encryptedValues, inputProof } = await sdk.encrypt({
    values: [{ value: amount, type: "euint64" }],
    contractAddress: VEILPAY,   // proof bound to the contract calling FHE.fromExternal
    userAddress: account,       // ... and to msg.sender
  });
  return { encrypted: encryptedValues[0], inputProof };
}
async function decryptHandles(items) {
  // items: [{ handle, contractAddress }]
  requireSdk();
  const pending = items.filter(({ handle }) => handle && !decrypted.has(handle.toLowerCase()));
  if (pending.length) {
    const values = await sdk.decryption.decryptValues(
      pending.map(({ handle, contractAddress }) => ({ encryptedValue: handle, contractAddress })));
    for (const { handle } of pending) {
      const v = values[handle] ?? values[handle.toLowerCase()];
      if (v !== undefined) decrypted.set(handle.toLowerCase(), BigInt(v));
    }
  }
}
async function writeVeilPay(functionName, args) {
  requireSdk();
  const hash = await walletClient.writeContract(
    { address: VEILPAY, abi: VEILPAY_ABI, functionName, args });
  log("Transaction sent: " + short(hash) + " — waiting for confirmation…");
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
async function run(label, fn) {
  if (busy) return;
  busy = true; render();
  try {
    await fn();
    await refresh();
  } catch (e) {
    console.error(label, e);
    log(label + " failed: " + (e.shortMessage || e.message || String(e)).slice(0, 300));
  } finally {
    busy = false; render();
  }
}
function requireEmployer() {
  requireSdk();
  if (!isEmployer()) throw new Error(
    "ACL: only the employer wallet (" + short(data?.employer) + ") can do this. You are " + roleLabel() + ".");
}

// ---------- actions ----------
$("fundBtn").onclick = () => run("Top up", async () => {
  requireEmployer();
  const amount = parseAmount($("fundAmount").value);

  // 1) Shield underlying USDC -> cUSDC when the wallet holds enough of it.
  //    If not, fund from cUSDC already in the wallet (honest log either way).
  const underlying = await publicClient.readContract(
    { address: CUSDC, abi: TOKEN_ABI, functionName: "underlying" });
  const [underlyingDecimals, underlyingBalance] = await Promise.all([
    publicClient.readContract({ address: underlying, abi: ERC20_ABI, functionName: "decimals" }),
    publicClient.readContract({ address: underlying, abi: ERC20_ABI, functionName: "balanceOf", args: [account] }),
  ]);
  if (Number(underlyingDecimals) !== decimals) {
    throw new Error(`Underlying decimals ${underlyingDecimals} != cUSDC decimals ${decimals}; refusing to guess scaling.`);
  }
  if (underlyingBalance >= amount) {
    log("Shielding " + fmtAmount(amount) + " USDC → cUSDC (approve + wrap may ask for signatures)…");
    const shielded = await token.shield(amount);
    log("Shielded. Tx " + short(shielded.txHash) + ".");
  } else {
    log("Underlying USDC balance too low to shield — funding from cUSDC already in your wallet.");
  }

  // 2) VeilPay must be an operator on the token to pull the encrypted amount.
  if (!(await token.isOperator(account, VEILPAY))) {
    log("Approving VeilPay as cUSDC operator (setOperator, 24h)…");
    await token.setOperator(VEILPAY, Math.floor(Date.now() / 1000) + 24 * 3600);
  }

  // 3) Encrypt the amount for VeilPay and fund the vault.
  log("Encrypting amount (euint64) and funding vault…");
  const { encrypted, inputProof } = await encryptForVeilPay(amount);
  const hash = await writeVeilPay("fundVault", [encrypted, inputProof]);
  log("Vault funded with " + fmtAmount(amount) + " cUSDC (encrypted on-chain). Tx " + short(hash) + ".");
});

$("sendBtn").onclick = () => run("Send", async () => {
  requireSdk();
  const to = $("sendAddress").value.trim();
  if (!isAddress(to)) throw new Error("Enter a valid recipient address.");
  const amount = parseAmount($("sendAmount").value);
  log("Sending " + fmtAmount(amount) + " cUSDC confidentially from your wallet…");
  const result = await token.confidentialTransfer(getAddress(to), amount);
  log("Sent " + fmtAmount(amount) + " cUSDC to " + short(to) +
    " (amount encrypted on-chain). Tx " + short(result.txHash) + ".");
});

$("unshieldBtn").onclick = () => run("Unshield", async () => {
  requireSdk();
  const amount = parseAmount($("unshieldAmount").value);
  log("Unshielding " + fmtAmount(amount) + " cUSDC → " + cfg.UNDERLYING_SYMBOL +
    " (phase 1: unwrap request; the amount becomes public at this boundary)…");
  const result = await token.unshield(amount, {
    onUnwrapSubmitted: (txHash) =>
      log("Unwrap submitted: " + short(txHash) + " — waiting, then finalizing…"),
    onFinalizing: () => log("Finalizing unshield via Zama relayer (phase 2)…"),
    onFinalizeSubmitted: (txHash) =>
      log("Finalize submitted: " + short(txHash) + "…"),
  });
  if (myBalanceHandle) decrypted.delete(myBalanceHandle.toLowerCase());
  log("Unshielded " + fmtAmount(amount) + " cUSDC → " + cfg.UNDERLYING_SYMBOL +
    " in your wallet. Finalize tx " + short(result.txHash) + ".");
});

$("setSalaryBtn").onclick = () => run("Set salary", async () => {
  requireEmployer();
  const employee = $("empAddress").value.trim();
  if (!isAddress(employee)) throw new Error("Enter a valid employee address.");
  const salary = parseAmount($("empSalary").value);
  const name = $("empName").value.trim();
  log("Encrypting salary (euint64) for " + short(employee) + "…");
  const { encrypted, inputProof } = await encryptForVeilPay(salary);
  const hash = await writeVeilPay("setSalary", [getAddress(employee), encrypted, inputProof]);
  if (name) { names[employee.toLowerCase()] = name; saveNames(); }
  log("Encrypted salary set for " + short(employee) +
    ". Only you (employer) and that employee can decrypt it. Tx " + short(hash) + ".");
});

async function payOne(employee) {
  await run("Pay salary", async () => {
    requireEmployer();
    const hash = await writeVeilPay("paySalary", [getAddress(employee)]);
    log("Salary paid to " + short(employee) +
      " (amount encrypted; underfunded vault would move 0). Tx " + short(hash) + ".");
  });
}
$("runPayrollBtn").onclick = () => run("Run payroll", async () => {
  requireEmployer();
  if (!data.employees.some((e) => e.active)) throw new Error("No active employees yet — set a salary first.");
  const hash = await writeVeilPay("runPayroll", []);
  log("Payroll run complete (amounts encrypted). Tx " + short(hash) + ".");
});

async function decryptSalaries(addresses) {
  await run("Decrypt salaries", async () => {
    requireSdk();
    const rows = data.employees.filter((e) =>
      !addresses || addresses.some((a) => eq(a, e.address)));
    const allowed = rows.filter((e) => isEmployer() || eq(e.address, account));
    if (!allowed.length) throw new Error(
      "ACL: " + roleLabel() + " cannot decrypt individual salaries.");
    log("Decrypting " + allowed.length + " salar" + (allowed.length === 1 ? "y" : "ies") +
      " via Zama relayer (wallet signature may be requested)…");
    await decryptHandles(allowed.map((e) => ({ handle: e.salaryHandle, contractAddress: VEILPAY })));
    log(isEmployer()
      ? "Salaries decrypted with employer ACL (you set them). Employee balances stay sealed."
      : "Your salary decrypted. Colleagues stay " + MASK + ".");
  });
}
$("decryptSalariesBtn").onclick = () => decryptSalaries(null);

$("revealBtn").onclick = () => run("Decrypt mine", async () => {
  requireSdk();
  const me = myEmployeeRow();
  if (!me && !myBalanceHandle) throw new Error("Nothing to decrypt for this wallet yet.");
  log("Decrypting via Zama relayer (wallet signature may be requested)…");
  if (me) await decryptHandles([{ handle: me.salaryHandle, contractAddress: VEILPAY }]);
  if (myBalanceHandle) {
    // SDK balanceOf: user-decrypts own ERC-7984 balance (permit + relayer).
    decrypted.set(myBalanceHandle.toLowerCase(), await token.balanceOf(account));
  }
  log(me
    ? "Your salary and balance decrypted. Colleagues — and the employer, for your balance — cannot see this."
    : "Your cUSDC balance decrypted.");
});

$("auditBtn").onclick = () => run("Decrypt total", async () => {
  requireSdk();
  if (!isEmployer() && !isAuditor()) throw new Error(
    "ACL: only employer or auditor can decrypt the aggregate total.");
  log("Decrypting total paid via Zama relayer…");
  await decryptHandles([{ handle: data.totalHandle, contractAddress: VEILPAY }]);
  log(isAuditor() && !isEmployer()
    ? "Aggregate decrypted. Individual salaries remain sealed from the auditor."
    : "Aggregate decrypted with employer ACL.");
});

$("eyeBtn").onclick = () => run("Decrypt balance", async () => {
  if (!account) throw new Error("Public has no ACL — connect a wallet to decrypt your own balance.");
  requireSdk();
  if (isEmployer()) {
    // Vault handle is a token balance handle re-granted to the employer;
    // user decryption is scoped to the token contract (as in contract tests).
    await decryptHandles([{ handle: data.vaultHandle, contractAddress: CUSDC }]);
  } else if (isAuditor() && !myEmployeeRow()) {
    await decryptHandles([{ handle: data.totalHandle, contractAddress: VEILPAY }]);
  } else {
    if (!myBalanceHandle) throw new Error("No cUSDC balance handle for this wallet yet.");
    decrypted.set(myBalanceHandle.toLowerCase(), await token.balanceOf(account));
  }
  log("Decrypted for your wallet only.");
});

// ---------- boot: public on-chain read, no wallet needed ----------
log("Live mode: reading VeilPay on BSC testnet (chain 97)…");
refresh()
  .then(() => log("On-chain data loaded. Connect your wallet to act; role is read from the contract."))
  .catch((e) => {
    console.error(e);
    log("Could not read VeilPay contract " + short(VEILPAY) + " via " + cfg.RPC_URL +
      ": " + (e.shortMessage || e.message || e));
  });
