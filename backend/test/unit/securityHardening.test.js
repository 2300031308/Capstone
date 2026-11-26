/*
 * Unit & Integration Tests for Security Hardening (Phase 4C)
 *
 * Verifies:
 * 1. HTTP Security Headers (Helmet, disabled X-Powered-By, cross-origin resource policy)
 * 2. Login Anti-Enumeration (identical error responses for unknown email vs wrong password)
 * 3. Network Status Redaction (internal topology hidden from public unauthenticated callers)
 * 4. Network Activity Authentication (requires enterprise token; unauthenticated calls receive 401)
 * 5. Production Error Sanitization (500 internal errors masked in production mode)
 * 6. Rate Limiting (login and public endpoints return HTTP 429 upon threshold breach)
 * 7. Test Database & Network Isolation (in-memory SQLite, mocked Fabric)
 */

'use strict';

// 1. Mandatory Test Configuration & Database Isolation (set before requiring application modules)
const TEST_JWT_SECRET = 'test-jwt-secret-security-hardening-32-chars';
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

function generateTestToken(claims = {}) {
    const defaultPayload = {
        id: 'usr-mfg-01',
        name: 'Apex Admin',
        email: 'manufacturer@supplychain.com',
        role: 'manufacturer',
        organization: 'ManufacturerOrg',
        mspId: 'Org1MSP',
    };
    return jwt.sign({ ...defaultPayload, ...claims }, TEST_JWT_SECRET, { expiresIn: '1h' });
}

