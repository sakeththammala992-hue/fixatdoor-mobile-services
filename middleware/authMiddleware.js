// MEMBER 2 — BHANU PRAKASH (252U1R7057): Authentication middleware + ACCESS RULE.
// `protect` verifies the JWT and loads req.user. `authorizeRoles` restricts by
// role. `isTicketAccessible` is the server-side access rule used by every
// ticket controller action: admins see all tickets, technicians only their own.
const jwt = require('jsonwebtoken');
const User = require('../models/User');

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
      if (err.name === 'TokenExpiredError') return next(httpError(401, 'Token has expired. Please log in again'));
      return next(httpError(401, 'Invalid token'));
    }

    const user = await User.findById(decoded.id).select('-password');
    if (!user) return next(httpError(401, 'User belonging to this token no longer exists'));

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

/**
 * ACCESS RULE: can `user` view/modify `ticket`?
 * Admin -> yes (all tickets). Technician -> only when the ticket is assigned to them.
 * Enforced on the server for list AND single-ticket routes, so guessing/changing
 * another ticket's id in the URL cannot bypass it.
 */
const isTicketAccessible = (user, ticket) => {
  if (!user || !ticket) return false;
  if (user.role === 'admin') return true;
  const assignedId = ticket.assignedTechnician && ticket.assignedTechnician._id
    ? ticket.assignedTechnician._id
    : ticket.assignedTechnician;
  return String(assignedId) === String(user._id);
};

module.exports = { protect, authorizeRoles, isTicketAccessible, httpError };
