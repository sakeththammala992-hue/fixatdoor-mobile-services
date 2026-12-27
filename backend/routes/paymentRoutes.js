const express = require('express');
const {
  createPaymentOrder,
  verifyPayment,
  confirmMockPayment,
  handlePaymentWebhook,
  getPayments,
  refundPayment,
} = require('../controllers/paymentController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');

const router = express.Router();

// Authenticated gateway webhook (verified via HMAC signature)
router.post('/webhook', handlePaymentWebhook);

router.use(protect);
router.get('/', getPayments);
router.post('/orders', authorizeRoles('customer', 'admin'), createPaymentOrder);
router.post('/verify', authorizeRoles('customer', 'admin'), verifyPayment);
router.post('/mock-confirm', authorizeRoles('customer', 'admin'), confirmMockPayment);
router.post('/:id/refund', authorizeRoles('admin'), refundPayment);

module.exports = router;
