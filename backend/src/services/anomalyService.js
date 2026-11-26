/*
 * Product Journey Anomaly Detection & Trust Scoring Service
 *
 * Provides deterministic, rule-based auditing of Hyperledger Fabric product history.
 * Evaluates:
 * 1. Cryptographic Authenticity Proofs (SHA-256 + ECDSA secp256r1)
 * 2. Custody-Stage Progression Compliance (expected vs observed supply-chain transitions)
 * 3. Temporal Dwell Time & Rapid Transition Analysis
 * 4. Timestamp Monotonicity & Ledger History Integrity
 * 5. Multi-MSP Role & Authority Alignment
 *
 * IMPORTANT ACADEMIC / PRODUCTION NOTICE:
 * All evaluations are deterministic heuristic audits based strictly on on-chain Fabric
 * transaction history. Without physical IoT sensor feeds or GPS telemetry, this engine
 * does not claim physical location or conclusive proof of physical fraud/counterfeiting.
 */

'use strict';

// Default configuration with conservative demonstration thresholds
const DEFAULT_CONFIG = {
    weights: {
        crypto: 40,      // Max points for SHA-256 integrity and ECDSA signature
        sequence: 30,    // Max points for expected lifecycle sequence compliance
        temporal: 20,    // Max points for timing, dwell-time, and monotonicity
        identity: 10,    // Max points for verified MSP authorization
    },
    maxDwellHours: {
        REGISTERED: 168,                  // 7 days warehouse storage before transit
        IN_TRANSIT_TO_DISTRIBUTOR: 72,    // 3 days transit window
        DELIVERED_TO_RETAILER: 336,       // 14 days retail shelf dwell
    },
    minTransitSeconds: 10,                // Transitions under 10s flag potential automated handoffs
    expectedSequence: [
        'REGISTERED',
        'IN_TRANSIT_TO_DISTRIBUTOR',
        'DELIVERED_TO_RETAILER',
        'SOLD_TO_CONSUMER',
    ],
    expectedCustodians: {
        REGISTERED: { role: 'Manufacturer', mspId: 'Org1MSP', owner: 'ManufacturerOrg' },
        IN_TRANSIT_TO_DISTRIBUTOR: { role: 'Distributor', mspId: 'Org2MSP', owner: 'DistributorOrg' },
        DELIVERED_TO_RETAILER: { role: 'Retailer', mspId: 'Org2MSP', owner: 'RetailerOrg' },
        SOLD_TO_CONSUMER: { role: 'Consumer', mspId: null, owner: 'Consumer' },
    },
    authorizedSubmitters: {
        REGISTERED: ['Org1MSP'],
        IN_TRANSIT_TO_DISTRIBUTOR: ['Org1MSP'],
        DELIVERED_TO_RETAILER: ['Org2MSP'],
        SOLD_TO_CONSUMER: ['Org2MSP'],
    },
};

/**
 * Loads configuration with environment overrides if present.
 */
function getConfig(customOverrides = {}) {
    let envOverrides = {};
    if (process.env.ANOMALY_CONFIG_JSON) {
        try {
            const parsed = typeof process.env.ANOMALY_CONFIG_JSON === 'string'
                ? JSON.parse(process.env.ANOMALY_CONFIG_JSON)
                : process.env.ANOMALY_CONFIG_JSON;
            if (parsed && typeof parsed === 'object') {
                envOverrides = parsed;
            }
        } catch (e) {
            console.warn('[AnomalyService] Failed to parse ANOMALY_CONFIG_JSON, using defaults.');
        }
    }

    return {
        weights: {
            ...DEFAULT_CONFIG.weights,
            ...(envOverrides.weights || {}),
            ...(customOverrides.weights || {}),
        },
        maxDwellHours: {
            ...DEFAULT_CONFIG.maxDwellHours,
            ...(envOverrides.maxDwellHours || {}),
            ...(customOverrides.maxDwellHours || {}),
        },
        minTransitSeconds: customOverrides.minTransitSeconds !== undefined
            ? customOverrides.minTransitSeconds
            : (envOverrides.minTransitSeconds !== undefined ? envOverrides.minTransitSeconds : DEFAULT_CONFIG.minTransitSeconds),
        expectedSequence: DEFAULT_CONFIG.expectedSequence,
        expectedCustodians: DEFAULT_CONFIG.expectedCustodians,
        authorizedSubmitters: {
            ...DEFAULT_CONFIG.authorizedSubmitters,
            ...(envOverrides.authorizedSubmitters || {}),
            ...(customOverrides.authorizedSubmitters || {}),
        },
    };
}

