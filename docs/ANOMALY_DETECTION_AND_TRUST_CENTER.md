# TraceChain: Product Journey Anomaly Detection & Explainable Trust Center

**Module Title:** Autonomous Cyber-Physical Journey Auditing & Trust Stratification  
**Applicability:** Hyperledger Fabric Supply-Chain Provenance Architecture  
**Release:** TraceChain v1.1-Enterprise  

---

## 1. Executive Summary & Problem Formulation

In conventional blockchain supply-chain implementations, distributed ledgers guarantee **passive data immutability**—meaning data committed to the ledger cannot be retroactively altered or deleted. However, passive immutability alone fails to address critical supply chain vulnerabilities:

1. **Blind Blockchain Dilemma:** A blockchain ledger verifies that transactions are properly signed, but cannot determine whether the real-world physical journey conformed to expected logistical norms or experienced unauthorized intermediate delays.
2. **Binary Verification Limitation:** Standard verification produces binary outcomes (`AUTHENTIC` vs `TAMPERED`). In real-world enterprise supply chains, products may have intact cryptographic signatures but exhibit operational red flags (e.g., excessive dwell times in transit, out-of-order custody handoffs, or automated rapid transitions).

The **Product Journey Anomaly Detection & Explainable Trust Center** introduces a non-invasive, autonomous auditing engine that analyzes on-chain Hyperledger Fabric transaction history to compute a deterministic **Multi-Factor Trust Index ($0 \le S \le 100$)** and detect behavioral journey anomalies.

---

## 2. Multi-Factor Trust Scoring Formula

The TraceChain Trust Index is computed as a weighted linear combination of four independent supply chain factors:

$$S = S_{\text{crypto}} + S_{\text{sequence}} + S_{\text{temporal}} + S_{\text{identity}}$$

$$\text{Final Trust Index} = \max\Big(0, \min\big(100, \text{round}(S)\big)\Big)$$

### Component Weights & Factor Breakdown (Total: 100 Points)

| Factor | Notation | Max Points | Evaluation Scope |
| :--- | :---: | :---: | :--- |
| **Cryptographic Authenticity** | $S_{\text{crypto}}$ | **40** | Validates SHA-256 canonical data integrity and ECDSA secp256r1 signature verification against trusted Fabric X.509 MSP certificates. |
| **Custody Sequence Compliance** | $S_{\text{sequence}}$ | **30** | Audits state transitions against authorized state-machine progression (`REGISTERED` $\rightarrow$ `IN_TRANSIT` $\rightarrow$ `RETAILER` $\rightarrow$ `CONSUMER`). |
| **Temporal & Dwell Normalcy** | $S_{\text{temporal}}$ | **20** | Verifies chronological monotonicity ($t_{i+1} \ge t_i$), checks stage dwell times against upper bounds, and flags rapid transitions ($< T_{\text{min}}$). |
| **Identity & Authority Verification** | $S_{\text{identity}}$ | **10** | Verifies that endorsing identities match authorized organization roles (`Org1MSP` for Manufacturer, `Org2MSP` for Logistics/Retail). |

---

## 3. The 5 Algorithmic Journey Anomaly Rules

### Rule 1: Custody-Stage Progression Compliance (`RULE_SEQUENCE`)
- **Expected Sequence:** `REGISTERED` (Manufacturer) $\rightarrow$ `IN_TRANSIT_TO_DISTRIBUTOR` (Distributor) $\rightarrow$ `DELIVERED_TO_RETAILER` (Retailer) $\rightarrow$ `SOLD_TO_CONSUMER` (Consumer).
- **Anomalies Detected:**
  - `ANOMALY_SKIPPED_STAGE` (Severity: `HIGH`): Product bypassed one or more mandatory checkpoints (e.g., Manufacturer dispatched directly to Retailer without Distributor logging).
  - `ANOMALY_REVERSE_TRANSITION` (Severity: `CRITICAL`): Product regressed backwards in the state machine.
  - `ANOMALY_INVALID_GENESIS_STAGE` (Severity: `HIGH`): Product journey commenced at a non-origin stage.
  - `ANOMALY_UNKNOWN_STATUS` (Severity: `HIGH`): Unrecognized state outside the smart contract specification.

### Rule 2: Excessive Stage Dwell Time (`RULE_EXCESSIVE_DWELL`)
- **Evaluation:** Evaluates time elapsed $\Delta t$ at each intermediate custody stage against configurable upper thresholds.
- **Configurable Demonstration Defaults:**
  - `REGISTERED` (Warehouse holding): $\le 168\text{ hours}$ (7 days)
  - `IN_TRANSIT_TO_DISTRIBUTOR` (Logistics window): $\le 72\text{ hours}$ (3 days)
  - `DELIVERED_TO_RETAILER` (Retail shelf dwell): $\le 336\text{ hours}$ (14 days)
