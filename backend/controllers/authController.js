// MEMBER 1 — BILWANATH (252U1R7095): Registration / login / JWT issuance.
// Upgraded with:
// - Public registration strictly creates 'customer' accounts (prevents admin privilege escalation)
// - Admin-only staff/user creation & account activation/deactivation
// - Profile management, password change, and forgot/reset password flow
// - Customer detail endpoint (admin only) with devices and repair history
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../../database/models/User');
const TechnicianProfile = require('../../database/models/TechnicianProfile');
const Device = require('../../database/models/Device');
const Ticket = require('../../database/models/Ticket');
const { asyncHandler } = require('../middleware/errorMiddleware');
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
  phone: user.phone || '',
  address: user.address || '',
  specialization: user.specialization || '',
  isActive: user.isActive !== false,
  createdAt: user.createdAt,
});

const normalizeRole = (role) => (role ? String(role).trim().toLowerCase() : 'customer');

// POST /api/auth/register — PUBLIC: customer or pending technician accounts ONLY
// Admin privilege escalation is strictly blocked (403).
const register = asyncHandler(async (req, res) => {
  const { name, email, password, phone, address, role, city, experienceYears, specialties, supportedBrands, workspaceAddress, serviceFee } = req.body || {};
  if (!name || !email || !password) {
    throw httpError(400, 'Name, email and password are required');
  }
  if (String(password).length < 6) {
    throw httpError(400, 'Password must be at least 6 characters');
  }

  const reqRole = role !== undefined ? normalizeRole(role) : 'customer';
  // SECURITY FIX: NEVER allow public registration to create admin accounts
  if (reqRole === 'admin' || !['customer', 'technician'].includes(reqRole)) {
    throw httpError(
      403,
      'Public registration only creates customer or independent technician accounts. Admin accounts cannot be self-registered.'
    );
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) throw httpError(409, 'An account with this email already exists');

  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password,
    role: reqRole,
    phone: phone ? String(phone).trim() : '',
    address: address ? String(address).trim() : '',
    isActive: true,
  });

  if (reqRole === 'technician') {
    await TechnicianProfile.create({
      user: user._id,
      city: city ? String(city).trim() : '',
      experienceYears: Number(experienceYears || 1),
      specialties: Array.isArray(specialties) ? specialties : [],
      supportedBrands: Array.isArray(supportedBrands) ? supportedBrands : [],
      serviceAreas: city ? [String(city).trim()] : [],
      serviceFee: Number(serviceFee || 199),
      workspaceAddress: workspaceAddress || { addressLine: address || '', city: city || '' },
      verificationStatus: 'Pending', // Requires admin verification before accepting jobs
    });
  }

  return res.status(201).json({
    success: true,
    message:
      reqRole === 'technician'
        ? 'Technician account registered. Pending admin verification before receiving live jobs.'
        : 'Customer account registered successfully',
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
  if (!user || !(await user.comparePassword(String(password)))) {
    throw httpError(401, 'Invalid email or password');
  }
  if (user.isActive === false) {
    throw httpError(403, 'Account is deactivated. Please contact the shop administrator');
  }
  return res.status(200).json({
    success: true,
    message: 'Logged in successfully',
    data: { user: publicUser(user), token: signToken(user._id) },
  });
});

// GET /api/auth/me
const getMe = asyncHandler(async (req, res) => {
  return res.status(200).json({ success: true, data: { user: publicUser(req.user) } });
});

// PUT /api/auth/me — update own profile (cannot change role or isActive)
const updateMe = asyncHandler(async (req, res) => {
  const { name, phone, address, email, specialization } = req.body || {};
  const user = await User.findById(req.user._id);
  if (!user) throw httpError(404, 'User not found');

  if (name !== undefined) {
    if (!String(name).trim()) throw httpError(400, 'Name cannot be empty');
    user.name = String(name).trim();
  }
  if (phone !== undefined) user.phone = String(phone).trim();
  if (address !== undefined) user.address = String(address).trim();
  if (specialization !== undefined && (user.role === 'technician' || user.role === 'admin')) {
    user.specialization = String(specialization).trim();
  }
  if (email !== undefined) {
    const nextEmail = String(email).toLowerCase().trim();
    if (!/^\S+@\S+\.\S+$/.test(nextEmail)) throw httpError(400, 'Please provide a valid email address');
    if (nextEmail !== user.email) {
      const exists = await User.findOne({ email: nextEmail, _id: { $ne: user._id } });
      if (exists) throw httpError(409, 'Email is already in use by another account');
      user.email = nextEmail;
    }
  }

  await user.save();
  return res.status(200).json({
    success: true,
    message: 'Profile updated successfully',
    data: { user: publicUser(user) },
  });
});

// PUT /api/auth/change-password
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    throw httpError(400, 'Current password and new password are required');
  }
  if (String(newPassword).length < 6) {
    throw httpError(400, 'New password must be at least 6 characters');
  }
  const user = await User.findById(req.user._id).select('+password');
  if (!user || !(await user.comparePassword(String(currentPassword)))) {
    throw httpError(401, 'Current password is incorrect');
  }
  user.password = String(newPassword);
  await user.save();
  return res.status(200).json({
    success: true,
    message: 'Password updated successfully',
    data: { token: signToken(user._id) },
  });
});

