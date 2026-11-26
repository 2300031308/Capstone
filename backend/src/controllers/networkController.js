/*
 * Network Controller
 * Provides real-time Hyperledger Fabric network health,
 * peer connectivity status, and transaction activity feed.
 */

'use strict';

const jwt = require('jsonwebtoken');
const fabricService = require('../services/fabricService');
const fabricConfig = require('../config/fabric');

// In-memory activity log for blockchain transactions committed during runtime
const transactionActivities = [];

/**
 * Safely inspect authorization header for authenticated enterprise operator claims
 * without rejecting unauthenticated public requests.
 */
function extractAuthenticatedUser(req) {
    try {
        const authHeader = req.headers['authorization'];
        const token = authHeader && authHeader.split(' ')[1];
        if (!token) return null;
        const secret = process.env.JWT_SECRET;
        if (!secret) return null;
        return jwt.verify(token, secret);
    } catch {
        return null;
    }
}

/**
 * Record a blockchain activity event.
 */
function logTransactionActivity(activity) {
    transactionActivities.unshift({
        id: `tx-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        timestamp: new Date().toISOString(),
        ...activity,
    });
    // Keep last 50 activities in memory
    if (transactionActivities.length > 50) {
        transactionActivities.pop();
    }
}

/**
 * Get live Fabric network status.
 * Evaluates connection to peers and returns current ledger state summary.
 * Public unauthenticated callers receive high-level status with internal topology redacted.
 * GET /api/network/status
 */
async function getNetworkStatus(req, res) {
    const isEnterprise = !!extractAuthenticatedUser(req);

    try {
        const startTime = Date.now();
        // Ping the ledger by fetching product records
        const products = await fabricService.evaluateTransaction('getAllProducts');
        const latency = Date.now() - startTime;

        const networkData = {
            status: 'ONLINE',
            connected: true,
            latencyMs: latency,
            channel: fabricConfig.channelName,
            chaincode: fabricConfig.chaincodeName,
            productCount: Array.isArray(products) ? products.length : 0,
            lastSynchronized: new Date().toISOString(),
        };

        // Redaction: peer hostnames, ports, CouchDB, and MSP identity are restricted to authenticated enterprise operators
        if (isEnterprise) {
            networkData.mspId = fabricConfig.mspId;
            networkData.peerEndpoint = fabricConfig.peerEndpoint;
            networkData.peerHostAlias = fabricConfig.peerHostAlias;
            networkData.stateDatabase = 'CouchDB';
        }

        res.json({
            success: true,
            data: networkData,
        });
    } catch (error) {
        console.error('Fabric network health check failed:', error.message);
        const offlineData = {
            status: 'OFFLINE',
            connected: false,
            channel: fabricConfig.channelName,
            chaincode: fabricConfig.chaincodeName,
            error: 'Unable to reach Hyperledger Fabric peer or channel',
            lastSynchronized: new Date().toISOString(),
        };

        if (isEnterprise) {
            offlineData.peerEndpoint = fabricConfig.peerEndpoint;
        }

        res.json({
            success: false,
            data: offlineData,
        });
    }
}

/**
 * Get real blockchain activity log.
 * Combines in-memory committed transactions with existing world-state records.
 * GET /api/network/activity
 */
async function getNetworkActivity(req, res, next) {
    try {
        // Retrieve products from world state to ensure initial seed/recorded items are present
        const products = await fabricService.evaluateTransaction('getAllProducts');
        const productList = Array.isArray(products) ? products : [];

        // Build activities from products if in-memory list is empty or smaller
        const existingProductIds = new Set(transactionActivities.map(a => a.productId));

        for (const prod of productList) {
            if (!existingProductIds.has(prod.productId)) {
                transactionActivities.push({
                    id: `tx-init-${prod.productId}`,
                    type: 'REGISTER_PRODUCT',
                    productId: prod.productId,
                    productName: prod.productName,
                    actor: prod.manufacturer || 'ManufacturerOrg',
                    currentOwner: prod.currentOwner || prod.manufacturer,
                    status: 'COMMITTED',
                    timestamp: prod.createdAt || new Date().toISOString(),
                    isGenesis: prod.productId === 'P000',
                });
                existingProductIds.add(prod.productId);
            }
        }

        // Sort chronologically newest first
        transactionActivities.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

        res.json({
            success: true,
            data: transactionActivities.slice(0, 20),
        });
    } catch (error) {
        next(error);
    }
}

module.exports = {
    getNetworkStatus,
    getNetworkActivity,
    logTransactionActivity,
};