- **Anomaly Detected:** `ANOMALY_EXCESSIVE_DWELL_TIME` (Severity: `MEDIUM`): Product held longer than expected, signaling potential distribution bottlenecks, product expiration risk, or diversion.

### Rule 3: Rapid Transition Analysis (`RULE_RAPID_TRANSITION`)
- **Evaluation:** Calculates interval between distinct consecutive custody transfers: $\Delta t = t_{i} - t_{i-1}$.
- **Threshold:** Default $T_{\text{min}} = 10\text{ seconds}$.
- **Anomaly Detected:** `ANOMALY_RAPID_TRANSITION` (Severity: `LOW`): Custody transferred faster than physically realistic transit times, indicating batch-scripted handoffs or paper-only processing without physical movement.

### Rule 4: Timestamp Monotonicity & Ledger Integrity (`RULE_TEMPORAL_INTEGRITY`)
- **Evaluation:** Validates chronological strict order: $t_{i} \ge t_{i-1}$.
- **Anomalies Detected:**
  - `ANOMALY_NON_MONOTONIC_TIME` (Severity: `CRITICAL`): Subsequent event has an earlier timestamp than the preceding event (indicates backdated transaction or clock manipulation).
  - `ANOMALY_MALFORMED_TIMESTAMP` (Severity: `HIGH`): Unparseable, corrupted, or future-dated timestamp.

### Rule 5: Identity & Multi-MSP Alignment (`RULE_MSP_ALIGNMENT`)
- **Evaluation:** Cross-references the acting identity's MSP against the authorized organization for that supply-chain tier.
- **Anomaly Detected:** `ANOMALY_MSP_MISMATCH` (Severity: `HIGH`): Stage endorsed by an unauthorized MSP (e.g., `Org2MSP` attempting product genesis registration).

---

## 4. Risk Stratification Matrix

| Trust Score Range | Risk Category | User-Facing Risk Label | Operational Interpretation |
| :---: | :---: | :---: | :--- |
| **85 – 100** | `LOW_RISK` | **Verified Low Risk** | Cryptographic proofs verified; all 5 journey anomaly checks normal. |
| **65 – 84** | `MODERATE_RISK` | **Moderate Risk Notice** | Cryptographic proofs valid, but minor operational timing or dwell anomaly flagged. |
| **40 – 64** | `ELEVATED_RISK` | **Elevated Risk Alert** | Skipped intermediate custody checkpoint or unsigned legacy asset. |
| **0 – 39** | `CRITICAL_RISK` | **Critical Integrity Risk** | SHA-256 data tampering, invalid digital signature, or reversed lifecycle handoff. |
| **N/A** | `INSUFFICIENT_EVIDENCE` | **Insufficient Evidence** | Product does not exist on ledger or transaction history is empty. |

---

## 5. Non-Invasive Architectural Integration

The Anomaly Detection and Trust Center is designed to be **100% non-invasive**:
- **Zero Chaincode Changes:** Uses the immutable transaction stream already returned by Fabric's `getProductHistory` (`ctx.stub.getHistoryForKey()`).
- **Zero Network Teardown:** Operates directly over existing world-state records and transaction histories.
- **Dual API Integration:**
  - `/api/products/:productId/tracking` (Authenticated enterprise inspection)
  - `/api/public/products/:productId/tracking` & `/verify` (Sanitized public consumer inspection)

---

## 6. Offline Automated Unit Testing

TraceChain provides comprehensive automated unit tests utilizing Node.js's native test runner (`node:test` + `node:assert/strict`). The suite executes completely offline without Docker or live Fabric peers.

### Test Execution Command
```bash
npm run test:unit --prefix backend
```

### Coverage Scope
- **Canonical Serialization & Cryptographic Verification:** Canonical string determinism, whitespace normalization, SHA-256 digest sensitivity, and mock ECDSA verification.
- **Anomaly Engine Rule Verification:** Normal journey evaluation, skipped-stage detection, reverse-transition detection, excessive dwell-time alert, rapid transition detection, and non-monotonic time detection.
- **Public Response Sanitization:** Confirms zero private keys, raw signatures, certificates, or filesystem paths leak into public responses.
- **Timestamp Robustness:** Protobuf `{ seconds, nanos }` conversion without `NaN`.

---

## 7. Limitations & Academic Disclaimers

> [!IMPORTANT]
> **Heuristic Indicator Notice:**  
> The TraceChain Trust Score is a deterministic, rule-based algorithmic indicator derived from on-chain Hyperledger Fabric transaction history and cryptographic proofs. Because the application does not currently integrate real-time physical IoT GPS or environmental sensors, the score does **not** constitute absolute proof of physical authenticity or conclusive proof of physical fraud. Thresholds are configurable demonstration settings.
