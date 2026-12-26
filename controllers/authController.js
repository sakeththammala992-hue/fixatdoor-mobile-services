// MEMBER 1 — BILWANATH (252U1R7095): Registration / login / JWT issuance.
// Passwords are hashed with bcrypt in the User model pre-save hook and are
// never included in any response (password field is select:false and the
// response user object is built explicitly).
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { asyncHandler, } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');

const signToken = (userId) =>
  jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d',
  });

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  createdAt: user.createdAt,
});

// Normalize "Admin" / "ADMIN" -> "admin" so role checks are consistent.
const normalizeRole = (role) => (role ? String(role).trim().toLowerCase() : 'technician');

// POST /api/auth/register
const register = asyncHandler(async (req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!name || !email || !password) {
    throw httpError(400, 'Name, email and password are required');
  }
  if (String(password).length < 6) {
    throw httpError(400, 'Password must be at least 6 characters');
  }
  const normalizedRole = normalizeRole(role);
  if (!['admin', 'technician'].includes(normalizedRole)) {
    throw httpError(400, 'Role must be either "admin" or "technician"');
  }

  const existing = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (existing) throw httpError(409, 'An account with this email already exists');

  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    password, // hashed by the model pre-save hook
    role: normalizedRole,
  });

  return res.status(201).json({
    success: true,
    message: 'User registered successfully',
    data: { user: publicUser(user), token: signToken(user._id) },
  });
});

// POST /api/auth/login
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    throw httpError(400, 'Email and password are required');
  }
  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
  // Generic message: do not reveal whether the email exists.
  if (!user || !(await user.comparePassword(String(password)))) {
    throw httpError(401, 'Invalid email or password');
  }
  return res.status(200).json({
    success: true,
    message: 'Logged in successfully',
    data: { user: publicUser(user), token: signToken(user._id) },
  });
});

// GET /api/auth/me  (requires a valid token)
const getMe = asyncHandler(async (req, res) => {
  return res.status(200).json({ success: true, data: { user: publicUser(req.user) } });
});

// GET /api/auth/users  (requires a valid token)
// Admins get every user (e.g. to fill the "assign technician" dropdown in the
// frontend); a technician gets only their own record. Passwords are never included.
const getUsers = asyncHandler(async (req, res) => {
  const filter = req.user.role === 'admin' ? {} : { _id: req.user._id };
  const users = await User.find(filter).select('-password').sort({ createdAt: 1 });
  return res.status(200).json({ success: true, count: users.length, data: { users: users.map(publicUser) } });
});

module.exports = { register, login, getMe, getUsers };
