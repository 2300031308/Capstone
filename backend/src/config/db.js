/*
 * Application Database Configuration (SQLite)
 * Manages user accounts, authentication, credentials (bcrypt hashes),
 * and role-to-organization mappings.
 *
 * NOTE: Application user data is kept strictly separate from Hyperledger Fabric
 * blockchain ledger data.
 */

'use strict';

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');

// Ensure data directory exists
const dataDir = path.resolve(__dirname, '..', '..', 'data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

const defaultDbPath = path.join(dataDir, 'users.db');
const dbPath = process.env.SQLITE_DB_PATH || defaultDbPath;
const db = new Database(dbPath);

// Expose resolved database path on the database instance for auditing
db.dbPath = dbPath;

// Enable WAL mode for better concurrency (file-backed databases only)
if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
}

// Initialize users table
db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        organization TEXT NOT NULL,
        role TEXT NOT NULL,
        msp_id TEXT NOT NULL,
        status TEXT DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL
    );
`);

/**
 * Seed initial default accounts if database is empty.
 * Allows instant testing for university review and demo evaluations.
 */
function seedDefaultUsers() {
    const isIsolatedTest = dbPath === ':memory:' || process.env.NODE_ENV === 'test';
    if (!isIsolatedTest) {
        console.log('Ensuring verified enterprise user accounts in SQLite...');
    }
    const defaultPassword = 'Password@123';
    const passwordHash = bcrypt.hashSync(defaultPassword, 10);
    const now = new Date().toISOString();

    const insert = db.prepare(`
        INSERT INTO users (id, name, email, password_hash, organization, role, msp_id, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
    `);

    const defaultAccounts = [
        {
            id: 'usr-mfg-01',
            name: 'Apex Manufacturing Admin',
            email: 'manufacturer@supplychain.com',
            organization: 'ManufacturerOrg',
            role: 'manufacturer',
            mspId: 'Org1MSP',
        },
        {
            id: 'usr-dst-01',
            name: 'Global Logistics Lead',
            email: 'distributor@supplychain.com',
            organization: 'DistributorOrg',
            role: 'distributor',
            mspId: 'Org2MSP',
        },
        {
            id: 'usr-rtl-01',
            name: 'Metro Retail Operations',
            email: 'retailer@supplychain.com',
            organization: 'RetailerOrg',
            role: 'retailer',
            mspId: 'Org2MSP',
        },
        {
            id: 'usr-cst-01',
            name: 'Verified Consumer',
            email: 'customer@supplychain.com',
            organization: 'Consumer',
            role: 'customer',
            mspId: 'Org1MSP',
        },
    ];

    const findExisting = db.prepare('SELECT id FROM users WHERE email = ? OR id = ?');
    const insertUser = db.prepare(`
        INSERT INTO users (id, name, email, password_hash, organization, role, msp_id, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)
    `);

    let seededCount = 0;
    const seedMany = db.transaction((users) => {
        for (const u of users) {
            const existing = findExisting.get(u.email, u.id);
            if (!existing) {
                insertUser.run(u.id, u.name, u.email, passwordHash, u.organization, u.role, u.mspId, now);
                seededCount++;
            }
        }
    });

    seedMany(defaultAccounts);
    if (!isIsolatedTest) {
        if (seededCount > 0) {
            console.log(`Seeded ${seededCount} new enterprise accounts in SQLite.`);
        } else {
            console.log('Enterprise user accounts verified in SQLite (existing accounts and credentials preserved).');
        }
    }
}

seedDefaultUsers();

module.exports = db;
