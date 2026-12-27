// Independent Technician Marketplace Routes
const express = require('express');
const {
  discoverTechnicians,
  listAllTechniciansAdmin,
  getMyProfile,
  updateMyProfile,
  updateMyLocation,
  getTechnicianPublicProfile,
  verifyTechnician,
} = require('../controllers/technicianController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

// Public discovery (verified & active technicians only)
router.get('/', discoverTechnicians);

// Authenticated routes (declared before /:id)
router.get('/admin/all', protect, authorizeRoles('admin'), listAllTechniciansAdmin);
router.get('/me', protect, authorizeRoles('technician'), getMyProfile);
router.put('/me', protect, authorizeRoles('technician'), updateMyProfile);
router.patch('/me/location', protect, authorizeRoles('technician'), updateMyLocation);

// Public technician profile + reviews (no private verification docs)
router.get('/:id', getTechnicianPublicProfile);

// Admin verification
router.patch('/:id/verify', protect, authorizeRoles('admin'), verifyTechnician);

module.exports = router;
