/*
 * Authentication Controller
 * Handles user registration, credential verification, bcrypt password hashing,
 * and JWT token issuance.
 */

'use strict';

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../config/db');
const { JWT_SECRET } = require('../middleware/auth');

// Server-side Organization Access Codes mapping
// Configurable via ORG_ACCESS_CODES_JSON environment variable.
// Strictly defines role, organization, and Fabric MSP identity from valid codes.
// Codes are never exposed to the client.
const DEFAULT_ORG_ACCESS_CODES = {
    'APEX-MFG-ORG': { role: 'manufacturer', organization: 'ManufacturerOrg', mspId: 'Org1MSP' },
    'SWIFT-DIST-ORG': { role: 'distributor', organization: 'DistributorOrg', mspId: 'Org2MSP' },
    'METRO-RTL-ORG': { role: 'retailer', organization: 'RetailerOrg', mspId: 'Org2MSP' },
};

function getOrgAccessCodes() {
    const isProd = process.env.NODE_ENV === 'production';
    const rawJson = process.env.ORG_ACCESS_CODES_JSON;

    if (rawJson !== undefined && rawJson !== null && (typeof rawJson !== 'string' || rawJson.trim() !== '')) {
        try {
            const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).length > 0) {
                const hasValidEntry = Object.values(parsed).some(
                    v => v && typeof v === 'object' && typeof v.role === 'string'
                );
                if (hasValidEntry) {
                    return { valid: true, codes: parsed };
                }
            }
            if (isProd) {
                return { valid: false, codes: null, error: 'ORG_ACCESS_CODES_JSON is empty or does not contain valid organization mapping entries.' };
            }
            console.warn('[Security Warning] ORG_ACCESS_CODES_JSON is empty or invalid. Using default development mappings.');
        } catch (err) {
            if (isProd) {
                return { valid: false, codes: null, error: 'ORG_ACCESS_CODES_JSON contains malformed JSON syntax.' };
            }
            console.warn('[Security Warning] Failed to parse ORG_ACCESS_CODES_JSON from environment. Using default development mappings.');
        }
    } else if (isProd) {
        return { valid: false, codes: null, error: 'ORG_ACCESS_CODES_JSON is mandatory in production environment.' };
    }

    return { valid: true, codes: DEFAULT_ORG_ACCESS_CODES };
}

/**
 * Register a new user account.
 * POST /api/auth/register
 *
 * Controlled Onboarding:
 * - Public self-registration assigns the "customer" role (Consumer organization, Org1MSP).
 * - Enterprise registration requires a valid Organization Access Code verified strictly server-side.
 * - Client-supplied role and organization parameters are ignored for security.
 */
async function register(req, res, next) {
    try {
        const { name, email, password, confirmPassword, accessCode, enterpriseKey } = req.body;

        // 1. Validation
        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                error: 'Required fields missing: name, email, and password are mandatory.',
            });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(normalizedEmail)) {
            return res.status(400).json({
                success: false,
                error: 'Invalid email address format.',
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                error: 'Password must be at least 6 characters long.',
            });
        }

        if (confirmPassword !== undefined && password !== confirmPassword) {
            return res.status(400).json({
                success: false,
                error: 'Passwords do not match. Please verify confirmation password.',
            });
        }

        // 2. Controlled Onboarding: Determine role, organization, and MSP strictly server-side
        const rawCode = (accessCode || enterpriseKey || '').trim().toUpperCase();
        let assignedRole = 'customer';
        let assignedOrg = 'Consumer';
        let assignedMspId = 'Org1MSP';

        if (rawCode) {
            const accessConfig = getOrgAccessCodes();
            if (!accessConfig.valid) {
                console.error(`[Configuration Error] Enterprise registration rejected: ${accessConfig.error}`);
                return res.status(500).json({
                    success: false,
                    error: 'Enterprise registration is temporarily unavailable due to server configuration. Please contact administrator.',
                });
            }
            const orgMapping = accessConfig.codes[rawCode];
            if (!orgMapping) {
                return res.status(403).json({
                    success: false,
                    error: 'Invalid Organization Access Code. Please contact your organization administrator or register as a consumer without an access code.',
                });
            }
            assignedRole = orgMapping.role;
            assignedOrg = orgMapping.organization;
            assignedMspId = orgMapping.mspId;
        }

        // 3. Check for duplicate email
        const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
        if (existingUser) {
            return res.status(409).json({
                success: false,
                error: `An account with email "${normalizedEmail}" already exists. Please sign in instead.`,
            });
        }

        // 4. Hash password securely
        const passwordHash = await bcrypt.hash(password, 10);
        const userId = `usr-${crypto.randomBytes(4).toString('hex')}`;
        const now = new Date().toISOString();

        // 5. Save to SQLite database
        const insertStmt = db.prepare(`
            INSERT INTO users (id, name, email, password_hash, organization, role, msp_id, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
        `);

        insertStmt.run(
            userId,
            name.trim(),
            normalizedEmail,
            passwordHash,
            assignedOrg,
            assignedRole,
            assignedMspId,
            now
        );

        res.status(201).json({
            success: true,
            message: 'User account registered successfully. You may now log in.',
            data: {
                user: {
                    id: userId,
                    name: name.trim(),
                    email: normalizedEmail,
                    role: assignedRole,
                    organization: assignedOrg,
                    mspId: assignedMspId,
                },
            },
        });
    } catch (error) {
        next(error);
    }
}

/**
 * Log in to an existing account.
 * POST /api/auth/login
 */
async function login(req, res, next) {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                error: 'Email and password are required.',
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        // 1. Fetch user from database
        const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
        const INVALID_CREDENTIALS_MSG = 'Invalid credentials. Please verify your email and password.';

        if (!user) {
            return res.status(401).json({
                success: false,
                error: INVALID_CREDENTIALS_MSG,
            });
        }

        if (user.status !== 'ACTIVE') {
            return res.status(403).json({
                success: false,
                error: 'Account is deactivated. Please contact network administrator.',
            });
        }

        // 2. Verify password hash
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({
                success: false,
                error: INVALID_CREDENTIALS_MSG,
            });
        }

        // 3. Generate signed JWT token
        const tokenPayload = {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            organization: user.organization,
            mspId: user.msp_id,
        };

        const token = jwt.sign(tokenPayload, JWT_SECRET, { expiresIn: '24h' });

        res.json({
            success: true,
            message: 'Authentication successful.',
            token,
            user: tokenPayload,
            data: {
                user: tokenPayload,
            },
        });
    } catch (error) {
        next(error);
    }
}

/**
 * Get current authenticated user profile.
 * GET /api/auth/me
 */
async function getMe(req, res) {
    res.json({
        success: true,
        data: {
            user: req.user,
        },
    });
}

module.exports = {
    register,
    login,
    getMe,
    getOrgAccessCodes,
    DEFAULT_ORG_ACCESS_CODES,
};
