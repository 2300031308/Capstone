/*
 * Unit Tests for Production Organization-Code Configuration & Fail-Safe Registration
 * Verifies that production mode strictly enforces valid ORG_ACCESS_CODES_JSON
 * without falling back to development defaults or leaking codes/secrets to logs.
 */

'use strict';

// Ensure test JWT_SECRET is populated before loading modules that require it
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-unit-test-32-chars-key';

// Force an isolated in-memory SQLite database to prevent mutating production users.db
process.env.SQLITE_DB_PATH = ':memory:';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const db = require('../../src/config/db');
const { getOrgAccessCodes, DEFAULT_ORG_ACCESS_CODES, register } = require('../../src/controllers/authController');

describe('Organization Access Codes Configuration & Enterprise Onboarding', () => {
    const originalEnv = process.env.NODE_ENV;
    const originalOrgCodes = process.env.ORG_ACCESS_CODES_JSON;

    afterEach(() => {
        // Restore environment variables after each test
        if (originalEnv !== undefined) {
            process.env.NODE_ENV = originalEnv;
        } else {
            delete process.env.NODE_ENV;
        }

        if (originalOrgCodes !== undefined) {
            process.env.ORG_ACCESS_CODES_JSON = originalOrgCodes;
        } else {
            delete process.env.ORG_ACCESS_CODES_JSON;
        }
    });

    describe('Development / Non-Production Mode Fallback Behavior', () => {
        beforeEach(() => {
            process.env.NODE_ENV = 'development';
            delete process.env.ORG_ACCESS_CODES_JSON;
        });

        it('should fall back to DEFAULT_ORG_ACCESS_CODES when config is missing in development', () => {
            const config = getOrgAccessCodes();
            assert.equal(config.valid, true);
            assert.deepEqual(config.codes, DEFAULT_ORG_ACCESS_CODES);
            assert.ok(config.codes['APEX-MFG-ORG']);
            assert.equal(config.codes['APEX-MFG-ORG'].role, 'manufacturer');
        });

        it('should load custom valid JSON overrides in development', () => {
            const customMapping = {
                'DEV-CUSTOM-CODE': { role: 'distributor', organization: 'CustomDist', mspId: 'Org2MSP' },
            };
            process.env.ORG_ACCESS_CODES_JSON = JSON.stringify(customMapping);

            const config = getOrgAccessCodes();
            assert.equal(config.valid, true);
            assert.deepEqual(config.codes, customMapping);
            assert.equal(config.codes['DEV-CUSTOM-CODE'].role, 'distributor');
        });
    });

    describe('Production Mode Fail-Safe Enforcement (No Default Fallback)', () => {
        beforeEach(() => {
            process.env.NODE_ENV = 'production';
        });

        it('should fail safely when ORG_ACCESS_CODES_JSON is missing in production', () => {
            delete process.env.ORG_ACCESS_CODES_JSON;

            const config = getOrgAccessCodes();
            assert.equal(config.valid, false);
            assert.equal(config.codes, null);
            assert.match(config.error, /mandatory in production/i);
        });

        it('should fail safely when ORG_ACCESS_CODES_JSON is an empty string in production', () => {
            process.env.ORG_ACCESS_CODES_JSON = '';

            const config = getOrgAccessCodes();
            assert.equal(config.valid, false);
            assert.equal(config.codes, null);
            assert.match(config.error, /mandatory in production/i);
        });

        it('should fail safely when ORG_ACCESS_CODES_JSON contains only whitespace in production', () => {
            process.env.ORG_ACCESS_CODES_JSON = '    ';

            const config = getOrgAccessCodes();
            assert.equal(config.valid, false);
            assert.equal(config.codes, null);
            assert.match(config.error, /mandatory in production/i);
        });

        it('should fail safely when ORG_ACCESS_CODES_JSON contains malformed JSON syntax in production', () => {
            process.env.ORG_ACCESS_CODES_JSON = '{"APEX-MFG": broken_json...';

            const config = getOrgAccessCodes();
            assert.equal(config.valid, false);
            assert.equal(config.codes, null);
            assert.match(config.error, /malformed JSON syntax/i);
        });

        it('should fail safely when ORG_ACCESS_CODES_JSON is an empty JSON object "{}" in production', () => {
            process.env.ORG_ACCESS_CODES_JSON = '{}';

            const config = getOrgAccessCodes();
            assert.equal(config.valid, false);
            assert.equal(config.codes, null);
            assert.match(config.error, /empty or does not contain valid organization mapping/i);
        });

        it('should fail safely when ORG_ACCESS_CODES_JSON is an array "[]" in production', () => {
            process.env.ORG_ACCESS_CODES_JSON = '[]';

            const config = getOrgAccessCodes();
            assert.equal(config.valid, false);
            assert.equal(config.codes, null);
            assert.match(config.error, /empty or does not contain valid organization mapping/i);
        });

        it('should successfully load valid enterprise configuration in production without dev defaults', () => {
            const prodCodes = {
                'PROD-MFG-SECURE-2026': { role: 'manufacturer', organization: 'ProductionMfg', mspId: 'Org1MSP' },
                'PROD-DIST-SECURE-2026': { role: 'distributor', organization: 'ProductionDist', mspId: 'Org2MSP' },
            };
            process.env.ORG_ACCESS_CODES_JSON = JSON.stringify(prodCodes);

            const config = getOrgAccessCodes();
            assert.equal(config.valid, true);
            assert.deepEqual(config.codes, prodCodes);
            // Crucial security verification: Dev defaults must NOT be present
            assert.equal(config.codes['APEX-MFG-ORG'], undefined);
            assert.equal(config.codes['SWIFT-DIST-ORG'], undefined);
            assert.equal(config.codes['METRO-RTL-ORG'], undefined);
        });
    });

    describe('Enterprise Registration HTTP Rejection in Production', () => {
        beforeEach(() => {
            process.env.NODE_ENV = 'production';
        });

        function createMockResponse() {
            return {
                statusCode: null,
                body: null,
                status(code) {
                    this.statusCode = code;
                    return this;
                },
                json(payload) {
                    this.body = payload;
                    return this;
                },
            };
        }

        it('should reject enterprise registration with HTTP 500 when server config is invalid in production', async () => {
            delete process.env.ORG_ACCESS_CODES_JSON;

            const req = {
                body: {
                    name: 'Test Enterprise User',
                    email: `enterprise-${Date.now()}@testcorp.com`,
                    password: 'SecurePassword123!',
                    accessCode: 'SOME-ENTERPRISE-CODE',
                },
            };
            const res = createMockResponse();

            // Intercept console.error to verify no code or secret is leaked to server logs
            const originalConsoleError = console.error;
            let loggedError = '';
            console.error = (msg) => { loggedError += msg; };

            try {
                await register(req, res, () => {});
            } finally {
                console.error = originalConsoleError;
            }

            assert.equal(res.statusCode, 500);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Enterprise registration is temporarily unavailable/i);

            // Verify logged message contains error reason but NO user access code or secret
            assert.match(loggedError, /Configuration Error/i);
            assert.match(loggedError, /mandatory in production/i);
            assert.equal(loggedError.includes('SOME-ENTERPRISE-CODE'), false, 'Access code must not appear in server logs');
        });

        it('should reject invalid access codes with HTTP 403 when production config is valid', async () => {
            const prodCodes = {
                'VALID-PROD-CODE-888': { role: 'distributor', organization: 'ProdDistOrg', mspId: 'Org2MSP' },
            };
            process.env.ORG_ACCESS_CODES_JSON = JSON.stringify(prodCodes);

            const req = {
                body: {
                    name: 'Test Attacker',
                    email: `attacker-${Date.now()}@testcorp.com`,
                    password: 'SecurePassword123!',
                    accessCode: 'APEX-MFG-ORG', // Trying dev default in prod
                },
            };
            const res = createMockResponse();

            await register(req, res, () => {});

            assert.equal(res.statusCode, 403);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /Invalid Organization Access Code/i);
        });

        it('should allow public consumer self-registration even if production org codes are unconfigured', async () => {
            delete process.env.ORG_ACCESS_CODES_JSON;

            const testEmail = `consumer-${Date.now()}@domain.com`;
            const req = {
                body: {
                    name: 'Normal Consumer User',
                    email: testEmail,
                    password: 'SecurePassword123!',
                    // No accessCode -> customer self-registration
                },
            };
            const res = createMockResponse();

            // Record baseline size of real users.db before test execution
            const realDbPath = path.resolve(__dirname, '../../data/users.db');
            const realDbSizeBefore = fs.existsSync(realDbPath) ? fs.statSync(realDbPath).size : null;

            await register(req, res, () => {});

            assert.equal(res.statusCode, 201);
            assert.equal(res.body.success, true);
            assert.equal(res.body.data.user.role, 'customer');
            assert.equal(res.body.data.user.organization, 'Consumer');
            assert.equal(res.body.data.user.mspId, 'Org1MSP');

            // Verify insertion occurred strictly in the in-memory database
            const inMemoryUser = db.prepare('SELECT id, email, role, organization FROM users WHERE email = ?').get(testEmail.toLowerCase());
            assert.ok(inMemoryUser, 'Registered user must exist in the isolated in-memory database');
            assert.equal(inMemoryUser.email, testEmail.toLowerCase());
            assert.equal(inMemoryUser.role, 'customer');

            // Verify the production database on disk was completely untouched
            if (realDbSizeBefore !== null) {
                const realDbSizeAfter = fs.statSync(realDbPath).size;
                assert.equal(realDbSizeAfter, realDbSizeBefore, 'Production users.db size must not change during test execution');
            }
        });
    });

    describe('Database Connection Isolation Verification', () => {
        it('must strictly use an isolated in-memory database and never open production users.db', () => {
            const prodDbPath = path.resolve(__dirname, '../../data/users.db');
            assert.equal(db.memory, true, 'Database must be strictly in-memory');
            assert.equal(db.name, ':memory:', 'Database name must be :memory:');
            assert.notEqual(db.name, prodDbPath, 'Database must not point to production users.db');

            const dbList = db.pragma('database_list');
            assert.ok(Array.isArray(dbList) && dbList.length > 0);
            assert.equal(dbList[0].file, '', 'Main database file path must be empty for in-memory database');
        });
    });
});
