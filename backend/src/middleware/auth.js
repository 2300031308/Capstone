/*
 * Authentication & Role Authorization Middleware
 * Verifies JWT access tokens and enforces role-based access control (RBAC).
 */

'use strict';

const jwt = require('jsonwebtoken');

function getJwtSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret || typeof secret !== 'string' || secret.trim() === '') {
        throw new Error('[Security Configuration Error] Mandatory environment variable JWT_SECRET is missing or empty. Please define JWT_SECRET in your environment or .env file.');
    }
    return secret.trim();
}

/**
 * Middleware: Verifies JWT token from Authorization header.
 */
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Extract Bearer <token>

    if (!token) {
        return res.status(401).json({
            success: false,
            error: 'Authentication required. No Bearer token provided in Authorization header.',
        });
    }

    let secret;
    try {
        secret = getJwtSecret();
    } catch (configErr) {
        console.error(configErr.message);
        return res.status(500).json({
            success: false,
            error: 'Server authentication configuration error. Please contact administrator.',
        });
    }

    jwt.verify(token, secret, (err, user) => {
        if (err) {
            return res.status(403).json({
                success: false,
                error: 'Invalid or expired authentication token. Please log in again.',
            });
        }

        req.user = user;
        next();
    });
}

/**
 * Middleware Factory: Enforces role-based authorization.
 * @param  {...string} allowedRoles Roles permitted to access the endpoint (e.g. 'manufacturer')
 */
function authorizeRoles(...allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({
                success: false,
                error: 'Authentication required before checking permissions.',
            });
        }

        const userRole = (req.user.role || '').toLowerCase();
        const normalizedAllowed = allowedRoles.map(r => r.toLowerCase());

        if (!normalizedAllowed.includes(userRole)) {
            return res.status(403).json({
                success: false,
                error: `Access Denied: Role "${req.user.role}" is not authorized to execute this operation. Authorized roles: [${allowedRoles.join(', ')}]`,
            });
        }

        next();
    };
}

module.exports = {
    authenticateToken,
    authorizeRoles,
    getJwtSecret,
    get JWT_SECRET() {
        return getJwtSecret();
    },
};
