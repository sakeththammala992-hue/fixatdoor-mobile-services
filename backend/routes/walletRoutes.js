const express = require('express');
const {
  getMyWallet,
  getAdminWalletOverview,
  getTechnicianWalletByAdmin,
} = require('../controllers/walletController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(protect);

router.get('/me', authorizeRoles('technician'), getMyWallet);
router.get('/admin/overview', authorizeRoles('admin'), getAdminWalletOverview);
router.get('/technician/:technicianId', authorizeRoles('admin'), getTechnicianWalletByAdmin);

module.exports = router;
