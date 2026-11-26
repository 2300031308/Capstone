/*
 * Unit Test: Product Journey Anomaly Detection & Explainable Trust Center
 * Framework: node:test with node:assert/strict (Offline / Zero Docker dependencies)
 */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const anomalyService = require('../../src/services/anomalyService');

describe('Product Journey Anomaly Detection & Trust Scoring Tests', () => {

    const baseProduct = {
        productId: 'TC-PROD-101',
        productName: 'Precision Cold-Chain Vaccine',
        batchNumber: 'VAX-2026-X1',
        manufacturer: 'ManufacturerOrg',
        currentOwner: 'Consumer',
        status: 'SOLD_TO_CONSUMER',
    };

    const authenticVerification = {
        status: 'AUTHENTIC',
        authentic: true,
        dataIntegrity: 'Verified',
        digitalSignature: 'Valid',
        manufacturerIdentity: 'Verified',
        productHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
        signerMsp: 'Org1MSP',
    };

    function buildStandardJourneyTimestamps(baseTimeMs = 1710000000000) {
        // Space stages by 24 hours each (well within dwell time and > min transit)
        const t1 = new Date(baseTimeMs).toISOString();
        const t2 = new Date(baseTimeMs + (24 * 3600 * 1000)).toISOString();
        const t3 = new Date(baseTimeMs + (48 * 3600 * 1000)).toISOString();
        const t4 = new Date(baseTimeMs + (72 * 3600 * 1000)).toISOString();

        return [
            {
                sequence: 1,
                action: 'REGISTERED',
                status: 'REGISTERED',
                participantName: 'ManufacturerOrg',
                mspId: 'Org1MSP',
                timestamp: t1,
                transactionId: 'TX-FABRIC-001',
            },
            {
                sequence: 2,
                action: 'TRANSFERRED_TO_DISTRIBUTOR',
                status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                participantName: 'ManufacturerOrg',
                mspId: 'Org1MSP',
                timestamp: t2,
                transactionId: 'TX-FABRIC-002',
            },
            {
                sequence: 3,
                action: 'TRANSFERRED_TO_RETAILER',
                status: 'DELIVERED_TO_RETAILER',
                participantName: 'RetailerOrg',
                mspId: 'Org2MSP',
                timestamp: t3,
                transactionId: 'TX-FABRIC-003',
            },
            {
                sequence: 4,
                action: 'SOLD_TO_CONSUMER',
                status: 'SOLD_TO_CONSUMER',
                participantName: 'Consumer',
                mspId: null,
                timestamp: t4,
                transactionId: 'TX-FABRIC-004',
            },
        ];
    }

    describe('Baseline Normal Journey Evaluation', () => {
        it('should award 100/100 trust score and LOW_RISK for complete compliant journey', () => {
            const events = buildStandardJourneyTimestamps();
            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);

            assert.equal(analysis.status, 'ANALYSIS_COMPLETE');
            assert.equal(analysis.trustScore, 100);
            assert.equal(analysis.maxScore, 100);
            assert.equal(analysis.riskCategory, 'LOW_RISK');
            assert.equal(analysis.riskLabel, 'Verified Low Risk');
            assert.equal(analysis.anomalies.length, 0);
            assert.equal(analysis.deductions.length, 0);

            // Verify breakdown factors are full score
            assert.equal(analysis.breakdown.crypto.score, 40);
            assert.equal(analysis.breakdown.crypto.status, 'PASS');
            assert.equal(analysis.breakdown.sequence.score, 30);
            assert.equal(analysis.breakdown.sequence.status, 'PASS');
            assert.equal(analysis.breakdown.temporal.score, 20);
            assert.equal(analysis.breakdown.temporal.status, 'PASS');
            assert.equal(analysis.breakdown.identity.score, 10);
            assert.equal(analysis.breakdown.identity.status, 'PASS');

            // Verify disclaimer exists and is clear
            assert.ok(analysis.disclaimer.includes('rule-based algorithmic indicator'));
        });
    });

    describe('Rule 1: Custody Sequence Progression Compliance', () => {
        it('should detect skipped intermediary stages (e.g. Manufacturer directly to Retailer)', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: '2026-09-01T10:00:00.000Z',
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'DELIVERED_TO_RETAILER', // Skipped IN_TRANSIT_TO_DISTRIBUTOR!
                    participantName: 'RetailerOrg',
                    mspId: 'Org2MSP',
                    timestamp: '2026-09-02T10:00:00.000Z',
                    transactionId: 'TX-02',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);

            assert.ok(analysis.trustScore < 100);
            const skippedAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_SKIPPED_STAGE');
            assert.ok(skippedAnomaly, 'Should trigger ANOMALY_SKIPPED_STAGE');
            assert.equal(skippedAnomaly.category, 'SEQUENCE');
            assert.equal(skippedAnomaly.severity, 'HIGH');
            assert.deepEqual(skippedAnomaly.evidence.skippedStages, ['IN_TRANSIT_TO_DISTRIBUTOR']);
            assert.equal(skippedAnomaly.evidence.txId, 'TX-02');
        });

        it('should detect reverse lifecycle transitions', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: '2026-09-01T10:00:00.000Z',
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    participantName: 'DistributorOrg',
                    mspId: 'Org2MSP',
                    timestamp: '2026-09-02T10:00:00.000Z',
                    transactionId: 'TX-02',
                },
                {
                    sequence: 3,
                    status: 'REGISTERED', // Illegal reverse transition!
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: '2026-09-03T10:00:00.000Z',
                    transactionId: 'TX-03',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const reverseAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_REVERSE_TRANSITION');
            assert.ok(reverseAnomaly, 'Should trigger ANOMALY_REVERSE_TRANSITION');
            assert.equal(reverseAnomaly.severity, 'CRITICAL');
        });

        it('should detect non-standard genesis stage', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR', // Started mid-supply chain!
                    participantName: 'DistributorOrg',
                    mspId: 'Org2MSP',
                    timestamp: '2026-09-01T10:00:00.000Z',
                    transactionId: 'TX-GENESIS-INVALID',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const genesisAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_INVALID_GENESIS_STAGE');
            assert.ok(genesisAnomaly, 'Should trigger ANOMALY_INVALID_GENESIS_STAGE');
        });
    });

    describe('Rule 2: Excessive Stage Dwell Time', () => {
        it('should flag an anomaly when dwell time exceeds configured maximum threshold', () => {
            // IN_TRANSIT_TO_DISTRIBUTOR limit is 72 hours. Let's create an event held for 120 hours.
            const t1 = 1710000000000;
            const t2 = t1 + (24 * 3600 * 1000);
            const t3 = t2 + (120 * 3600 * 1000); // 120 hours in transit (> 72h max)

            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: new Date(t1).toISOString(),
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    participantName: 'DistributorOrg',
                    mspId: 'Org2MSP',
                    timestamp: new Date(t2).toISOString(),
                    transactionId: 'TX-02',
                },
                {
                    sequence: 3,
                    status: 'DELIVERED_TO_RETAILER',
                    participantName: 'RetailerOrg',
                    mspId: 'Org2MSP',
                    timestamp: new Date(t3).toISOString(),
                    transactionId: 'TX-03',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const dwellAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_EXCESSIVE_DWELL_TIME');
            assert.ok(dwellAnomaly, 'Should trigger ANOMALY_EXCESSIVE_DWELL_TIME');
            assert.equal(dwellAnomaly.evidence.stage, 'IN_TRANSIT_TO_DISTRIBUTOR');
            assert.equal(dwellAnomaly.evidence.thresholdHours, 72);
            assert.equal(dwellAnomaly.evidence.dwellHours, 120);
        });
    });

    describe('Rule 3: Rapid Transition Analysis (Suspiciously Short Intervals)', () => {
        it('should detect consecutive custody transfers occurring under minTransitSeconds', () => {
            const t1 = 1710000000000;
            const t2 = t1 + 3000; // 3 seconds later! (< 10s default threshold)

            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: new Date(t1).toISOString(),
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    participantName: 'DistributorOrg',
                    mspId: 'Org2MSP',
                    timestamp: new Date(t2).toISOString(),
                    transactionId: 'TX-02',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const rapidAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_RAPID_TRANSITION');
            assert.ok(rapidAnomaly, 'Should trigger ANOMALY_RAPID_TRANSITION');
            assert.equal(rapidAnomaly.evidence.intervalSeconds, 3);
            assert.equal(rapidAnomaly.evidence.thresholdSeconds, 10);
            assert.equal(rapidAnomaly.evidence.fromStage, 'REGISTERED');
            assert.equal(rapidAnomaly.evidence.toStage, 'IN_TRANSIT_TO_DISTRIBUTOR');
        });
    });

    describe('Rule 4: Timestamp Monotonicity & Ledger Integrity', () => {
        it('should detect non-monotonic (backdated/time-traveling) timestamps', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: '2026-09-05T12:00:00.000Z',
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    participantName: 'DistributorOrg',
                    mspId: 'Org2MSP',
                    timestamp: '2026-09-04T12:00:00.000Z', // 24 hours BEFORE event 1!
                    transactionId: 'TX-02-INVERTED',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const monoAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_NON_MONOTONIC_TIME');
            assert.ok(monoAnomaly, 'Should trigger ANOMALY_NON_MONOTONIC_TIME');
            assert.equal(monoAnomaly.severity, 'CRITICAL');
            assert.equal(monoAnomaly.evidence.inversionSeconds, 86400);
        });

        it('should handle and flag malformed timestamp strings', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: 'not-a-valid-date-format',
                    transactionId: 'TX-MALFORMED',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const malformedAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_MALFORMED_TIMESTAMP');
            assert.ok(malformedAnomaly, 'Should trigger ANOMALY_MALFORMED_TIMESTAMP');
        });
    });

    describe('Rule 5: Identity & Multi-MSP Alignment', () => {
        it('should flag when a stage is endorsed by an unexpected MSP', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org2MSP', // Expected Org1MSP!
                    timestamp: '2026-09-01T10:00:00.000Z',
                    transactionId: 'TX-MSP-ERR',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const mspAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_MSP_MISMATCH');
            assert.ok(mspAnomaly, 'Should trigger ANOMALY_MSP_MISMATCH');
            assert.equal(mspAnomaly.evidence.observedMsp, 'Org2MSP');
            assert.equal(mspAnomaly.evidence.expectedMsp, 'Org1MSP');
        });

        it('should award 10/10 identity score for valid manufacturer-initiated Org1MSP dispatch with no false mismatch', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: '2026-09-01T10:00:00.000Z',
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP', // Manufacturer pushes custody to Distributor
                    timestamp: '2026-09-02T10:00:00.000Z',
                    transactionId: 'TX-02',
                },
                {
                    sequence: 3,
                    status: 'DELIVERED_TO_RETAILER',
                    participantName: 'DistributorOrg',
                    mspId: 'Org2MSP', // Distributor delivers to Retailer
                    timestamp: '2026-09-03T10:00:00.000Z',
                    transactionId: 'TX-03',
                },
                {
                    sequence: 4,
                    status: 'SOLD_TO_CONSUMER',
                    participantName: 'RetailerOrg',
                    mspId: 'Org2MSP', // Retailer sells to Consumer
                    timestamp: '2026-09-04T10:00:00.000Z',
                    transactionId: 'TX-04',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            assert.equal(analysis.breakdown.identity.score, 10);
            assert.equal(analysis.breakdown.identity.status, 'PASS');
            assert.equal(analysis.anomalies.filter(a => a.code === 'ANOMALY_MSP_MISMATCH').length, 0);
            assert.equal(analysis.deductions.filter(d => d.factor === 'identity').length, 0);
        });

        it('should detect unauthorized Org3MSP submitter during custody handoff', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: '2026-09-01T10:00:00.000Z',
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    participantName: 'RogueOrg',
                    mspId: 'Org3MSP', // Unauthorized external organization!
                    timestamp: '2026-09-02T10:00:00.000Z',
                    transactionId: 'TX-ROUGE-MSP',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const mspAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_MSP_MISMATCH');
            assert.ok(mspAnomaly, 'Should trigger ANOMALY_MSP_MISMATCH for unauthorized Org3MSP');
            assert.equal(analysis.breakdown.identity.score, 5);
            assert.equal(analysis.breakdown.identity.status, 'FAIL');
            assert.equal(mspAnomaly.evidence.observedMsp, 'Org3MSP');
            assert.equal(mspAnomaly.evidence.expectedMsp, 'Org1MSP');
            assert.equal(mspAnomaly.evidence.stage, 'IN_TRANSIT_TO_DISTRIBUTOR');
            assert.match(mspAnomaly.description, /Org1MSP/);
        });

        it('should detect unauthorized cross-organization handoff when Org1MSP attempts retailer delivery', () => {
            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: '2026-09-01T10:00:00.000Z',
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: '2026-09-02T10:00:00.000Z',
                    transactionId: 'TX-02',
                },
                {
                    sequence: 3,
                    status: 'DELIVERED_TO_RETAILER',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP', // Manufacturer attempting retail delivery; expected Org2MSP!
                    timestamp: '2026-09-03T10:00:00.000Z',
                    transactionId: 'TX-CROSS-ORG',
                },
            ];

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            const mspAnomaly = analysis.anomalies.find(a => a.code === 'ANOMALY_MSP_MISMATCH');
            assert.ok(mspAnomaly, 'Should trigger ANOMALY_MSP_MISMATCH when Org1MSP attempts retail delivery');
            assert.equal(analysis.breakdown.identity.score, 5);
            assert.equal(analysis.breakdown.identity.status, 'FAIL');
            assert.equal(mspAnomaly.evidence.observedMsp, 'Org1MSP');
            assert.equal(mspAnomaly.evidence.expectedMsp, 'Org2MSP');
            assert.equal(mspAnomaly.evidence.stage, 'DELIVERED_TO_RETAILER');
            assert.match(mspAnomaly.description, /Org2MSP/);
        });
    });

    describe('Insufficient Evidence & Boundary Handling', () => {
        it('should return INSUFFICIENT_EVIDENCE with null trust score for empty events array', () => {
            const analysis = anomalyService.evaluateProductJourney(baseProduct, [], authenticVerification);
            assert.equal(analysis.status, 'INSUFFICIENT_EVIDENCE');
            assert.equal(analysis.trustScore, null);
            assert.equal(analysis.riskCategory, 'INSUFFICIENT_EVIDENCE');
        });

        it('should return INSUFFICIENT_EVIDENCE when product is null', () => {
            const analysis = anomalyService.evaluateProductJourney(null, [], authenticVerification);
            assert.equal(analysis.status, 'INSUFFICIENT_EVIDENCE');
            assert.equal(analysis.trustScore, null);
        });
    });

    describe('Configurable Threshold Overrides', () => {
        it('should allow overriding minTransitSeconds dynamically', () => {
            const t1 = 1710000000000;
            const t2 = t1 + 15000; // 15 seconds later (passes default 10s threshold)

            const events = [
                {
                    sequence: 1,
                    status: 'REGISTERED',
                    participantName: 'ManufacturerOrg',
                    mspId: 'Org1MSP',
                    timestamp: new Date(t1).toISOString(),
                    transactionId: 'TX-01',
                },
                {
                    sequence: 2,
                    status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    participantName: 'DistributorOrg',
                    mspId: 'Org2MSP',
                    timestamp: new Date(t2).toISOString(),
                    transactionId: 'TX-02',
                },
            ];

            // With default (10s), 15s passes without anomaly
            const defaultAnalysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification);
            assert.equal(defaultAnalysis.anomalies.filter(a => a.code === 'ANOMALY_RAPID_TRANSITION').length, 0);

            // With strict override (30s), 15s triggers rapid transition anomaly
            const strictAnalysis = anomalyService.evaluateProductJourney(baseProduct, events, authenticVerification, {
                minTransitSeconds: 30,
            });
            const rapid = strictAnalysis.anomalies.find(a => a.code === 'ANOMALY_RAPID_TRANSITION');
            assert.ok(rapid, 'Should trigger rapid transition under 30s threshold');
            assert.equal(rapid.evidence.thresholdSeconds, 30);
        });
    });

    describe('Cryptographic Tampering Impact on Overall Trust Score', () => {
        it('should cap trust score at <= 35 and assign CRITICAL_RISK when SHA-256 data tampering is detected with otherwise normal journey', () => {
            const events = buildStandardJourneyTimestamps();
            const tamperedVerification = {
                status: 'DATA_TAMPERED',
                authentic: false,
                dataIntegrity: 'Failed',
                digitalSignature: 'Valid',
            };

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, tamperedVerification);
            assert.equal(analysis.breakdown.crypto.score, 0);
            assert.equal(analysis.breakdown.crypto.status, 'FAIL');
            assert.equal(analysis.breakdown.sequence.status, 'PASS');
            assert.equal(analysis.breakdown.temporal.status, 'PASS');
            assert.equal(analysis.breakdown.identity.status, 'PASS');
            assert.equal(analysis.trustScore, 35, 'Trust score must be capped at 35 despite normal journey');
            assert.ok(analysis.trustScore <= 35);
            assert.equal(analysis.riskCategory, 'CRITICAL_RISK');
            assert.equal(analysis.riskLabel, 'Critical Integrity Risk');
            assert.match(analysis.summary, /CRITICAL INTEGRITY BREACH: SHA-256 data tampering detected/i);
            assert.match(analysis.summary, /Trust score capped at 35/i);
            assert.ok(analysis.anomalies.some(a => a.code === 'ANOMALY_DATA_TAMPERED'));

            const overrideDeduction = analysis.deductions.find(d => d.factor === 'crypto_override');
            assert.ok(overrideDeduction, 'Must include crypto_override deduction');
            assert.equal(overrideDeduction.points, 25); // 60 raw - 35 cap = 25 deducted
            assert.match(overrideDeduction.reason, /Critical Cryptographic Breach Override/i);
        });

        it('should cap trust score at <= 35 and assign CRITICAL_RISK when ECDSA signature is invalid with otherwise normal journey', () => {
            const events = buildStandardJourneyTimestamps();
            const invalidSigVerification = {
                status: 'SIGNATURE_INVALID',
                authentic: false,
                dataIntegrity: 'Passed',
                digitalSignature: 'Invalid',
            };

            const analysis = anomalyService.evaluateProductJourney(baseProduct, events, invalidSigVerification);
            assert.equal(analysis.breakdown.crypto.score, 0);
            assert.equal(analysis.breakdown.crypto.status, 'FAIL');
            assert.equal(analysis.breakdown.sequence.status, 'PASS');
            assert.equal(analysis.breakdown.temporal.status, 'PASS');
            assert.equal(analysis.breakdown.identity.status, 'PASS');
            assert.equal(analysis.trustScore, 35, 'Trust score must be capped at 35 despite normal journey');
            assert.ok(analysis.trustScore <= 35);
            assert.equal(analysis.riskCategory, 'CRITICAL_RISK');
            assert.equal(analysis.riskLabel, 'Critical Integrity Risk');
            assert.match(analysis.summary, /CRITICAL INTEGRITY BREACH: Invalid ECDSA digital signature detected/i);
            assert.match(analysis.summary, /Trust score capped at 35/i);
            assert.ok(analysis.anomalies.some(a => a.code === 'ANOMALY_SIGNATURE_INVALID'));

            const overrideDeduction = analysis.deductions.find(d => d.factor === 'crypto_override');
            assert.ok(overrideDeduction, 'Must include crypto_override deduction');
            assert.equal(overrideDeduction.points, 25); // 60 raw - 35 cap = 25 deducted
            assert.match(overrideDeduction.reason, /Critical Cryptographic Breach Override/i);
        });
    });
});