describe('Security Hardening & Production-Readiness Suite (Phase 4C)', () => {
    let originalEvaluate;
    let originalTrustProxy;

    beforeEach(() => {
        originalTrustProxy = app.get('trust proxy');
        app.set('trust proxy', 1);

        originalEvaluate = fabricService.evaluateTransaction;
        fabricService.evaluateTransaction = async (fn, ...args) => {
            if (fn === 'getAllProducts') {
                return [
                    { productId: 'P000', productName: 'Legacy Product', currentOwner: 'ManufacturerOrg', manufacturer: 'ManufacturerOrg', status: 'REGISTERED' },
                ];
            }
            if (fn === 'getProduct') {
                return { productId: args[0], productName: 'Sample Medicine', currentOwner: 'ManufacturerOrg', status: 'REGISTERED' };
            }
            return null;
        };
    });

    afterEach(() => {
        app.set('trust proxy', originalTrustProxy);
        fabricService.evaluateTransaction = originalEvaluate;
    });

    // =========================================================================
    // 1. HTTP Security Headers
    // =========================================================================
    describe('1. HTTP Security Headers (Helmet & Framework Concealment)', () => {
        it('must not expose X-Powered-By header', async () => {
            const res = await request(app).get('/api/health');
            assert.equal(res.headers['x-powered-by'], undefined, 'X-Powered-By header must be completely removed');
        });

        it('must enforce X-Content-Type-Options: nosniff', async () => {
            const res = await request(app).get('/api/health');
            assert.equal(res.headers['x-content-type-options'], 'nosniff');
        });

        it('must enforce X-Frame-Options to prevent clickjacking', async () => {
            const res = await request(app).get('/api/health');
            assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
        });

        it('must set Cross-Origin-Resource-Policy to cross-origin for trusted frontends', async () => {
            const res = await request(app).get('/api/health');
            assert.equal(res.headers['cross-origin-resource-policy'], 'cross-origin');
        });
    });

    // =========================================================================
    // 2. Login Anti-Enumeration
    // =========================================================================
    describe('2. Account Anti-Enumeration (Identical Login Responses)', () => {
        it('must return identical 401 responses for unknown email and incorrect password', async () => {
            // Case A: Unknown email
            const resUnknown = await request(app)
                .post('/api/auth/login')
                .send({
                    email: `nonexistent-${Date.now()}@domain.com`,
                    password: 'RandomPassword123!',
                });

            // Case B: Known registered email, wrong password
            const resWrongPass = await request(app)
                .post('/api/auth/login')
                .send({
                    email: 'manufacturer@supplychain.com',
                    password: 'DefinitivelyWrongPassword123!',
                });

            assert.equal(resUnknown.statusCode, 401);
            assert.equal(resWrongPass.statusCode, 401);

            const expectedError = 'Invalid credentials. Please verify your email and password.';
            assert.equal(resUnknown.body.error, expectedError);
            assert.equal(resWrongPass.body.error, expectedError);
            assert.deepEqual(resUnknown.body, resWrongPass.body, 'Both error responses must be bitwise identical to prevent enumeration');
        });
    });

    // =========================================================================
    // 3. Public Network API Redaction
    // =========================================================================
    describe('3. Public Network API Redaction & Access Boundaries', () => {
        it('should redact internal peer hostnames, ports, CouchDB, and MSP identity for unauthenticated callers', async () => {
            const res = await request(app)
                .get('/api/network/status')
                .expect(200);

            assert.equal(res.body.success, true);
            assert.equal(res.body.data.status, 'ONLINE');
            assert.equal(res.body.data.connected, true);
            assert.equal(res.body.data.channel, 'mychannel');

            // Crucial: Internal infrastructure details must be undefined
            assert.equal(res.body.data.peerEndpoint, undefined, 'Internal peer endpoint must be redacted');
            assert.equal(res.body.data.peerHostAlias, undefined, 'Internal peer host alias must be redacted');
            assert.equal(res.body.data.stateDatabase, undefined, 'Database engine type must be redacted');
            assert.equal(res.body.data.mspId, undefined, 'Internal MSP ID must be redacted');
        });

        it('should reveal internal network topology to authenticated enterprise operators', async () => {
            const enterpriseToken = generateTestToken({ role: 'manufacturer' });

            const res = await request(app)
                .get('/api/network/status')
                .set('Authorization', `Bearer ${enterpriseToken}`)
                .expect(200);

            assert.equal(res.body.success, true);
            assert.equal(res.body.data.peerEndpoint, 'localhost:7051');
            assert.equal(res.body.data.peerHostAlias, 'peer0.org1.example.com');
            assert.equal(res.body.data.stateDatabase, 'CouchDB');
            assert.equal(res.body.data.mspId, 'Org1MSP');
        });

        it('should require authentication on /api/network/activity to protect transaction metadata', async () => {
            // Unauthenticated request must be rejected with 401
            const resUnauth = await request(app)
                .get('/api/network/activity')
                .expect(401);

            assert.equal(resUnauth.body.success, false);
            assert.match(resUnauth.body.error, /Authentication required/i);

            // Authenticated request must succeed with 200
            const token = generateTestToken({ role: 'distributor' });
            const resAuth = await request(app)
                .get('/api/network/activity')
                .set('Authorization', `Bearer ${token}`)
                .expect(200);

            assert.equal(resAuth.body.success, true);
            assert.ok(Array.isArray(resAuth.body.data));
        });
    });

    // =========================================================================
    // 4. Production Error Sanitization
    // =========================================================================
    describe('4. Error Handling & Production Diagnostic Sanitization', () => {
        const originalEnv = process.env.NODE_ENV;

        afterEach(() => {
            if (originalEnv !== undefined) {
                process.env.NODE_ENV = originalEnv;
            } else {
                delete process.env.NODE_ENV;
            }
        });

        it('should sanitize unexpected 500 error messages when NODE_ENV is production', async () => {
            process.env.NODE_ENV = 'production';

            // Simulate an unhandled internal exception in fabricService
            fabricService.evaluateTransaction = async () => {
                throw new Error('SqliteError: disk I/O error while reading /private/internal/db.sqlite3');
            };

            const token = generateTestToken();
            const res = await request(app)
                .get('/api/products/P000')
                .set('Authorization', `Bearer ${token}`)
                .expect(500);

            assert.equal(res.body.success, false);
            assert.equal(res.body.error, 'An unexpected internal server error occurred. Please contact the administrator.');
            assert.equal(res.body.error.includes('SqliteError'), false, 'Database driver details must not leak in production');
            assert.equal(res.body.error.includes('/private/internal'), false, 'Filesystem paths must not leak in production');
        });

        it('should preserve safe client error explanations for 4xx cases', async () => {
            const res = await request(app)
                .post('/api/auth/register')
                .send({
                    name: 'Test User',
                    // Missing email and password
                })
                .expect(400);

            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Required fields missing/i);
        });
    });

    // =========================================================================
    // 5. Rate Limiting
    // =========================================================================
    describe('5. Rate Limiting & Abuse Prevention (express-rate-limit)', () => {
        it('should return standard rate-limit headers on login endpoint', async () => {
            const res = await request(app)
                .post('/api/auth/login')
                .send({ email: 'nobody@example.com', password: 'bad' });

            // Standard RateLimit draft-7 headers
            assert.ok(res.headers['ratelimit'], 'ratelimit header must be present');
            assert.ok(res.headers['ratelimit-policy'], 'ratelimit-policy header must be present');
            assert.match(res.headers['ratelimit'], /limit=5/);
            assert.match(res.headers['ratelimit-policy'], /5;w=900/);
        });

        it('should enforce rate limits and return HTTP 429 when threshold is breached', async () => {
            const uniqueTestIp = '192.0.2.42'; // TEST-NET-1 dedicated IP for deterministic test isolation

            // The login rate limit is 5 attempts. Send 5 failed attempts from unique IP:
            for (let i = 0; i < 5; i++) {
                await request(app)
                    .post('/api/auth/login')
                    .set('X-Forwarded-For', uniqueTestIp)
                    .send({ email: `rate-test-${i}@example.com`, password: 'WrongPassword!' });
            }

            // 6th attempt from the same IP must be rejected with HTTP 429
            const resBlocked = await request(app)
                .post('/api/auth/login')
                .set('X-Forwarded-For', uniqueTestIp)
                .send({ email: 'rate-test-6@example.com', password: 'WrongPassword!' });

            assert.equal(resBlocked.statusCode, 429);
            assert.equal(resBlocked.body.success, false);
            assert.match(resBlocked.body.error, /Too many login attempts/i);
        });

        it('should enforce registration rate limit of 10 attempts per hour and return HTTP 429 on 11th request', async () => {
            const regIp = '192.0.2.77'; // Isolated TEST-NET-1 IP address

            // Send 10 invalid registration requests (fails 400 validation, zero DB mutations, counts against IP limiter)
            for (let i = 1; i <= 10; i++) {
                const res = await request(app)
                    .post('/api/auth/register')
                    .set('X-Forwarded-For', regIp)
                    .send({ name: `Incomplete User ${i}` });
                assert.equal(res.statusCode, 400, 'Pre-threshold requests must fail validation cleanly without DB writes');
            }

            // 11th request from same IP must be rejected with HTTP 429
            const resBlocked = await request(app)
                .post('/api/auth/register')
                .set('X-Forwarded-For', regIp)
                .send({ name: 'Incomplete User 11' });

            assert.equal(resBlocked.statusCode, 429);
            assert.equal(resBlocked.body.success, false);
            assert.match(resBlocked.body.error, /Too many registration attempts/i);
        });
    });

    // =========================================================================
    // 6. Database & Network Isolation Verification
    // =========================================================================
    describe('6. Isolation & Integrity Verification', () => {
        it('must confirm the database connection is strictly in-memory and real users.db is untouched', () => {
            const realDbPath = path.resolve(__dirname, '../../data/users.db');
            assert.equal(db.memory, true, 'Test database must be strictly in-memory');
            assert.equal(db.name, ':memory:', 'Test database name must be :memory:');
            assert.notEqual(db.name, realDbPath, 'Database must not be the production database');

            if (fs.existsSync(realDbPath)) {
                const stat = fs.statSync(realDbPath);
                assert.equal(stat.size, 16384, 'Production users.db size must remain 16384 bytes');
            }
        });
    });
});
