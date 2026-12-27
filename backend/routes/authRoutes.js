// MEMBER 1 — BILWANATH (252U1R7095): Authentication & user management routes.
const express = require('express');
const {
  register,
  registerCustomer,
  registerTechnician,
  login,
  getMe,
  updateMe,
  changePassword,
  forgotPassword,
  resetPassword,
  getUsers,
  createUserByAdmin,
  updateUserByAdmin,
  getCustomerDetails,
} = require('../controllers/authController');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 40 : 500,
  message: 'Too many authentication attempts. Please try again in a few minutes.',
});

router.post('/register', authLimiter, register);
router.post('/register/customer', authLimiter, registerCustomer);
router.post('/register/technician', authLimiter, registerTechnician);
router.post('/login', authLimiter, login);
router.post('/forgot-password', authLimiter, forgotPassword);
router.post('/reset-password', authLimiter, resetPassword);

router.get('/me', protect, getMe);
router.put('/me', protect, updateMe);
router.put('/change-password', protect, changePassword);

router.get('/users', protect, getUsers);
router.post('/users', protect, authorizeRoles('admin'), createUserByAdmin);
router.put('/users/:id', protect, authorizeRoles('admin'), updateUserByAdmin);
router.get('/customers/:id', protect, authorizeRoles('admin'), getCustomerDetails);

module.exports = router;