// POST /api/auth/forgot-password
const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body || {};
  if (!email) throw httpError(400, 'Email is required');

  const user = await User.findOne({ email: String(email).toLowerCase().trim() });
  const response = {
    success: true,
    message: 'If an account with that email exists, password reset instructions have been prepared.',
  };

  if (user && user.isActive !== false) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const hashed = crypto.createHash('sha256').update(rawToken).digest('hex');
    user.resetPasswordToken = hashed;
    user.resetPasswordExpires = new Date(Date.now() + 30 * 60 * 1000);
    await user.save({ validateBeforeSave: false });

    // In production, send via configured SMTP/email provider; never expose token in prod.
    if (process.env.NODE_ENV !== 'production') {
      response.data = { resetToken: rawToken, expiresInMinutes: 30 };
    }
  }

  return res.status(200).json(response);
});

// POST /api/auth/reset-password
const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (!token || !newPassword) {
    throw httpError(400, 'Reset token and new password are required');
  }
  if (String(newPassword).length < 6) {
    throw httpError(400, 'New password must be at least 6 characters');
  }

  const hashed = crypto.createHash('sha256').update(String(token).trim()).digest('hex');
  const user = await User.findOne({
    resetPasswordToken: hashed,
    resetPasswordExpires: { $gt: new Date() },
  }).select('+resetPasswordToken +resetPasswordExpires');

  if (!user) throw httpError(400, 'Invalid or expired password reset token');

  user.password = String(newPassword);
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();

  return res.status(200).json({
    success: true,
    message: 'Password has been reset successfully. You can now log in.',
  });
});

// GET /api/auth/users
// Admin: all users (optional ?role=&search=&isActive=)
// Technician: only self
// Customer: 403 Forbidden (cannot enumerate accounts)
const getUsers = asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    throw httpError(403, 'Forbidden. Customers cannot access user directory');
  }

  const filter = req.user.role === 'admin' ? {} : { _id: req.user._id };
  if (req.user.role === 'admin') {
    if (req.query.role && ['admin', 'technician', 'customer'].includes(String(req.query.role).toLowerCase())) {
      filter.role = String(req.query.role).toLowerCase();
    }
    if (req.query.isActive === 'true') filter.isActive = true;
    if (req.query.isActive === 'false') filter.isActive = false;
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
    }
  }

  const users = await User.find(filter).select('-password').sort({ createdAt: -1 });
  return res.status(200).json({
    success: true,
    count: users.length,
    data: { users: users.map(publicUser) },
  });
});

// POST /api/auth/users — ADMIN ONLY: create technician, admin, or customer account
const createUserByAdmin = asyncHandler(async (req, res) => {
  const { name, email, password, role, phone, address, specialization } = req.body || {};
  if (!name || !email || !password) {
    throw httpError(400, 'Name, email and password are required');
  }
  if (String(password).length < 6) {
    throw httpError(400, 'Password must be at least 6 characters');
  }
  const normalizedRole = normalizeRole(role || 'technician');
  if (!['admin', 'technician', 'customer'].includes(normalizedRole)) {
    throw httpError(400, 'Role must be "admin", "technician", or "customer"');
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  if (await User.findOne({ email: normalizedEmail })) {
    throw httpError(409, 'An account with this email already exists');
  }

  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password,
    role: normalizedRole,
    phone: phone ? String(phone).trim() : '',
    address: address ? String(address).trim() : '',
    specialization: specialization ? String(specialization).trim() : '',
    isActive: true,
  });

  return res.status(201).json({
    success: true,
    message: `${normalizedRole} account created successfully`,
    data: { user: publicUser(user) },
  });
});

// PUT /api/auth/users/:id — ADMIN ONLY: update user profile, specialization, or active status
const updateUserByAdmin = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('-password');
  if (!user) throw httpError(404, `User not found with id "${req.params.id}"`);

  const { name, phone, address, specialization, isActive } = req.body || {};
  if (name !== undefined && String(name).trim()) user.name = String(name).trim();
  if (phone !== undefined) user.phone = String(phone).trim();
  if (address !== undefined) user.address = String(address).trim();
  if (specialization !== undefined) user.specialization = String(specialization).trim();
  if (isActive !== undefined) {
    if (String(user._id) === String(req.user._id) && isActive === false) {
      throw httpError(400, 'You cannot deactivate your own admin account');
    }
    user.isActive = Boolean(isActive);
  }

  await user.save();
  return res.status(200).json({
    success: true,
    message: 'User updated successfully',
    data: { user: publicUser(user) },
  });
});

