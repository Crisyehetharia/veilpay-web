// VeilPay e-wallet frontend — shared shell + demo mode.
//
// Honest state: while VEILPAY_ADDRESS in config.js is the zero address the
// VeilPay contract is NOT deployed yet, so the app runs in demo mode
// (localStorage) mirroring the contract + FHE ACL rules, and this file is
// the whole app. Once a real address is pasted into config.js, this file
// only renders the shared shell (banner / config / navigation) and loads
// live.js — the esbuild bundle of src/live.js (@zama-fhe/sdk + viem) —
// which wires every button to BSC testnet (chain 97) for real.
//
// ACL (VeilPay.sol FHE.allow grants + ERC-7984 token grants):
//   employer : decrypts every salary they set + totalPaid + vault balance
//              (contract re-grants each vault handle to the employer).
//              Cannot decrypt employee balances.
//   employee : decrypts only their own salary + own cUSDC balance.
//   auditor  : decrypts only totalPaid (aggregate).
//   public   : decrypts nothing; handles/events/addresses only.
(function () {
  "use strict";
  var cfg = window.VEILPAY_CONFIG;
  var ZERO = "0x0000000000000000000000000000000000000000";
  var live = cfg.VEILPAY_ADDRESS !== ZERO;
  var $ = function (id) { return document.getElementById(id); };
  var MASK = "••••••";
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var short = function (a) { return a ? a.slice(0, 8) + "…" + a.slice(-4) : ""; };
  function log(msg) { $("log").textContent = msg; }

  // ---------- shared shell: banner / config / navigation ----------
  $("cusdcAddr").textContent = "cUSDC " + short(cfg.CUSDC_ADDRESS);
  $("contractState").textContent = live ? "VeilPay " + short(cfg.VEILPAY_ADDRESS)
    : "VeilPay contract: not deployed yet";
  var banner = $("banner");
  if (live) {
    banner.className = "banner live";
    banner.innerHTML = "<b>Live on BSC testnet (chain 97).</b> VeilPay contract <span class='mono'>" +
      esc(cfg.VEILPAY_ADDRESS) + "</span> · cUSDC <span class='mono'>" + esc(cfg.CUSDC_ADDRESS) + "</span>. " +
      "Connect your wallet — your role (employer / employee / auditor / public) is read from the contract.";
    var roleSelect = document.querySelector(".role-select");
    if (roleSelect) roleSelect.style.display = "none"; // live role comes from the wallet, not a picker
    $("walletStatus").textContent = "Live mode — reading chain 97. Connect a wallet to act.";
  } else {
    banner.innerHTML = "<b>Demo mode — VeilPay contract not deployed yet.</b> " +
      "This e-wallet runs the full top-up / send / payroll / ACL flow locally with demo data, mirroring the contract rules. " +
      "Token config is already the official cUSDC on BSC testnet (chain 97): <span class='mono'>" +
      esc(cfg.CUSDC_ADDRESS) + "</span>. No real funds move here.";
  }
  $("configList").innerHTML = [
    ["Network", cfg.CHAIN_NAME + " · chain " + cfg.CHAIN_ID],
    ["cUSDCMock (official, decimals " + cfg.DECIMALS + ")", cfg.CUSDC_ADDRESS],
    ["Underlying USDCMock (shield ⇄ unshield)", cfg.UNDERLYING_ADDRESS],
    ["Confidential token registry", cfg.TOKEN_REGISTRY],
    ["ACL", cfg.ACL_ADDRESS],
    ["FHEVMExecutor", cfg.EXECUTOR_ADDRESS],
    ["InputVerifier", cfg.INPUT_VERIFIER_ADDRESS],
    ["KMSVerifier", cfg.KMS_ADDRESS],
    ["VeilPay contract", live ? cfg.VEILPAY_ADDRESS : "Not deployed yet (zero address in config.js)"],
    ["RPC", cfg.RPC_URL],
    ["Explorer", cfg.EXPLORER_URL],
    ["Zama relayer (testnet, no API key)", cfg.RELAYER_URL]
  ].map(function (r) {
    return "<li><div class='who'>" + esc(r[0]) + "</div><div class='sub mono'>" + esc(r[1]) + "</div></li>";
  }).join("");

  // Runtime verification (read-only JSON-RPC, no wallet): the addresses
  // above are checked against chain 97 on every page load — cUSDC
  // underlying()/decimals()/symbol(), registry mapping in both directions,
  // and code presence at ACL/executor/inputVerifier/KMS/registry.
  (function verifyOfficial() {
    var el = $("officialVerify");
    if (!el || !window.fetch) return;
    var seq = 0;
    function rpc(method, params) {
      return fetch(cfg.RPC_URL, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++seq, method: method, params: params }) })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (j.error) throw new Error(j.error.message || "RPC error"); return j.result; });
    }
    function call(to, data) { return rpc("eth_call", [{ to: to, data: data }, "latest"]); }
    function addrArg(a) { return a.toLowerCase().replace(/^0x/, "").padStart(64, "0"); }
    function wordAddr(hex, i) { return "0x" + hex.slice(2 + i * 64 + 24, 2 + (i + 1) * 64); }
    function wordBool(hex, i) { return BigInt("0x" + hex.slice(2 + i * 64, 2 + (i + 1) * 64)) !== 0n; }
    function wordStr(hex) {
      var len = Number(BigInt("0x" + hex.slice(66, 130)));
      var bytes = hex.slice(130, 130 + len * 2), out = "";
      for (var i = 0; i < bytes.length; i += 2) out += String.fromCharCode(parseInt(bytes.substr(i, 2), 16));
      return out;
    }
    var SEL = { underlying: "0x6f307dc3", decimals: "0x313ce567", symbol: "0x95d89b41",
      getConfidential: "0xdd5ab629", getToken: "0xb8d7b669" };
    Promise.all([
      rpc("eth_chainId", []),
      call(cfg.CUSDC_ADDRESS, SEL.underlying),
      call(cfg.CUSDC_ADDRESS, SEL.decimals),
      call(cfg.CUSDC_ADDRESS, SEL.symbol),
      call(cfg.UNDERLYING_ADDRESS, SEL.decimals),
      call(cfg.UNDERLYING_ADDRESS, SEL.symbol),
      call(cfg.TOKEN_REGISTRY, SEL.getConfidential + addrArg(cfg.UNDERLYING_ADDRESS)),
      call(cfg.TOKEN_REGISTRY, SEL.getToken + addrArg(cfg.CUSDC_ADDRESS)),
      rpc("eth_getCode", [cfg.ACL_ADDRESS, "latest"]),
      rpc("eth_getCode", [cfg.EXECUTOR_ADDRESS, "latest"]),
      rpc("eth_getCode", [cfg.INPUT_VERIFIER_ADDRESS, "latest"]),
      rpc("eth_getCode", [cfg.KMS_ADDRESS, "latest"]),
      rpc("eth_getCode", [cfg.TOKEN_REGISTRY, "latest"])
    ]).then(function (r) {
      var checks = [
        ["chain 97", parseInt(r[0], 16) === cfg.CHAIN_ID],
        ["cUSDC.underlying() = USDCMock", wordAddr(r[1], 0).toLowerCase() === cfg.UNDERLYING_ADDRESS.toLowerCase()],
        ["cUSDC decimals " + cfg.DECIMALS, Number(BigInt(r[2])) === cfg.DECIMALS],
        ["cUSDC symbol " + wordStr(r[3]), wordStr(r[3]) === "cUSDCMock"],
        ["underlying decimals " + cfg.DECIMALS, Number(BigInt(r[4])) === cfg.DECIMALS],
        ["underlying symbol " + wordStr(r[5]), wordStr(r[5]) === cfg.UNDERLYING_SYMBOL],
        ["registry underlying→cUSDC", wordBool(r[6], 0) && wordAddr(r[6], 1).toLowerCase() === cfg.CUSDC_ADDRESS.toLowerCase()],
        ["registry cUSDC→underlying", wordBool(r[7], 0) && wordAddr(r[7], 1).toLowerCase() === cfg.UNDERLYING_ADDRESS.toLowerCase()],
        ["code at ACL/executor/inputVerifier/KMS/registry",
          r.slice(8).every(function (c) { return c && c !== "0x"; })]
      ];
      var failed = checks.filter(function (c) { return !c[1]; });
      el.textContent = (failed.length ? "⚠ Runtime check FAILED: " + failed.map(function (c) { return c[0]; }).join(", ")
        : "✓ Verified on-chain just now (read-only RPC): " + checks.map(function (c) { return c[0]; }).join(" · ") + ".");
    }).catch(function (e) {
      el.textContent = "Runtime verification unavailable (RPC unreachable from this browser): " + (e.message || e) +
        " — addresses above are from the official Zama docs / SDK preset; see docs/SOURCES.md.";
    });
  })();

  var TITLES = { home: "Home", transfer: "Top up & Send", payroll: "Payroll",
    employees: "Employees", history: "History", roles: "Roles & ACL" };
  function go(view) {
    document.querySelectorAll(".view").forEach(function (v) { v.classList.remove("active"); });
    $("view-" + view).classList.add("active");
    document.querySelectorAll("[data-view]").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.view === view);
    });
    $("viewTitle").textContent = TITLES[view] || "VeilPay";
    window.scrollTo({ top: 0 });
  }
  document.querySelectorAll("[data-view]").forEach(function (btn) {
    btn.onclick = function () { go(btn.dataset.view); };
  });
  document.querySelectorAll("[data-goto]").forEach(function (btn) {
    btn.onclick = function () { go(btn.dataset.goto); };
  });
  document.querySelectorAll("[data-fund]").forEach(function (btn) {
    btn.onclick = function () { $("fundAmount").value = btn.dataset.fund; };
  });

  if (live) {
    // Hand over to the real on-chain implementation (src/live.js bundle).
    var script = document.createElement("script");
    script.type = "module";
    script.src = "live.js";
    script.onerror = function () {
      log("Failed to load live.js — rebuild with: npm run build:frontend");
    };
    document.body.appendChild(script);
    return;
  }

  // ================= demo mode (zero address only) =================
  var fmt = function (n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); };

  var KEY = "veilpay-wallet-v4"; // v4: + demo wallet shield/unshield balances
  function seed() {
    var now = Date.now();
    return {
      vault: 75000, totalPaid: 9000, runs: 1, walletCusdc: 5000, walletUsdc: 0,
      employees: [
        { name: "Sari (demo)", address: "0x1111111111111111111111111111111111111111", salary: 3200, balance: 3200, payments: 1 },
        { name: "Bima (demo)", address: "0x2222222222222222222222222222222222222222", salary: 2800, balance: 2800, payments: 1 },
        { name: "Rani (demo)", address: "0x3333333333333333333333333333333333333333", salary: 3000, balance: 3000, payments: 1 }
      ],
      history: [
        { type: "payroll", label: "Payroll run #1 · 3 employees", amount: 9000, at: now - 86400000 },
        { type: "topup", label: "Top up vault (shield USDC → cUSDC)", amount: 84000, at: now - 90000000 }
      ]
    };
  }
  var state;
  try { state = JSON.parse(localStorage.getItem(KEY) || "null") || seed(); }
  catch (e) { state = seed(); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  save();

  // ---------- role / ACL (mirrors VeilPay.sol) ----------
  var role = "employer";
  var showBalance = false, revealedMine = false, revealedTotal = false, revealedSalaries = false;
  var ROLE_INFO = {
    employer: ["Employer", "Tops up, sets salaries, pays. Decrypts every salary they set, the vault balance and the total. Cannot decrypt employee balances."],
    employee: ["Employee", "Can decrypt only your own salary & balance."],
    auditor: ["Auditor", "Can decrypt only the aggregate total paid."],
    public: ["Public", "Sees events and addresses. Every amount is ciphertext."]
  };
  function canDecryptBalance() { return role !== "public"; }
  function balanceForRole() {
    if (role === "employer") return { label: "Vault balance · cUSDC", value: state.vault,
      hint: "Employer ACL decrypts the vault, every salary set, and the total. Employee balances stay sealed." };
    if (role === "employee") { var me = state.employees[0];
      return { label: "My balance · cUSDC", value: me ? me.balance : 0,
        hint: "Only you can decrypt this. Colleagues and the employer see ciphertext." }; }
    if (role === "auditor") return { label: "Total payroll paid · cUSDC", value: state.totalPaid,
      hint: "Aggregate only. Individual salaries stay sealed." };
    return { label: "Vault balance · cUSDC", value: null,
      hint: "Public view: amounts are ciphertext. No ACL, no decryption." };
  }
  function txAmountVisible(tx) {
    if (role === "public" || role === "auditor") return false; // auditor: aggregate only, never per-tx
    if (role === "employer") return true; // employer set/funded these amounts; salary+total ACL
    if (role === "employee") return revealedMine && tx.mine === true;
    return false;
  }
  function salaryVisible(idx) {
    if (role === "employer") return revealedSalaries; // employer ACL: salaries they set
    if (role === "employee") return idx === 0 && revealedMine; // own only
    return false; // auditor / public: never individual salaries
  }

  // ---------- rendering ----------
  function txItem(tx) {
    var d = new Date(tx.at);
    var visible = txAmountVisible(tx);
    var sign = tx.type === "topup" || tx.type === "unshield" ? "+" : "−";
    return "<li><div><div class='who'>" + esc(tx.label) + "</div>" +
      "<div class='sub'>" + d.toLocaleString() + " · amount encrypted on-chain</div></div>" +
      "<div class='amt'>" + (visible ? sign + fmt(tx.amount) : MASK) +
      "<small>cUSDC</small></div></li>";
  }
  function employeeItem(e, idx, withPay) {
    var mine = idx === 0;
    var salVisible = salaryVisible(idx);
    // Balance ACL is the employee's alone — the employer never sees it.
    var balVisible = role === "employee" && mine && revealedMine;
    return "<li><div class='row'><span class='avatar'>" + esc((e.name || "?").charAt(0).toUpperCase()) + "</span>" +
      "<div><div class='who'>" + esc(e.name || "Employee") + (mine ? " · you (demo)" : "") + "</div>" +
      "<div class='sub'>" + esc(short(e.address)) + " · paid " + e.payments + "×</div></div></div>" +
      "<div class='row'><div class='amt'>Salary " + (salVisible ? fmt(e.salary) : MASK) +
      "<small>Balance " + (balVisible ? fmt(e.balance) : MASK) + " cUSDC</small></div>" +
      (withPay ? "<button class='btn small' data-pay='" + idx + "'" +
        (role === "employer" ? "" : " disabled") + ">Pay</button>" : "") +
      "</div></li>";
  }
  function render() {
    var b = balanceForRole();
    $("balanceLabel").textContent = b.label;
    $("balanceHint").textContent = b.hint;
    $("balanceValue").textContent = (showBalance && canDecryptBalance() && b.value !== null) ? fmt(b.value) : MASK;
    $("eyeBtn").textContent = showBalance ? "🙈" : "👁";
    $("statEmployees").textContent = state.employees.length;
    $("statRuns").textContent = state.runs;
    var totalVisible = (role === "employer" || role === "auditor") && revealedTotal;
    $("statTotal").textContent = totalVisible ? fmt(state.totalPaid) : MASK;
    $("statRole").textContent = ROLE_INFO[role][0];
    $("statRoleHint").textContent = ROLE_INFO[role][1];
    $("recentList").innerHTML = state.history.slice(0, 4).map(txItem).join("") ||
      "<li><div class='sub'>No activity yet.</div></li>";
    $("historyList").innerHTML = state.history.map(txItem).join("") ||
      "<li><div class='sub'>No activity yet.</div></li>";
    $("employeeList").innerHTML = state.employees.map(function (e, i) { return employeeItem(e, i, true); }).join("") ||
      "<li><div class='sub'>No employees yet — add one in Payroll.</div></li>";
    $("payrollList").innerHTML = state.employees.map(function (e, i) { return employeeItem(e, i, true); }).join("");
    $("empHint").textContent =
      role === "employer" ? "You set these salaries, so your ACL can decrypt them (Decrypt salaries). Employee balances stay " + MASK + " — even for you." :
      role === "employee" ? "You can decrypt only your own row (Decrypt salaries / Roles & ACL). Every colleague stays " + MASK + "." :
      role === "auditor" ? "Aggregate only: individual salaries are never decryptable by the auditor." :
      "Public view: every salary and balance is ciphertext.";
    var me = state.employees[0];
    $("mySalary").textContent = (role === "employee" && revealedMine && me) ? fmt(me.salary) : MASK;
    $("myBalance").textContent = (role === "employee" && revealedMine && me) ? fmt(me.balance) : MASK;
    $("totalPaid").textContent = totalVisible ? fmt(state.totalPaid) : MASK;
    var employerOnly = role !== "employer";
    ["fundBtn", "sendBtn", "setSalaryBtn", "runPayrollBtn", "resetBtn"].forEach(function (id) {
      $(id).disabled = employerOnly;
    });
    $("revealBtn").disabled = role !== "employee";
    $("unshieldBtn").disabled = !(role === "employer" || role === "employee");
    $("unshieldHint").textContent = "Demo wallet: " + fmt(state.walletCusdc || 0) + " cUSDC confidential · " + fmt(state.walletUsdc || 0) + " USDCMock public. Live mode unshields the connected holder wallet (unwrap + finalize).";
    $("auditBtn").disabled = !(role === "auditor" || role === "employer");
    $("decryptSalariesBtn").disabled = !(role === "employer" || role === "employee");
    document.querySelectorAll("[data-pay]").forEach(function (btn) {
      btn.onclick = function () { payOne(Number(btn.dataset.pay)); };
    });
  }

  // ---------- role switch ----------
  $("roleSelect").onchange = function () {
    role = this.value;
    showBalance = false; revealedMine = false; revealedTotal = false; revealedSalaries = false;
    render();
    log("Viewing as " + ROLE_INFO[role][0] + ". " + ROLE_INFO[role][1]);
  };
  $("eyeBtn").onclick = function () {
    if (!canDecryptBalance()) { log("Public has no ACL — this balance stays " + MASK + "."); return; }
    showBalance = !showBalance;
    if (showBalance && role === "auditor") revealedTotal = true;
    if (showBalance && role === "employee") revealedMine = true;
    render();
    log(showBalance ? "Decrypted for your role only." : "Balance masked again.");
  };
  $("decryptSalariesBtn").onclick = function () {
    if (role === "employer") {
      revealedSalaries = true; render();
      log("Salaries decrypted with employer ACL (you set them). Employee balances stay sealed.");
    } else if (role === "employee") {
      revealedMine = true; showBalance = true; render();
      log("Your salary decrypted. Colleagues stay " + MASK + ".");
    } else {
      log("ACL: " + ROLE_INFO[role][0] + " cannot decrypt individual salaries.");
    }
  };

  // ---------- wallet (demo: connect only, no chain writes) ----------
  $("connectBtn").onclick = async function () {
    if (!window.ethereum) { log("No wallet found in this browser — demo mode still works fully."); return; }
    try {
      var accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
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
      $("walletStatus").textContent = "Connected " + short(accounts[0]) + " on " + cfg.CHAIN_NAME +
        " · contract not deployed yet — demo mode";
      log("Wallet connected on chain 97 (demo mode — no funds move).");
    } catch (e) { log("Wallet connection rejected or chain switch failed."); }
  };

  // ---------- demo actions ----------
  function guardEmployer() {
    if (role !== "employer") { log("ACL: only the Employer role can do this. Switch “View as” to Employer."); return false; }
    return true;
  }
  $("fundBtn").onclick = function () {
    if (!guardEmployer()) return;
    var amt = Number($("fundAmount").value);
    if (!(amt > 0)) { log("Enter an amount to top up."); return; }
    state.vault += amt;
    state.history.unshift({ type: "topup", label: "Top up vault (shield USDC → cUSDC)", amount: amt, at: Date.now() });
    save(); render();
    log("Vault topped up with " + fmt(amt) + " cUSDC (demo). On-chain the amount is encrypted; only the employer can decrypt the vault balance.");
  };
  $("sendBtn").onclick = function () {
    if (!guardEmployer()) return;
    var addr = $("sendAddress").value.trim();
    var amt = Number($("sendAmount").value);
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr) || !(amt > 0)) { log("Enter a valid recipient address and amount."); return; }
    if (state.vault < amt) { log("Vault balance too low — confidential transfer moves 0 (ERC-7984 semantics)."); return; }
    state.vault -= amt;
    var emp = state.employees.find(function (e) { return e.address.toLowerCase() === addr.toLowerCase(); });
    if (emp) emp.balance += amt;
    state.history.unshift({ type: "send", label: "Send cUSDC → " + short(addr), amount: amt, at: Date.now(),
      mine: !!(emp && state.employees[0] === emp) });
    save(); render();
    log("Sent " + fmt(amt) + " cUSDC confidentially to " + short(addr) + " (demo).");
  };
  $("setSalaryBtn").onclick = function () {
    if (!guardEmployer()) return;
    var addr = $("empAddress").value.trim();
    var salary = Number($("empSalary").value);
    var name = $("empName").value.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr) || !(salary > 0)) {
      log("Enter a valid employee address and salary."); return;
    }
    var emp = state.employees.find(function (e) { return e.address.toLowerCase() === addr.toLowerCase(); });
    if (emp) { emp.salary = salary; if (name) emp.name = name; }
    else state.employees.push({ name: name || "Employee", address: addr, salary: salary, balance: 0, payments: 0 });
    state.history.unshift({ type: "salary", label: "Encrypted salary set · " + short(addr), amount: salary, at: Date.now() });
    save(); render();
    log("Encrypted salary set for " + short(addr) + ". Only you (employer) and that employee can decrypt it; everyone else sees " + MASK + ".");
  };
  function payOne(idx) {
    if (!guardEmployer()) return false;
    var e = state.employees[idx];
    if (!e) return false;
    if (state.vault < e.salary) {
      log("Vault too low for " + e.name + " — payment moves 0 (ERC-7984 semantics).");
      return false;
    }
    state.vault -= e.salary;
    e.balance += e.salary;
    e.payments += 1;
    state.totalPaid += e.salary;
    state.history.unshift({ type: "payroll", label: "Salary paid · " + e.name, amount: e.salary,
      at: Date.now(), mine: idx === 0 });
    save(); render();
    log("Salary paid to " + e.name + " (amount encrypted).");
    return true;
  }
  $("runPayrollBtn").onclick = function () {
    if (!guardEmployer()) return;
    if (!state.employees.length) { log("No employees yet — set a salary first."); return; }
    var paid = 0, total = 0;
    state.employees.forEach(function (e) {
      if (state.vault >= e.salary) {
        state.vault -= e.salary; e.balance += e.salary; e.payments += 1;
        state.totalPaid += e.salary; paid += 1; total += e.salary;
      }
    });
    state.runs += 1;
    state.history.unshift({ type: "payroll",
      label: "Payroll run #" + state.runs + " · " + paid + "/" + state.employees.length + " employees",
      amount: total, at: Date.now(), mine: paid > 0 });
    save(); render();
    log("Payroll run #" + state.runs + " complete: " + paid + " paid. Amounts stayed encrypted.");
  };
  $("unshieldBtn").onclick = function () {
    if (!(role === "employer" || role === "employee")) {
      log("Only the cUSDC holder can unshield their own balance. Switch “View as” to Employer or Employee (demo)."); return;
    }
    var amt = Number($("unshieldAmount").value);
    if (!(amt > 0)) { log("Enter an amount to unshield."); return; }
    if ((state.walletCusdc || 0) < amt) { log("Demo wallet cUSDC balance too low to unshield that amount."); return; }
    state.walletCusdc -= amt; state.walletUsdc = (state.walletUsdc || 0) + amt;
    state.history.unshift({ type: "unshield", label: "Unshield cUSDC → USDCMock (public boundary)", amount: amt, at: Date.now() });
    save(); render();
    log("Unshielded " + fmt(amt) + " cUSDC → USDCMock in your wallet (demo). On-chain this is unwrap + finalize; the amount becomes public at unshield.");
  };
  $("resetBtn").onclick = function () {
    if (!guardEmployer()) return;
    state = seed(); showBalance = false; revealedMine = false; revealedTotal = false; revealedSalaries = false;
    save(); render(); log("Demo data reset.");
  };
  $("revealBtn").onclick = function () {
    if (role !== "employee") { log("ACL: personal salary/balance decryption is the employee's own. Employer: use “Decrypt salaries” for salaries you set."); return; }
    if (!state.employees.length) { log("No employee yet — employer must set a salary first."); return; }
    revealedMine = true; showBalance = true; render();
    log("Decrypted with your key only. Colleagues and the employer cannot see your balance.");
  };
  $("auditBtn").onclick = function () {
    if (!(role === "auditor" || role === "employer")) {
      log("ACL: only Auditor (or Employer) can decrypt the aggregate total."); return;
    }
    revealedTotal = true; if (role === "auditor") showBalance = true; render();
    log(role === "auditor"
      ? "Aggregate decrypted. Individual salaries remain sealed from the auditor."
      : "Aggregate decrypted with employer ACL.");
  };

  render();
})();
