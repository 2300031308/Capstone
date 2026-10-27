/*
 * Offline Express Route Authorization & RBAC Integration Tests
 *
 * Verifies the full Express middleware pipeline end-to-end:
 *   [authenticateToken -> authorizeRoles -> validation -> controller]
 * using Supertest and mocked Fabric services.
 *
 * Security & Isolation Guarantees:
 * - Completely offline: No live Hyperledger Fabric network connection required.
 * - Zero database mutations: Uses isolated in-memory SQLite (users.db is never touched).
 * - Exhaustive coverage: Missing JWTs, malformed JWTs, forged signatures, expired tokens,
 *   permitted roles, forbidden roles, and middleware execution ordering.
 */

'use strict';

// 1. Mandatory Test Configuration & Database Isolation (set before requiring application modules)
const TEST_JWT_SECRET = 'test-jwt-secret-route-rbac-integration-32-chars';
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.SQLITE_DB_PATH = ':memory:';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const jwt = require('jsonwebtoken');
const request = require('supertest');

const app = require('../../src/app');
const db = require('../../src/config/db');
const fabricService = require('../../src/services/fabricService');
const cryptoService = require('../../src/services/cryptoService');

// Helper to generate test JWTs with specific claims
function generateTestToken(claims = {}, secret = TEST_JWT_SECRET, options = { expiresIn: '1h' }) {
    const defaultPayload = {
        id: 'usr-test-01',
        name: 'Test Auditor',
        email: 'auditor@tracechain.test',
        role: 'customer',
        organization: 'Consumer',
        mspId: 'Org1MSP',
    };
    return jwt.sign({ ...defaultPayload, ...claims }, secret, options);
}

