/*
 * Express Application Setup
 */

'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const productRoutes = require('./routes/productRoutes');
const networkRoutes = require('./routes/networkRoutes');
const authRoutes = require('./routes/authRoutes');
const publicRoutes = require('./routes/publicRoutes');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// Security: Disable Express fingerprinting header
app.disable('x-powered-by');

// Reverse Proxy Configuration:
// When running behind reverse proxies (Nginx, AWS ALB, Cloudflare), Express requires 'trust proxy'
// to accurately resolve client IP addresses for rate limiting and audit logging.
if (process.env.TRUST_PROXY) {
    app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
}

// HTTP Security Headers via Helmet
// - Content Security Policy (CSP) is disabled on the API server to preserve React/Vite development and SPA asset loading.
// - HSTS is strictly conditioned on ENABLE_HSTS=true to prevent breaking local HTTP deployments.
// - Cross-Origin Resource Policy is set to 'cross-origin' to allow authorized frontends to access API resources.
app.use(helmet({
    contentSecurityPolicy: false,
    strictTransportSecurity: process.env.ENABLE_HSTS === 'true' ? {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true,
    } : false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// Middleware: Restrict CORS to configured trusted frontend origins
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        // Allow requests with no origin (e.g. curl, server-side tests, mobile clients)
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
            return callback(null, true);
        }
        return callback(new Error(`CORS policy violation: Origin '${origin}' is not authorized.`));
    },
    credentials: true,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);
    next();
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        status: 'OK',
        service: 'Supply Chain Provenance Backend',
        timestamp: new Date().toISOString(),
    });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/products', productRoutes);
app.use('/api/network', networkRoutes);

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        error: `Route ${req.method} ${req.url} not found`,
    });
});

// Error handler
app.use(errorHandler);

module.exports = app;
