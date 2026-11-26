/*
 * Rate Limiting Middleware
 * Protects authentication, registration, and public query endpoints against brute-force attacks,
 * credential stuffing, and DoS amplification.
 *
 * Reverse Proxy Notice:
 * Production deployments behind a reverse proxy (e.g. Nginx, AWS ALB, Cloudflare) require
 * Express to have 'trust proxy' configured correctly to prevent all traffic from sharing the
 * proxy's IP address. Configure TRUST_PROXY=true or specify your proxy hop count in your environment.
 */

'use strict';

const rateLimit = require('express-rate-limit');

function isRateLimitingDisabled() {
    return process.env.DISABLE_RATE_LIMITING === 'true';
}

// 1. Strict Login Limiter: 5 attempts per 15 minutes per IP
const loginRateLimitWindowMs = Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;
const loginRateLimitMax = Number(process.env.LOGIN_RATE_LIMIT_MAX) || 5;

const loginLimiter = rateLimit({
    windowMs: loginRateLimitWindowMs,
    max: loginRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => isRateLimitingDisabled(),
    message: {
        success: false,
        error: 'Too many login attempts from this IP address. Please try again after 15 minutes.',
    },
});

// 2. Registration Limiter: 10 accounts created per hour per IP
const registerRateLimitWindowMs = Number(process.env.REGISTER_RATE_LIMIT_WINDOW_MS) || 60 * 60 * 1000;
const registerRateLimitMax = Number(process.env.REGISTER_RATE_LIMIT_MAX) || 10;

const registerLimiter = rateLimit({
    windowMs: registerRateLimitWindowMs,
    max: registerRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => isRateLimitingDisabled(),
    message: {
        success: false,
        error: 'Too many registration attempts from this IP address. Please try again later.',
    },
});

// 3. Public API Limiter: 100 requests per minute per IP
const publicRateLimitWindowMs = Number(process.env.PUBLIC_RATE_LIMIT_WINDOW_MS) || 60 * 1000;
const publicRateLimitMax = Number(process.env.PUBLIC_RATE_LIMIT_MAX) || 100;

const publicApiLimiter = rateLimit({
    windowMs: publicRateLimitWindowMs,
    max: publicRateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => isRateLimitingDisabled(),
    message: {
        success: false,
        error: 'Too many public requests from this IP address. Please slow down and try again.',
    },
});

module.exports = {
    loginLimiter,
    registerLimiter,
    publicApiLimiter,
};