// GET /api/auth/customers/:id — ADMIN ONLY: customer profile + devices + repair history
const getCustomerDetails = asyncHandler(async (req, res) => {
  const customer = await User.findById(req.params.id).select('-password');
  if (!customer) throw httpError(404, 'Customer not found');

  const [devices, tickets] = await Promise.all([
    Device.find({ $or: [{ customer: customer._id }, { createdBy: customer._id }] }).sort({ createdAt: -1 }),
    Ticket.find({ customer: customer._id })
      .populate('device', 'brand model imei')
      .populate('assignedTechnician', 'name email')
      .sort({ createdAt: -1 }),
  ]);

  return res.status(200).json({
    success: true,
    data: {
      customer: publicUser(customer),
      devices,
      tickets,
    },
  });
});

// Helper: parse comma/newline separated strings or arrays cleanly
const toStringArray = (val) => {
  if (Array.isArray(val)) return val.map((x) => String(x).trim()).filter(Boolean);
  if (typeof val === 'string') return val.split(',').map((x) => x.trim()).filter(Boolean);
  return [];
};

// POST /api/auth/register/customer — Dedicated public customer signup (role forced server-side)
const registerCustomer = asyncHandler(async (req, res) => {
  const { name, email, password, phone, address } = req.body || {};
  if (!name || !email || !password) {
    throw httpError(400, 'Full name, email and password are required');
  }
  if (String(password).length < 6) {
    throw httpError(400, 'Password must be at least 6 characters');
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) throw httpError(409, 'An account with this email already exists');

  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password,
    role: 'customer', // ALWAYS forced server-side; ignores any req.body.role
    phone: phone ? String(phone).trim() : '',
    address: address ? String(address).trim() : '',
    isActive: true,
  });

  return res.status(201).json({
    success: true,
    message: 'Customer account created successfully',
    data: { user: publicUser(user), token: signToken(user._id) },
  });
});

// POST /api/auth/register/technician — Dedicated public technician application (Pending verification)
const registerTechnician = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const { name, email, password, phone, city } = body;
  if (!name || !email || !password) {
    throw httpError(400, 'Full name, email and password are required');
  }
  if (String(password).length < 6) {
    throw httpError(400, 'Password must be at least 6 characters');
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) throw httpError(409, 'An account with this email already exists');

  const user = await User.create({
    name: String(name).trim(),
    email: normalizedEmail,
    password,
    role: 'technician', // ALWAYS forced server-side; ignores any req.body.role
    phone: phone ? String(phone).trim() : '',
    address: body.workspaceAddress?.addressLine ? String(body.workspaceAddress.addressLine).trim() : '',
    isActive: true,
  });

  const docs = Array.isArray(body.verificationDocuments)
    ? body.verificationDocuments
        .filter((d) => d && d.docType)
        .slice(0, 5)
        .map((d) => ({
          docType: String(d.docType).trim(),
          referenceId: String(d.referenceId || '').trim(),
          documentUrl: String(d.documentUrl || '').trim(),
          uploadedAt: new Date(),
        }))
    : [];

  const profile = await TechnicianProfile.create({
    user: user._id,
    profilePhoto: body.profilePhoto ? String(body.profilePhoto) : '',
    bio: body.bio ? String(body.bio).trim() : '',
    experienceYears: Math.max(0, Number(body.experienceYears || 0)),
    specialties: toStringArray(body.specialties),
    supportedBrands: toStringArray(body.supportedBrands),
    certifications: body.certifications ? String(body.certifications).trim() : '',
    city: city ? String(city).trim() : '',
    pincodesCovered: toStringArray(body.pincodesCovered),
    serviceAreas: toStringArray(body.serviceAreas || city || ''),
    serviceRadiusKm: Math.min(100, Math.max(1, Number(body.serviceRadiusKm || 10))),
    workingDays: toStringArray(body.workingDays).filter((d) => TechnicianProfile.WORKING_DAYS.includes(d)).length
      ? toStringArray(body.workingDays).filter((d) => TechnicianProfile.WORKING_DAYS.includes(d))
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    workingHours: body.workingHours ? String(body.workingHours).trim() : '09:00 - 18:00',
    workspaceName: body.workspaceName ? String(body.workspaceName).trim() : '',
    workspaceAddress: {
      addressLine: String(body.workspaceAddress?.addressLine || body.workspaceAddressLine || '').trim(),
      landmark: String(body.workspaceAddress?.landmark || '').trim(),
      city: String(body.workspaceAddress?.city || city || '').trim(),
      pincode: String(body.workspaceAddress?.pincode || '').trim(),
    },
    workspacePhotos: Array.isArray(body.workspacePhotos) ? body.workspacePhotos.slice(0, 4) : [],
    verificationDocuments: docs,
    serviceFee: Math.max(0, Number(body.serviceFee || 199)),
    verificationStatus: 'Pending', // Admin approval strictly required before accepting live jobs
    isAvailable: true,
  });

  return res.status(201).json({
    success: true,
    message: 'Application submitted! Your technician account is pending admin verification.',
    data: {
      user: publicUser(user),
      verificationStatus: profile.verificationStatus,
    },
  });
});

module.exports = {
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
};
