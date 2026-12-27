// Marketplace Config, Reviews & Complaints Routes
const express = require('express');
const {
  getPlatformConfig,
  updatePlatformConfig,
  createReview,
  createComplaint,
  getComplaints,
  resolveComplaint,
} = require('../controllers/marketplaceController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/config', getPlatformConfig);
router.put('/config', protect, authorizeRoles('admin'), updatePlatformConfig);
router.post('/reviews', protect, authorizeRoles('customer'), createReview);
router.route('/complaints').get(protect, getComplaints).post(protect, authorizeRoles('customer'), createComplaint);
router.patch('/complaints/:id', protect, authorizeRoles('admin'), resolveComplaint);

module.exports = router;
