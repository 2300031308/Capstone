/*
 * Unit Test: Canonical Serialization & Cryptographic Verification
 * Framework: node:test with node:assert/strict (Offline / Zero Docker dependencies)
 */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const cryptoService = require('../../src/services/cryptoService');

describe('Cryptographic Service Unit Tests', () => {

    describe('Canonical Product Serialization', () => {
        it('should generate deterministic canonical string for standard product', () => {
            const product = {
                productId: 'TC-1001',
                productName: 'Smart Temperature Sensor',
                batchNumber: 'BATCH-2026-A',
                manufacturer: 'ManufacturerOrg',
            };

            const canonical = cryptoService.getCanonicalString(product);
            assert.equal(canonical, 'TC-1001|Smart Temperature Sensor|BATCH-2026-A|ManufacturerOrg');
        });

        it('should trim leading and trailing whitespace from product fields', () => {
            const product = {
                productId: '  TC-1002  ',
                productName: '  Pharmaceutical Grade Vial  ',
                batchNumber: '  B-999  ',
                manufacturer: '  ManufacturerOrg  ',
            };

            const canonical = cryptoService.getCanonicalString(product);
            assert.equal(canonical, 'TC-1002|Pharmaceutical Grade Vial|B-999|ManufacturerOrg');
        });

        it('should handle null or undefined fields gracefully by substituting empty string', () => {
            const product = {
                productId: 'TC-1003',
                productName: null,
                batchNumber: undefined,
                manufacturer: 'ManufacturerOrg',
            };

            const canonical = cryptoService.getCanonicalString(product);
            assert.equal(canonical, 'TC-1003|||ManufacturerOrg');
        });

        it('should throw an error if input product is null or not an object', () => {
            assert.throws(() => {
                cryptoService.getCanonicalString(null);
            }, /Product object is required/);

            assert.throws(() => {
                cryptoService.getCanonicalString('string-input');
            }, /Product object is required/);
        });
    });

    describe('SHA-256 Hash Digest Computation', () => {
        it('should compute exact 64-character hexadecimal SHA-256 hash', () => {
            const product = {
                productId: 'TC-2001',
                productName: 'Industrial IoT Gateway',
                batchNumber: 'BATCH-IoT-88',
                manufacturer: 'ManufacturerOrg',
            };

            const hash = cryptoService.generateProductHash(product);
            assert.equal(typeof hash, 'string');
            assert.equal(hash.length, 64);
            assert.match(hash, /^[0-9a-f]{64}$/);
        });

        it('should produce identical SHA-256 digest when called with canonical string directly', () => {
            const product = {
                productId: 'TC-2002',
                productName: 'Cold Chain Monitor',
                batchNumber: 'B-COLD-12',
                manufacturer: 'ManufacturerOrg',
            };

            const canonical = cryptoService.getCanonicalString(product);
            const hashFromObj = cryptoService.generateProductHash(product);
            const hashFromCanonical = cryptoService.generateProductHash(canonical);

            assert.equal(hashFromObj, hashFromCanonical);
        });

        it('should produce completely different hash for single-character change (avalanche effect)', () => {
            const prodA = {
                productId: 'TC-2003',
                productName: 'High Precision Sensor A',
                batchNumber: 'B-01',
                manufacturer: 'ManufacturerOrg',
            };
            const prodB = {
                productId: 'TC-2003',
                productName: 'High Precision Sensor B', // 1 character changed
                batchNumber: 'B-01',
                manufacturer: 'ManufacturerOrg',
            };

            const hashA = cryptoService.generateProductHash(prodA);
            const hashB = cryptoService.generateProductHash(prodB);

            assert.notEqual(hashA, hashB);
        });
    });

    describe('Product Authenticity Multi-Layer Verification (Mock Key Context)', () => {
        // Generate an ephemeral EC key pair (secp256r1) for isolated offline verification tests
        const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
            namedCurve: 'prime256v1',
        });

        function createMockSignedRecord(productProps) {
            const canonical = cryptoService.getCanonicalString(productProps);
            const productHash = cryptoService.generateProductHash(canonical);
            const signer = crypto.createSign('sha256');
            signer.update(canonical, 'utf8');
            const digitalSignature = signer.sign(privateKey).toString('hex');

            return {
                ...productProps,
                currentOwner: productProps.manufacturer || 'ManufacturerOrg',
                status: 'REGISTERED',
                productHash,
                digitalSignature,
            };
        }

        it('should classify missing hash/signature as LEGACY without falsely claiming authentic', () => {
            const legacyRecord = {
                productId: 'P000',
                productName: 'Sample Legacy Product',
                batchNumber: 'B000',
                manufacturer: 'ManufacturerOrg',
                currentOwner: 'ManufacturerOrg',
                status: 'REGISTERED',
            };

            const result = cryptoService.verifyProductAuthenticity(legacyRecord);
            assert.equal(result.status, 'LEGACY');
            assert.equal(result.authentic, false);
            assert.ok(result.message.includes('legacy record'));
        });

        it('should detect DATA_TAMPERED when product properties do not match stored hash', () => {
            const baseRecord = createMockSignedRecord({
                productId: 'TC-TAMPER-1',
                productName: 'Original Drug Formulation',
                batchNumber: 'BATCH-PHARMA-01',
                manufacturer: 'ManufacturerOrg',
            });

            // Tamper with the product name
            const tamperedRecord = {
                ...baseRecord,
                productName: 'Counterfeit Diluted Formulation',
            };

            const result = cryptoService.verifyProductAuthenticity(tamperedRecord);
            assert.equal(result.status, 'DATA_TAMPERED');
            assert.equal(result.authentic, false);
            assert.equal(result.dataIntegrity, 'Failed');
            assert.notEqual(result.calculatedHash, result.storedHash);
        });
    });
});
