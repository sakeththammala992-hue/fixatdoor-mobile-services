// MEMBER 4 — SUKUMAR (252U1R7059): Centralized error handling.
// Every error response uses one JSON shape: { success: false, message, errors? }
// Status codes: 400 validation/business rule, 401 auth, 403 permission,
// 404 not found, 409 duplicate/conflict, 500 internal.

// Wrap async controllers so rejected promises reach errorHandler.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const notFound = (req, res, next) => {
  const err = new Error(`Route not found: ${req.method} ${req.originalUrl}`);
  err.statusCode = 404;
  return next(err);
};

// eslint-disable-next-line no-unused-vars -- Express requires the 4-arg signature
const errorHandler = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let errors;

  // Mongoose validation errors (required fields, IMEI format, enums, ...)
  if (err.name === 'ValidationError') {
    statusCode = 400;
    errors = Object.values(err.errors).map((e) => e.message);
    message = errors.join('; ');
  }

  // Mongoose bad ObjectId (e.g. /api/tickets/abc)
  if (err.name === 'CastError') {
    statusCode = 404;
    message = `Resource not found with id "${err.value}"`;
  }

  // MongoDB duplicate key (unique email / IMEI / ticketNumber)
  if (err.code === 11000) {
    statusCode = 409;
    const field = err.keyPattern ? Object.keys(err.keyPattern)[0] : 'field';
    const value = err.keyValue ? Object.values(err.keyValue)[0] : '';
    const labels = { imei: 'IMEI', email: 'Email' };
    message = field === 'imei'
      ? `A device with IMEI "${value}" already exists. IMEI numbers must be unique.`
      : `${labels[field] || field} "${value}" is already in use`;
  }

  // JWT problems
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = err.name === 'TokenExpiredError' ? 'Token has expired. Please log in again' : 'Invalid token';
  }

  if (statusCode >= 500) console.error('Server error:', err);
  return res.status(statusCode).json({ success: false, message, ...(errors ? { errors } : {}) });
};

module.exports = { asyncHandler, notFound, errorHandler };
