/*
 * Centralized Error Handler Middleware
 */

'use strict';

function errorHandler(err, req, res, _next) {
    const isProd = process.env.NODE_ENV === 'production';

    // Log diagnostic message safely server-side (never logs credentials, tokens, or private keys)
    console.error(`[${new Date().toISOString()}] Server Error [${req.method} ${req.url}]:`, err.message);

    let message = err.message || 'Internal server error';
    let statusCode = err.statusCode || err.status || 500;

    if (statusCode === 500) {
        if (message.includes('does not exist') || message.includes('not found')) {
            statusCode = 404;
        } else if (message.includes('already exists')) {
            statusCode = 409;
        } else if (message.includes('required') || message.includes('invalid') || message.includes('validation')) {
            statusCode = 400;
        }
    }

    // Extract actual error from Fabric gateway error wrapping
    const fabricErrorMatch = message.match(/message=(.+?)(?:,|$)/);
    if (fabricErrorMatch) {
        message = fabricErrorMatch[1];
    }

    // In production, sanitize unexpected 500 internal server errors to avoid disclosing internal implementation details
    if (statusCode === 500 && isProd) {
        message = 'An unexpected internal server error occurred. Please contact the administrator.';
    }

    res.status(statusCode).json({
        success: false,
        error: message,
    });
}

module.exports = errorHandler;
