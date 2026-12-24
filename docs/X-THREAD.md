# X thread draft — VeilPay (DO NOT POST without Crisye approval)

Fill the three links after BSC testnet deployment + demo publish, then
post as one thread. Tag @zama @BNBCHAIN, hashtag #ZamaDeveloperProgram
(as encouraged in the official Season 6 post). Each post ≤ 280 chars.

1/ A company cannot pay salaries that everyone can read. 🧵
Introducing VeilPay — confidential payroll on BNB Chain, built with the
Zama Protocol for Season 6. Salaries stay encrypted on-chain.
@zama @BNBCHAIN #ZamaDeveloperProgram

2/ The employer funds a vault with confidential cUSDC (ERC-7984), sets each
salary as an encrypted euint64, and runs batch payroll with confidential
transfers. Events carry no amounts.

3/ Employees decrypt only their own salary and balance. Colleagues and the
public see ciphertext handles — never numbers. Our tests prove the
rejections, not just the happy path.

4/ An auditor role decrypts only the aggregate total paid, never individual
salaries. Compliance without exposure.

5/ Underfunded payments silently move 0 (ERC-7984 semantics), so nobody can
probe the vault balance through reverts. The encrypted total only counts
what actually moved.

6/ VeilPay ships as a web demo + Android app, same ACL rules everywhere.
Confidentiality is not a feature here — without it, payroll on-chain
cannot exist. Built by alifuru.

7/ Try it: [DEMO_URL]
Code: [REPO_URL]
3-min demo: [VIDEO_URL]
Contract (BSC testnet): [BSCSCAN_URL]