/**
 * Helper to parse ISO date string to epoch milliseconds.
 */
function parseEpochMs(isoString) {
    if (!isoString) return null;
    const ms = Date.parse(isoString);
    return isNaN(ms) ? null : ms;
}

/**
 * Evaluates the complete product journey and computes the explainable trust score.
 *
 * @param {Object} product - World-state product record from Fabric
 * @param {Array} events - Chronological journey events list
 * @param {Object} authenticity - Cryptographic verification result
 * @param {Object} options - Custom evaluation options and thresholds
 * @returns {Object} Structured trust analysis with explainability vector
 */
function evaluateProductJourney(product, events = [], authenticity = {}, options = {}) {
    const config = getConfig(options);
    const anomalies = [];
    const deductions = [];

    // 1. Handle Insufficient Evidence
    if (!product || !product.productId || !Array.isArray(events) || events.length === 0) {
        return {
            status: 'INSUFFICIENT_EVIDENCE',
            trustScore: null,
            maxScore: 100,
            riskCategory: 'INSUFFICIENT_EVIDENCE',
            riskLabel: 'Insufficient Evidence',
            summary: 'Insufficient blockchain event history available to compute a trust score.',
            breakdown: {
                crypto: { score: 0, max: config.weights.crypto, status: 'UNKNOWN' },
                sequence: { score: 0, max: config.weights.sequence, status: 'UNKNOWN' },
                temporal: { score: 0, max: config.weights.temporal, status: 'UNKNOWN' },
                identity: { score: 0, max: config.weights.identity, status: 'UNKNOWN' },
            },
            anomalies: [],
            deductions: [],
            disclaimer: 'TraceChain Trust Score is a rule-based heuristic indicator. Evaluation was skipped due to missing data.',
            evaluatedAt: new Date().toISOString(),
        };
    }

    // =========================================================================
    // FACTOR 1: Cryptographic Authenticity Proofs (Max: config.weights.crypto)
    // =========================================================================
    let cryptoScore = config.weights.crypto;
    const authStatus = authenticity?.status || 'UNVERIFIED';

    if (authStatus === 'AUTHENTIC') {
        // Full points: SHA-256 hash integrity verified and ECDSA digital signature valid
        cryptoScore = config.weights.crypto;
    } else if (authStatus === 'LEGACY') {
        // Legacy product created prior to digital signature implementation (e.g. P000)
        cryptoScore = Math.round(config.weights.crypto * 0.35); // 14 pts
        deductions.push({
            factor: 'crypto',
            points: config.weights.crypto - cryptoScore,
            reason: 'Legacy product record: Genesis ledger record exists but lacks ECDSA digital signature.',
            severity: 'ELEVATED',
        });
        anomalies.push({
            code: 'ANOMALY_LEGACY_RECORD',
            category: 'CRYPTOGRAPHIC',
            severity: 'ELEVATED',
            title: 'Unsigned Legacy Ledger Record',
            description: 'Product was recorded prior to cryptographic signing feature deployment.',
            evidence: { productId: product.productId },
        });
    } else if (authStatus === 'DATA_TAMPERED') {
        cryptoScore = 0;
        deductions.push({
            factor: 'crypto',
            points: config.weights.crypto,
            reason: 'Data Integrity Breach: Canonical product properties do not match SHA-256 hash.',
            severity: 'CRITICAL',
        });
        anomalies.push({
            code: 'ANOMALY_DATA_TAMPERED',
            category: 'CRYPTOGRAPHIC',
            severity: 'CRITICAL',
            title: 'SHA-256 Data Integrity Mismatch',
            description: 'Canonical string computation does not match the stored blockchain hash digest.',
            evidence: {
                productId: product.productId,
                storedHash: authenticity.storedHash,
                calculatedHash: authenticity.calculatedHash,
            },
        });
    } else if (authStatus === 'SIGNATURE_INVALID') {
        cryptoScore = 0;
        deductions.push({
            factor: 'crypto',
            points: config.weights.crypto,
            reason: 'Digital Signature Failure: ECDSA signature does not verify against Manufacturer X.509 certificate.',
            severity: 'CRITICAL',
        });
        anomalies.push({
            code: 'ANOMALY_SIGNATURE_INVALID',
            category: 'CRYPTOGRAPHIC',
            severity: 'CRITICAL',
            title: 'Invalid ECDSA Digital Signature',
            description: 'The cryptographic digital signature failed verification against trusted MSP credentials.',
            evidence: { productId: product.productId },
        });
    } else {
        cryptoScore = 0;
        deductions.push({
            factor: 'crypto',
            points: config.weights.crypto,
            reason: 'Unverified product cryptographic status.',
            severity: 'HIGH',
        });
    }

    // =========================================================================
    // FACTOR 2: Custody Sequence Progression (Max: config.weights.sequence)
    // =========================================================================
    let sequenceScore = config.weights.sequence;
    const observedStatuses = events.map(e => e.status);
    const expectedSeq = config.expectedSequence;

    // Check Genesis event
    if (observedStatuses[0] !== 'REGISTERED') {
        sequenceScore = Math.max(0, sequenceScore - 15);
        deductions.push({
            factor: 'sequence',
            points: 15,
            reason: `Genesis event status was '${observedStatuses[0]}', expected 'REGISTERED'.`,
            severity: 'HIGH',
        });
        anomalies.push({
            code: 'ANOMALY_INVALID_GENESIS_STAGE',
            category: 'SEQUENCE',
            severity: 'HIGH',
            title: 'Non-Standard Genesis Event',
            description: `Product lifecycle started at stage '${observedStatuses[0]}' instead of 'REGISTERED'.`,
            evidence: { initialStage: observedStatuses[0], txId: events[0]?.transactionId },
        });
    }

    // Check for skipped intermediary stages
    let lastExpectedIndex = 0;
    for (let i = 1; i < observedStatuses.length; i++) {
        const curStatus = observedStatuses[i];
        const curIndex = expectedSeq.indexOf(curStatus);

        if (curIndex === -1) {
            // Unrecognized state in sequence
            sequenceScore = Math.max(0, sequenceScore - 10);
            deductions.push({
                factor: 'sequence',
                points: 10,
                reason: `Unrecognized lifecycle status '${curStatus}' at sequence step ${i + 1}.`,
                severity: 'HIGH',
            });
            anomalies.push({
                code: 'ANOMALY_UNKNOWN_STATUS',
                category: 'SEQUENCE',
                severity: 'HIGH',
                title: 'Unrecognized Lifecycle State',
                description: `Status '${curStatus}' is outside the authorized state-machine specification.`,
                evidence: { step: i + 1, status: curStatus, txId: events[i]?.transactionId },
            });
        } else if (curIndex < lastExpectedIndex) {
            // Backwards transition
            sequenceScore = Math.max(0, sequenceScore - 15);
            deductions.push({
                factor: 'sequence',
                points: 15,
                reason: `Reverse lifecycle transition from '${observedStatuses[i - 1]}' to '${curStatus}'.`,
                severity: 'CRITICAL',
            });
            anomalies.push({
                code: 'ANOMALY_REVERSE_TRANSITION',
                category: 'SEQUENCE',
                severity: 'CRITICAL',
                title: 'Illegal Reverse Transition',
                description: `Product regressed from '${observedStatuses[i - 1]}' to earlier stage '${curStatus}'.`,
                evidence: { previousStage: observedStatuses[i - 1], currentStage: curStatus, txId: events[i]?.transactionId },
            });
        } else if (curIndex > lastExpectedIndex + 1) {
            // Skipped one or more intermediate stages (e.g. REGISTERED -> DELIVERED_TO_RETAILER)
            const skipped = expectedSeq.slice(lastExpectedIndex + 1, curIndex);
            sequenceScore = Math.max(0, sequenceScore - (skipped.length * 10));
            deductions.push({
                factor: 'sequence',
                points: skipped.length * 10,
                reason: `Skipped intermediate custody stage(s): ${skipped.join(', ')}.`,
                severity: 'HIGH',
            });
            anomalies.push({
                code: 'ANOMALY_SKIPPED_STAGE',
                category: 'SEQUENCE',
                severity: 'HIGH',
                title: 'Bypassed Custody Stage(s)',
                description: `Custody transition skipped intermediate verified checkpoints: [${skipped.join(', ')}].`,
                evidence: {
                    fromStage: observedStatuses[i - 1],
                    toStage: curStatus,
                    skippedStages: skipped,
                    txId: events[i]?.transactionId,
                },
            });
            lastExpectedIndex = curIndex;
        } else {
            lastExpectedIndex = curIndex;
        }
    }

    // =========================================================================
    // FACTOR 3: Temporal Dwell Time & Monotonicity (Max: config.weights.temporal)
    // =========================================================================
    let temporalScore = config.weights.temporal;

    for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const tCur = parseEpochMs(ev.timestamp);

        // Check for malformed or missing timestamp
        if (tCur === null) {
            temporalScore = Math.max(0, temporalScore - 10);
            deductions.push({
                factor: 'temporal',
                points: 10,
                reason: `Malformed or unparseable timestamp at event sequence ${ev.sequence}.`,
                severity: 'HIGH',
            });
            anomalies.push({
                code: 'ANOMALY_MALFORMED_TIMESTAMP',
                category: 'TEMPORAL',
                severity: 'HIGH',
                title: 'Malformed Event Timestamp',
                description: `Event at step ${ev.sequence} has an invalid or unparseable timestamp.`,
                evidence: { sequence: ev.sequence, rawTimestamp: ev.timestamp, txId: ev.transactionId },
            });
            continue;
        }

        // Check Monotonicity with previous event (tCur >= tPrev)
        if (i > 0) {
            const tPrev = parseEpochMs(events[i - 1].timestamp);
            if (tPrev !== null) {
                const diffSeconds = (tCur - tPrev) / 1000;

                if (diffSeconds < 0) {
                    // Time traveling / Non-monotonic event
                    temporalScore = Math.max(0, temporalScore - 15);
                    deductions.push({
                        factor: 'temporal',
                        points: 15,
                        reason: `Non-monotonic timestamp: Event ${ev.sequence} is dated prior to event ${events[i - 1].sequence} (${Math.abs(diffSeconds)}s earlier).`,
                        severity: 'CRITICAL',
                    });
                    anomalies.push({
                        code: 'ANOMALY_NON_MONOTONIC_TIME',
                        category: 'TEMPORAL',
                        severity: 'CRITICAL',
                        title: 'Chronological Inconsistency',
                        description: `Blockchain transaction is backdated or chronologically inverted relative to preceding event.`,
                        evidence: {
                            previousTime: events[i - 1].timestamp,
                            currentTime: ev.timestamp,
                            inversionSeconds: Math.abs(diffSeconds),
                            txId: ev.transactionId,
                        },
                    });
                } else if (diffSeconds < config.minTransitSeconds && events[i - 1].status !== ev.status) {
                    // Rapid Transition (< minTransitSeconds between distinct status transitions)
                    temporalScore = Math.max(0, temporalScore - 5);
                    deductions.push({
                        factor: 'temporal',
                        points: 5,
                        reason: `Rapid transition: custody transferred in ${diffSeconds.toFixed(1)}s (below demonstration threshold ${config.minTransitSeconds}s).`,
                        severity: 'LOW',
                    });
                    anomalies.push({
                        code: 'ANOMALY_RAPID_TRANSITION',
                        category: 'TEMPORAL',
                        severity: 'LOW',
                        title: 'Rapid Custody Transition',
                        description: `Custody transition was recorded within ${diffSeconds.toFixed(1)} seconds, indicating an automated script or rapid paperwork handoff.`,
                        evidence: {
                            intervalSeconds: diffSeconds,
                            thresholdSeconds: config.minTransitSeconds,
                            fromStage: events[i - 1].status,
                            toStage: ev.status,
                            txId: ev.transactionId,
                        },
                    });
                }
            }
        }

        // Check Excessive Dwell Time between stages
        const maxAllowedHours = config.maxDwellHours[ev.status];
        if (maxAllowedHours) {
            let dwellSeconds = 0;
            if (i < events.length - 1) {
                // Historical completed stage: dwell time is interval until next transition
                const tNext = parseEpochMs(events[i + 1].timestamp);
                if (tNext && tCur) {
                    dwellSeconds = (tNext - tCur) / 1000;
                }
            } else if (ev.status !== 'SOLD_TO_CONSUMER') {
                // Active intermediate stage: dwell time is interval from event until current evaluation time
                if (tCur) {
                    dwellSeconds = (Date.now() - tCur) / 1000;
                }
            }

            const dwellHours = dwellSeconds / 3600;
            if (dwellHours > maxAllowedHours) {
                const penalty = Math.min(5, Math.ceil((dwellHours - maxAllowedHours) / 24));
                temporalScore = Math.max(0, temporalScore - penalty);
                deductions.push({
                    factor: 'temporal',
                    points: penalty,
                    reason: `Excessive dwell time at stage '${ev.status}': held for ${dwellHours.toFixed(1)}h (exceeds ${maxAllowedHours}h limit).`,
                    severity: 'MEDIUM',
                });
                anomalies.push({
                    code: 'ANOMALY_EXCESSIVE_DWELL_TIME',
                    category: 'TEMPORAL',
                    severity: 'MEDIUM',
                    title: 'Excessive Stage Dwell Time',
                    description: `Product remained at '${ev.status}' for ${dwellHours.toFixed(1)} hours, exceeding the ${maxAllowedHours}-hour configured threshold.`,
                    evidence: {
                        stage: ev.status,
                        dwellHours: Number(dwellHours.toFixed(1)),
                        thresholdHours: maxAllowedHours,
                        txId: ev.transactionId,
                    },
                });
            }
        }
    }

    // =========================================================================
    // FACTOR 4: Identity & Authority Verification (Max: config.weights.identity)
    // =========================================================================
    let identityScore = config.weights.identity;

    events.forEach((ev) => {
        if (!ev.mspId) {
            return;
        }

        const allowedMsps = config.authorizedSubmitters && config.authorizedSubmitters[ev.status]
            ? config.authorizedSubmitters[ev.status]
            : (config.expectedCustodians[ev.status]?.mspId ? [config.expectedCustodians[ev.status].mspId] : null);

        if (allowedMsps && allowedMsps.length > 0 && !allowedMsps.includes(ev.mspId)) {
            identityScore = Math.max(0, identityScore - 5);
            const expectedStr = allowedMsps.join(', ');
            deductions.push({
                factor: 'identity',
                points: 5,
                reason: `MSP Mismatch: Stage '${ev.status}' submitted under MSP '${ev.mspId}', expected ${expectedStr}.`,
                severity: 'HIGH',
            });
            anomalies.push({
                code: 'ANOMALY_MSP_MISMATCH',
                category: 'IDENTITY',
                severity: 'HIGH',
                title: 'MSP Authorization Mismatch',
                description: `Event recorded under MSP '${ev.mspId}' which differs from the authorized submitter MSP (${expectedStr}).`,
                evidence: { stage: ev.status, observedMsp: ev.mspId, expectedMsp: expectedStr, txId: ev.transactionId },
            });
        }
    });

    // =========================================================================
    // SCORE AGGREGATION & RISK STRATIFICATION
    // =========================================================================
    const rawTotal = cryptoScore + sequenceScore + temporalScore + identityScore;
    let finalScore = Math.max(0, Math.min(100, Math.round(rawTotal)));

    let riskCategory = 'LOW_RISK';
    let riskLabel = 'Verified Normal';

    const isCryptoBreach = authStatus === 'DATA_TAMPERED' || authStatus === 'SIGNATURE_INVALID';
    if (isCryptoBreach) {
        // CRITICAL OVERRIDE: Cryptographic failure (tampered data or invalid signature)
        // must force CRITICAL_RISK and cap the trust score at <= 35, regardless of normal sequence, timestamps, or identity.
        finalScore = Math.min(finalScore, 35);
        riskCategory = 'CRITICAL_RISK';
        riskLabel = 'Critical Integrity Risk';

        if (rawTotal > 35) {
            deductions.push({
                factor: 'crypto_override',
                points: Math.round(rawTotal - finalScore),
                reason: `Critical Cryptographic Breach Override: Trust score capped at ${finalScore} due to ${authStatus}. Normal lifecycle progression cannot override cryptographic failure.`,
                severity: 'CRITICAL',
            });
        }
    } else {
        if (finalScore >= 85) {
            riskCategory = 'LOW_RISK';
            riskLabel = 'Verified Low Risk';
        } else if (finalScore >= 65) {
            riskCategory = 'MODERATE_RISK';
            riskLabel = 'Moderate Risk Notice';
        } else if (finalScore >= 40) {
            riskCategory = 'ELEVATED_RISK';
            riskLabel = 'Elevated Risk Alert';
        } else {
            riskCategory = 'CRITICAL_RISK';
            riskLabel = 'Critical Integrity Risk';
        }
    }

    // Summary statement
    let summary = 'All blockchain journey checks and cryptographic proofs are normal.';
    if (isCryptoBreach) {
        const breachType = authStatus === 'DATA_TAMPERED'
            ? 'SHA-256 data tampering detected'
            : 'Invalid ECDSA digital signature detected';
        summary = `CRITICAL INTEGRITY BREACH: ${breachType}. Trust score capped at ${finalScore} (Critical Integrity Risk) despite standard lifecycle progressions.`;
    } else if (anomalies.length > 0) {
        summary = `Detected ${anomalies.length} journey alert(s) across cryptographic, sequence, or temporal factors.`;
    }

    return {
        status: 'ANALYSIS_COMPLETE',
        trustScore: finalScore,
        maxScore: 100,
        riskCategory,
        riskLabel,
        summary,
        breakdown: {
            crypto: {
                score: cryptoScore,
                max: config.weights.crypto,
                status: cryptoScore === config.weights.crypto ? 'PASS' : (cryptoScore > 0 ? 'PARTIAL' : 'FAIL'),
            },
            sequence: {
                score: sequenceScore,
                max: config.weights.sequence,
                status: sequenceScore === config.weights.sequence ? 'PASS' : (sequenceScore > 15 ? 'PARTIAL' : 'FAIL'),
            },
            temporal: {
                score: temporalScore,
                max: config.weights.temporal,
                status: temporalScore === config.weights.temporal ? 'PASS' : (temporalScore > 10 ? 'PARTIAL' : 'FAIL'),
            },
            identity: {
                score: identityScore,
                max: config.weights.identity,
                status: identityScore === config.weights.identity ? 'PASS' : 'FAIL',
            },
        },
        anomalies,
        deductions,
        config: {
            minTransitSeconds: config.minTransitSeconds,
            maxDwellHours: config.maxDwellHours,
        },
        disclaimer: 'The TraceChain Trust Score is a deterministic rule-based algorithmic indicator derived from on-chain Hyperledger Fabric transaction history and cryptographic proofs. It does not incorporate real-time GPS or physical sensor telemetry, and does not constitute absolute proof of physical authenticity or fraud.',
        evaluatedAt: new Date().toISOString(),
    };
}

module.exports = {
    evaluateProductJourney,
    getConfig,
    DEFAULT_CONFIG,
};
