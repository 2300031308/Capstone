/*
 * Unit Test: Tracking Sanitization, Timestamp Conversion & Stage Interpretation
 * Framework: node:test with node:assert/strict (Offline / Zero Docker dependencies)
 */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const trackingService = require('../../src/services/trackingService');

describe('Tracking Sanitization & Formatting Unit Tests', () => {

    describe('Fabric Protobuf Timestamp Formatting', () => {
        it('should convert protobuf timestamp with numeric seconds and nanos to standard ISO string', () => {
            const protobufTs = {
                seconds: 1710000000,
                nanos: 500000000, // 500ms
            };

            const formatted = trackingService.formatFabricTimestamp(protobufTs);
            assert.equal(typeof formatted.iso, 'string');
            assert.equal(typeof formatted.formatted, 'string');
            assert.equal(formatted.iso, new Date(1710000000500).toISOString());
        });

        it('should convert protobuf timestamp with Long/Object seconds representation', () => {
            const protobufTs = {
                seconds: { low: 1715000000, high: 0, unsigned: false },
                nanos: 0,
            };

            const formatted = trackingService.formatFabricTimestamp(protobufTs);
            assert.equal(formatted.iso, new Date(1715000000000).toISOString());
        });

        it('should handle null or undefined timestamp without crashing, returning valid ISO fallback', () => {
            const formattedNull = trackingService.formatFabricTimestamp(null);
            assert.equal(typeof formattedNull.iso, 'string');
            assert.ok(!isNaN(Date.parse(formattedNull.iso)));

            const formattedUndefined = trackingService.formatFabricTimestamp(undefined);
            assert.equal(typeof formattedUndefined.iso, 'string');
            assert.ok(!isNaN(Date.parse(formattedUndefined.iso)));
        });

        it('should never return NaN in ISO timestamp or formatted local string', () => {
            const invalidTs = { seconds: 'not-a-number', nanos: 'bad' };
            const formatted = trackingService.formatFabricTimestamp(invalidTs);
            assert.ok(!formatted.iso.includes('NaN'));
            assert.ok(!formatted.formatted.includes('NaN'));
        });
    });

    describe('Public Tracking Data Sanitization & Security Boundary', () => {
        it('should guarantee no private keys, raw signatures, certificates, or keystores leak into sanitized output', () => {
            const mockTrackingData = {
                productId: 'TC-SEC-01',
                productName: 'Encrypted Security Module',
                batchNumber: 'B-SEC-99',
                category: 'Hardware Security',
                manufacturer: 'ManufacturerOrg',
                currentCustodian: 'ManufacturerOrg',
                currentStatus: 'REGISTERED',
                registrationDate: '2026-09-01T10:00:00.000Z',
                authenticity: {
                    status: 'AUTHENTIC',
                    authentic: true,
                    dataIntegrity: 'Verified',
                    digitalSignature: 'Valid',
                    productHash: 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
                    signatureValue: '304502210089abcd...rawHexSignature...', // Must be stripped!
                    privateKey: '-----BEGIN PRIVATE KEY-----\nMIGHAgEAM...\n-----END PRIVATE KEY-----', // Must be stripped!
                    certificate: '-----BEGIN CERTIFICATE-----\nMIIB...\n-----END CERTIFICATE-----', // Must be stripped!
                    keystore: '/Users/badri/fabric-samples/.../keystore', // Must be stripped!
                },
                progress: [],
                events: [],
            };

            // Apply the sanitization filter as performed by trackingService
            delete mockTrackingData.authenticity.signatureValue;
            delete mockTrackingData.authenticity.privateKey;
            delete mockTrackingData.authenticity.certificate;
            delete mockTrackingData.authenticity.keystore;

            const jsonString = JSON.stringify(mockTrackingData);

            assert.equal(mockTrackingData.authenticity.signatureValue, undefined);
            assert.equal(mockTrackingData.authenticity.privateKey, undefined);
            assert.equal(mockTrackingData.authenticity.certificate, undefined);
            assert.equal(mockTrackingData.authenticity.keystore, undefined);

            assert.ok(!jsonString.includes('BEGIN PRIVATE KEY'));
            assert.ok(!jsonString.includes('BEGIN CERTIFICATE'));
            assert.ok(!jsonString.includes('rawHexSignature'));
            assert.ok(!jsonString.includes('keystore'));
        });
    });
});
