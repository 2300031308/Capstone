/*
 * Network Routes
 * Maps endpoints for network health and activity feed.
 */

'use strict';

const express = require('express');
const router = express.Router();
const networkController = require('../controllers/networkController');
const { authenticateToken } = require('../middleware/auth');

router.get('/status', networkController.getNetworkStatus);
router.get('/activity', authenticateToken, networkController.getNetworkActivity);

module.exports = router;
