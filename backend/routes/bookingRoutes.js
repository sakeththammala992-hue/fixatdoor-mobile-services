// Marketplace Booking Routes (19-stage doorstep collection -> workspace repair -> delivery)
const express = require('express');
const {
  createBooking,
  getBookings,
  getBookingById,
  acceptBooking,
  rejectBooking,
  acknowledgeAssignment,
  assignBookingAdmin,
  updateBookingStatus,
  generateCollectionOTP,
  verifyCollectionOTP,
  submitEstimate,
  respondToEstimate,
  submitRepairWorkLog,
  generateFinalInvoice,
  getBookingInvoice,
  scheduleDelivery,
  generateDeliveryOTP,
  verifyDeliveryOTP,
  recordBookingPayment,
  cancelBooking,
  getBookingMessages,
  postBookingMessage,
  getMarketplaceStats,
  getAdminAnalytics,
} = require('../controllers/bookingController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const otpRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many OTP verification attempts. Please wait a few minutes.',
});

const router = express.Router();

router.use(protect);

router.get('/stats/overview', getMarketplaceStats);
router.get('/stats/analytics', authorizeRoles('admin'), getAdminAnalytics);
router.route('/').post(authorizeRoles('customer', 'admin'), createBooking).get(getBookings);
router.get('/:id', getBookingById);
router.post('/:id/accept', authorizeRoles('technician'), acceptBooking);
router.post('/:id/reject', authorizeRoles('technician'), rejectBooking);
router.post('/:id/acknowledge', authorizeRoles('technician'), acknowledgeAssignment);
router.post('/:id/assign', authorizeRoles('admin'), assignBookingAdmin);
router.patch('/:id/status', updateBookingStatus);
router.post('/:id/generate-collection-otp', otpRateLimiter, generateCollectionOTP);
router.post('/:id/verify-collection', otpRateLimiter, authorizeRoles('technician', 'admin'), verifyCollectionOTP);
router.post('/:id/estimate', authorizeRoles('technician', 'admin'), submitEstimate);
router.post('/:id/estimate/respond', authorizeRoles('customer'), respondToEstimate);
router.post('/:id/repair-log', authorizeRoles('technician', 'admin'), submitRepairWorkLog);
router.post('/:id/invoice', authorizeRoles('technician', 'admin'), generateFinalInvoice);
router.get('/:id/invoice', getBookingInvoice);
router.post('/:id/schedule-delivery', authorizeRoles('technician', 'admin'), scheduleDelivery);
router.post('/:id/generate-delivery-otp', otpRateLimiter, authorizeRoles('technician', 'admin'), generateDeliveryOTP);
router.post('/:id/verify-delivery', otpRateLimiter, authorizeRoles('technician', 'admin'), verifyDeliveryOTP);
router.post('/:id/payment', authorizeRoles('admin'), recordBookingPayment);
router.post('/:id/cancel', cancelBooking);
router.route('/:id/messages').get(getBookingMessages).post(postBookingMessage);

module.exports = router;
