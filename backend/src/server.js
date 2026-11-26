/*
 * Server Entry Point
 * Starts the Express server and connects to Fabric.
 */

'use strict';

require('dotenv').config();

// Mandatory security configuration check
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim() === '') {
    console.error('\n[FATAL STARTUP ERROR] Mandatory environment variable JWT_SECRET is missing or empty.');
    console.error('The TraceChain backend requires a secure JWT_SECRET to issue and verify authentication tokens.');
    console.error('Please configure JWT_SECRET in your .env file or environment (see .env.example).\n');
    process.exit(1);
}

// Operational security notice: reverse proxy configuration in production
if (process.env.NODE_ENV === 'production' && (!process.env.TRUST_PROXY || process.env.TRUST_PROXY === 'false')) {
    console.warn('[Operational Notice] TRUST_PROXY is disabled in production.');
    console.warn('If TraceChain is deployed behind a reverse proxy (e.g. Nginx, AWS ALB, Cloudflare), configure TRUST_PROXY=true to ensure per-client rate limiting.');
}

const app = require('./app');
const fabricService = require('./services/fabricService');

const PORT = process.env.PORT || 3001;

async function main() {
    try {
        // Connect to Fabric network on startup
        await fabricService.connectToFabric();
        console.log('Fabric connection established.');

        // Start Express server
        app.listen(PORT, () => {
            console.log(`\n========================================`);
            console.log(`  Supply Chain Backend is running`);
            console.log(`  Port: ${PORT}`);
            console.log(`  API: http://localhost:${PORT}/api`);
            console.log(`  Health: http://localhost:${PORT}/api/health`);
            console.log(`========================================\n`);
        });
    } catch (error) {
        console.error('Failed to start server:', error);
        process.exit(1);
    }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
    console.log('\nShutting down...');
    fabricService.disconnect();
    process.exit(0);
});

process.on('SIGTERM', () => {
    console.log('\nShutting down...');
    fabricService.disconnect();
    process.exit(0);
});

main();