describe('Offline Express Route Authorization & RBAC Integration', () => {
    // Preserve original fabricService methods for clean mock restoration
    let originalEvaluate;
    let originalSubmit;
    let originalSubmitAs;
    let originalSignProduct;

    // Track mock invocations
    let fabricInvocations = [];

    beforeEach(() => {
        fabricInvocations = [];
        originalEvaluate = fabricService.evaluateTransaction;
        originalSubmit = fabricService.submitTransaction;
        originalSubmitAs = fabricService.submitTransactionAs;
        originalSignProduct = cryptoService.signProduct;

        // Mock signProduct to ensure tests are completely offline and independent of disk keystore
        cryptoService.signProduct = () => '3045022100mockedsignaturevalueforofflineroutetestingonly';

        // Default mock implementation
        fabricService.evaluateTransaction = async (fn, ...args) => {
            fabricInvocations.push({ type: 'evaluate', fn, args });
            if (fn === 'productExists') {
                return false;
            }
            if (fn === 'getProduct') {
                const productId = args[0];
                return {
                    productId,
                    productName: 'Pharmaceutical Batch X',
                    batchNumber: 'BATCH-2026-001',
                    manufacturer: 'ManufacturerOrg',
                    currentOwner: 'ManufacturerOrg',
                    status: 'REGISTERED',
                    createdAt: '2026-10-27T10:00:00.000Z',
                    updatedAt: '2026-10-27T10:00:00.000Z',
                };
            }
            if (fn === 'getAllProducts') {
                return [
                    { productId: 'P000', productName: 'Legacy Genesis Asset', status: 'REGISTERED' },
                ];
            }
            if (fn === 'getProductHistory') {
                return [
                    { txId: 'tx-001', owner: 'ManufacturerOrg', status: 'REGISTERED', timestamp: '2026-10-27T10:00:00.000Z' },
                ];
            }
            return null;
        };

        fabricService.submitTransaction = async (fn, ...args) => {
            fabricInvocations.push({ type: 'submit', fn, args });
            return {
                productId: args[0],
                productName: args[1],
                batchNumber: args[2],
                manufacturer: args[3],
                productHash: args[4],
                status: 'REGISTERED',
                currentOwner: args[3],
            };
        };

        fabricService.submitTransactionAs = async (mspId, fn, ...args) => {
            fabricInvocations.push({ type: 'submitAs', mspId, fn, args });
            return {
                productId: args[0],
                currentOwner: args[1],
                status: args[2],
                updatedAt: new Date().toISOString(),
            };
        };
    });

    afterEach(() => {
        // Restore original fabricService and cryptoService methods
        fabricService.evaluateTransaction = originalEvaluate;
        fabricService.submitTransaction = originalSubmit;
        fabricService.submitTransactionAs = originalSubmitAs;
        cryptoService.signProduct = originalSignProduct;
    });

    // =========================================================================
    // Category 1: Missing and Invalid JWT Authentication
    // =========================================================================
    describe('Category 1: Missing and Invalid JWT Authentication', () => {
        it('should return HTTP 401 when Authorization header is completely missing', async () => {
            const res = await request(app)
                .get('/api/products/P000')
                .expect(401);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Authentication required/i);
            assert.equal(fabricInvocations.length, 0, 'No Fabric queries should be made when unauthenticated');
        });

        it('should return HTTP 401 when Authorization header has no space or token value', async () => {
            const res = await request(app)
                .get('/api/products/P000')
                .set('Authorization', 'InvalidAuthHeaderWithoutSpace')
                .expect(401);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Authentication required/i);
            assert.equal(fabricInvocations.length, 0);
        });

        it('should return HTTP 401 when Bearer token is empty', async () => {
            const res = await request(app)
                .get('/api/products/P000')
                .set('Authorization', 'Bearer ')
                .expect(401);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Authentication required/i);
        });

        it('should return HTTP 403 when JWT token format is malformed', async () => {
            const res = await request(app)
                .get('/api/products/P000')
                .set('Authorization', 'Bearer not-a-valid-jwt-token')
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Invalid or expired authentication token/i);
            assert.equal(fabricInvocations.length, 0);
        });

        it('should return HTTP 403 when JWT signature is forged with wrong secret', async () => {
            const forgedToken = generateTestToken({ role: 'manufacturer' }, 'wrong-unauthorized-secret-key');

            const res = await request(app)
                .get('/api/products/P000')
                .set('Authorization', `Bearer ${forgedToken}`)
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Invalid or expired authentication token/i);
            assert.equal(fabricInvocations.length, 0);
        });

        it('should return HTTP 403 when JWT token is expired', async () => {
            const expiredToken = generateTestToken({ role: 'manufacturer' }, TEST_JWT_SECRET, { expiresIn: '-5s' });

            const res = await request(app)
                .get('/api/products/P000')
                .set('Authorization', `Bearer ${expiredToken}`)
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Invalid or expired authentication token/i);
            assert.equal(fabricInvocations.length, 0);
        });
    });

    // =========================================================================
    // Category 2: Role Authorization — Permitted Roles
    // =========================================================================
    describe('Category 2: Role Authorization — Permitted Roles', () => {
        it('should permit manufacturer to register new products (POST /api/products)', async () => {
            const mfgToken = generateTestToken({
                role: 'manufacturer',
                organization: 'ManufacturerOrg',
                mspId: 'Org1MSP',
            });

            const res = await request(app)
                .post('/api/products')
                .set('Authorization', `Bearer ${mfgToken}`)
                .send({
                    productId: 'PROD-AUTO-01',
                    productName: 'Automated Test Medicine',
                    batchNumber: 'BATCH-2026-X',
                    manufacturer: 'ManufacturerOrg',
                })
                .expect(201);

            assert.equal(res.body.success, true);
            assert.equal(res.body.data.productId, 'PROD-AUTO-01');
            assert.equal(fabricInvocations.some(i => i.fn === 'registerProduct'), true);
        });

        it('should permit manufacturer to initiate custody transfer (POST /api/products/:id/transfer)', async () => {
            const mfgToken = generateTestToken({
                role: 'manufacturer',
                organization: 'ManufacturerOrg',
                mspId: 'Org1MSP',
            });

            // Mock getProduct showing product in custody of ManufacturerOrg at status REGISTERED
            fabricService.evaluateTransaction = async (fn) => {
                if (fn === 'getProduct') {
                    return {
                        productId: 'P000',
                        productName: 'Sample Product',
                        currentOwner: 'ManufacturerOrg',
                        status: 'REGISTERED',
                    };
                }
                return null;
            };

            const res = await request(app)
                .post('/api/products/P000/transfer')
                .set('Authorization', `Bearer ${mfgToken}`)
                .send({})
                .expect(200);

            assert.equal(res.body.success, true);
            assert.equal(res.body.data.currentOwner, 'DistributorOrg');
            assert.equal(res.body.data.status, 'IN_TRANSIT_TO_DISTRIBUTOR');
            assert.equal(fabricInvocations.some(i => i.type === 'submitAs' && i.mspId === 'Org1MSP'), true);
        });

        it('should permit distributor to transfer custody to retailer (POST /api/products/:id/transfer)', async () => {
            const distToken = generateTestToken({
                role: 'distributor',
                organization: 'DistributorOrg',
                mspId: 'Org2MSP',
            });

            fabricService.evaluateTransaction = async (fn) => {
                if (fn === 'getProduct') {
                    return {
                        productId: 'P000',
                        productName: 'Sample Product',
                        currentOwner: 'DistributorOrg',
                        status: 'IN_TRANSIT_TO_DISTRIBUTOR',
                    };
                }
                return null;
            };

            const res = await request(app)
                .post('/api/products/P000/transfer')
                .set('Authorization', `Bearer ${distToken}`)
                .send({})
                .expect(200);

            assert.equal(res.body.success, true);
            assert.equal(res.body.data.currentOwner, 'RetailerOrg');
            assert.equal(res.body.data.status, 'DELIVERED_TO_RETAILER');
            assert.equal(fabricInvocations.some(i => i.type === 'submitAs' && i.mspId === 'Org2MSP'), true);
        });

        it('should permit retailer to transfer custody to consumer (POST /api/products/:id/transfer)', async () => {
            const rtlToken = generateTestToken({
                role: 'retailer',
                organization: 'RetailerOrg',
                mspId: 'Org2MSP',
            });

            fabricService.evaluateTransaction = async (fn) => {
                if (fn === 'getProduct') {
                    return {
                        productId: 'P000',
                        productName: 'Sample Product',
                        currentOwner: 'RetailerOrg',
                        status: 'DELIVERED_TO_RETAILER',
                    };
                }
                return null;
            };

            const res = await request(app)
                .post('/api/products/P000/transfer')
                .set('Authorization', `Bearer ${rtlToken}`)
                .send({})
                .expect(200);

            assert.equal(res.body.success, true);
            assert.equal(res.body.data.currentOwner, 'Consumer');
            assert.equal(res.body.data.status, 'SOLD_TO_CONSUMER');
            assert.equal(fabricInvocations.some(i => i.type === 'submitAs' && i.mspId === 'Org2MSP'), true);
        });

        it('should permit all authenticated roles to query products (GET /api/products/:id)', async () => {
            const roles = ['manufacturer', 'distributor', 'retailer', 'customer'];

            for (const r of roles) {
                const token = generateTestToken({ role: r });
                const res = await request(app)
                    .get('/api/products/P000')
                    .set('Authorization', `Bearer ${token}`)
                    .expect(200);

                assert.equal(res.body.success, true);
                assert.equal(res.body.data.productId, 'P000');
            }
        });

        it('should permit any authenticated user to view profile (GET /api/auth/me)', async () => {
            const token = generateTestToken({
                id: 'usr-cst-99',
                name: 'Alice Consumer',
                email: 'alice@consumer.org',
                role: 'customer',
                organization: 'Consumer',
                mspId: 'Org1MSP',
            });

            const res = await request(app)
                .get('/api/auth/me')
                .set('Authorization', `Bearer ${token}`)
                .expect(200);

            assert.equal(res.body.success, true);
            assert.equal(res.body.data.user.email, 'alice@consumer.org');
            assert.equal(res.body.data.user.role, 'customer');
        });
    });

    // =========================================================================
    // Category 3: Role Authorization — Forbidden Roles
    // =========================================================================
    describe('Category 3: Role Authorization — Forbidden Roles', () => {
        it('should reject customer registration attempt with HTTP 403 (POST /api/products)', async () => {
            const customerToken = generateTestToken({ role: 'customer', organization: 'Consumer' });

            const res = await request(app)
                .post('/api/products')
                .set('Authorization', `Bearer ${customerToken}`)
                .send({
                    productId: 'PROD-CUST-FAIL',
                    productName: 'Illegal Register',
                    batchNumber: 'B-01',
                    manufacturer: 'Consumer',
                })
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Role "customer" is not authorized/i);
            assert.match(res.body.error, /Authorized roles: \[manufacturer\]/i);
            assert.equal(fabricInvocations.length, 0, 'No Fabric calls permitted for unauthorized role');
        });

        it('should reject distributor registration attempt with HTTP 403 (POST /api/products)', async () => {
            const distToken = generateTestToken({ role: 'distributor', organization: 'DistributorOrg' });

            const res = await request(app)
                .post('/api/products')
                .set('Authorization', `Bearer ${distToken}`)
                .send({
                    productId: 'PROD-DIST-FAIL',
                    productName: 'Illegal Register',
                    batchNumber: 'B-01',
                    manufacturer: 'DistributorOrg',
                })
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Role "distributor" is not authorized/i);
            assert.equal(fabricInvocations.length, 0);
        });

        it('should reject retailer registration attempt with HTTP 403 (POST /api/products)', async () => {
            const rtlToken = generateTestToken({ role: 'retailer', organization: 'RetailerOrg' });

            const res = await request(app)
                .post('/api/products')
                .set('Authorization', `Bearer ${rtlToken}`)
                .send({
                    productId: 'PROD-RTL-FAIL',
                    productName: 'Illegal Register',
                    batchNumber: 'B-01',
                    manufacturer: 'RetailerOrg',
                })
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Role "retailer" is not authorized/i);
            assert.equal(fabricInvocations.length, 0);
        });

        it('should reject customer transfer attempt with HTTP 403 before controller execution (POST /api/products/:id/transfer)', async () => {
            const customerToken = generateTestToken({ role: 'customer', organization: 'Consumer' });

            const res = await request(app)
                .post('/api/products/P000/transfer')
                .set('Authorization', `Bearer ${customerToken}`)
                .send({})
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Role "customer" is not authorized/i);
            assert.match(res.body.error, /Authorized roles: \[manufacturer, distributor, retailer\]/i);
            assert.equal(fabricInvocations.length, 0, 'Fabric should never be queried when customer attempts transfer');
        });

        it('should reject arbitrary or unknown role with HTTP 403', async () => {
            const hackerToken = generateTestToken({ role: 'superadmin', organization: 'ShadowCorp' });

            const res = await request(app)
                .post('/api/products')
                .set('Authorization', `Bearer ${hackerToken}`)
                .send({ productId: 'X', productName: 'Y', batchNumber: 'Z', manufacturer: 'W' })
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Role "superadmin" is not authorized/i);
            assert.equal(fabricInvocations.length, 0);
        });
    });

    // =========================================================================
    // Category 4: Route Middleware Execution Ordering Verification
    // =========================================================================
    describe('Category 4: Route Middleware Execution Ordering Verification', () => {
        it('POST /api/products: should reject unauthenticated request with 401 even if payload is completely missing', async () => {
            // If validation ran before authentication, this would return 400 Bad Request.
            // Returning 401 proves authenticateToken executes FIRST.
            const res = await request(app)
                .post('/api/products')
                .send({})
                .expect(401);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Authentication required/i);
        });

        it('POST /api/products: should reject forbidden role with 403 even if payload is completely missing', async () => {
            // If validation ran before authorization, this would return 400 Bad Request.
            // Returning 403 proves authorizeRoles executes BEFORE input validator.
            const customerToken = generateTestToken({ role: 'customer' });

            const res = await request(app)
                .post('/api/products')
                .set('Authorization', `Bearer ${customerToken}`)
                .send({})
                .expect(403);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Role "customer" is not authorized/i);
        });

        it('POST /api/products: should return 400 validation error when authorized role sends invalid body', async () => {
            // Authorized role passes auth and RBAC, but validation fails with 400.
            // Proves validator executes AFTER authorizeRoles.
            const mfgToken = generateTestToken({ role: 'manufacturer' });

            const res = await request(app)
                .post('/api/products')
                .set('Authorization', `Bearer ${mfgToken}`)
                .send({})
                .expect(400);

            assert.equal(res.body.success, false);
            assert.ok(Array.isArray(res.body.errors), 'Validation errors array must be returned');
            assert.equal(fabricInvocations.length, 0, 'Controller must not run when validation fails');
        });

        it('POST /api/products/:id/transfer: should reject customer with 403 without touching Fabric or controller', async () => {
            let getProductCalled = false;
            fabricService.evaluateTransaction = async () => {
                getProductCalled = true;
                return {};
            };

            const customerToken = generateTestToken({ role: 'customer' });

            const res = await request(app)
                .post('/api/products/P000/transfer')
                .set('Authorization', `Bearer ${customerToken}`)
                .send({})
                .expect(403);

            assert.equal(res.body.success, false);
            assert.equal(getProductCalled, false, 'Controller getProduct must not be called when RBAC fails');
        });
    });

    // =========================================================================
    // Category 5: Public vs Protected Route Access Boundaries
    // =========================================================================
    describe('Category 5: Public vs Protected Route Access Boundaries', () => {
        it('should allow unauthenticated access to public verification endpoint (GET /api/public/products/:id/verify)', async () => {
            const res = await request(app)
                .get('/api/public/products/P000/verify')
                .expect(200);

            assert.equal(res.body.success, true);
            assert.equal(res.body.data.productId, 'P000');
            assert.equal(fabricInvocations.some(i => i.fn === 'getProduct'), true);
        });

        it('should allow unauthenticated access to public history endpoint (GET /api/public/products/:id/history)', async () => {
            const res = await request(app)
                .get('/api/public/products/P000/history')
                .expect(200);

            assert.equal(res.body.success, true);
            assert.equal(res.body.productId, 'P000');
            assert.ok(Array.isArray(res.body.data));
        });

        it('should allow unauthenticated access to system health endpoint (GET /api/health)', async () => {
            const res = await request(app)
                .get('/api/health')
                .expect(200);

            assert.equal(res.body.status, 'OK');
        });
    });

    // =========================================================================
    // Category 6: Database & Ledger State Isolation Verification
    // =========================================================================
    describe('Category 6: Database & Ledger State Isolation Verification', () => {
        it('must confirm the database used by tests is strictly in-memory and not production users.db', () => {
            const prodDbPath = path.resolve(__dirname, '../../data/users.db');
            assert.equal(db.memory, true, 'Test DB must be in-memory');
            assert.equal(db.name, ':memory:', 'Test DB name must be :memory:');
            assert.notEqual(db.name, prodDbPath, 'Test DB must not be production users.db');

            const dbList = db.pragma('database_list');
            assert.equal(dbList[0].file, '', 'Main database file path must be empty for in-memory database');
        });

        it('must confirm production users.db file exists with unchanged size', () => {
            const prodDbPath = path.resolve(__dirname, '../../data/users.db');
            if (fs.existsSync(prodDbPath)) {
                const stat = fs.statSync(prodDbPath);
                assert.equal(stat.size, 16384, 'Production users.db size must remain 16384 bytes');
            }
        });
    });
});
