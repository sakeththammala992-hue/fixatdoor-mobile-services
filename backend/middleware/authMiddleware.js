// MEMBER 2 — BHANU PRAKASH (252U1R7057): Authentication middleware + ACCESS RULE.
// Upgraded for 3-role RBAC (admin, technician, customer) with server-side
// enforcement of:
// - active account check
// - technician assignment scoping
// - customer ownership scoping
const jwt = require('jsonwebtoken');
const User = require('../../database/models/User');

const httpError = (statusCode, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const protect = async (req, res, next) => {
  try {
    let token;
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) token = header.split(' ')[1];

    if (!token) {
      return next(httpError(401, 'Not authorized. No token provided. Please log in first'));
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return next(httpError(401, 'Token has expired. Please log in again'));
      }
      return next(httpError(401, 'Invalid token'));
    }

    const user = await User.findById(decoded.id).select('-password');
    if (!user) return next(httpError(401, 'User belonging to this token no longer exists'));
    if (user.isActive === false) {
      return next(httpError(403, 'Account is deactivated. Please contact the shop administrator'));
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
};

// Usage: authorizeRoles('admin') — only the listed roles may proceed (403 otherwise).
const authorizeRoles = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(httpError(403, `Forbidden. This action requires one of these roles: ${roles.join(', ')}`));
  }
  return next();
};

const extractId = (val) => {
  if (!val) return '';
  return String(val._id ? val._id : val);
};

/**
 * ACCESS RULE: can `user` view `ticket`?
 * - admin      -> yes (all tickets)
 * - technician -> only when ticket.assignedTechnician matches user._id
 * - customer   -> only when ticket.customer matches user._id
 */
const isTicketAccessible = (user, ticket) => {
  if (!user || !ticket) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'technician') {
    const assignedId = extractId(ticket.assignedTechnician);
    return Boolean(assignedId) && assignedId === String(user._id);
  }
  if (user.role === 'customer') {
    const ownerId = extractId(ticket.customer);
    return Boolean(ownerId) && ownerId === String(user._id);
  }
  return false;
};

/** Can `user` view/manage `device`? */
const isDeviceAccessible = (user, device) => {
  if (!user || !device) return false;
  if (user.role === 'admin' || user.role === 'technician') return true;
  if (user.role === 'customer') {
    const ownerId = extractId(device.customer);
    const creatorId = extractId(device.createdBy);
    return (Boolean(ownerId) && ownerId === String(user._id)) || (Boolean(creatorId) && creatorId === String(user._id));
  }
  return false;
};

module.exports = {
  protect,
  authorizeRoles,
  isTicketAccessible,
  isDeviceAccessible,
  httpError,
};
