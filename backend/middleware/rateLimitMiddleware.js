// Lightweight in-memory rate limiter for authentication endpoints (no extra npm dependency needed).
const createRateLimiter = ({ windowMs = 15 * 60 * 1000, max = 30, message = 'Too many requests, please try again later.' } = {}) => {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const interval = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now > entry.resetAt) hits.delete(key);
    }
  }, windowMs);
  if (interval.unref) interval.unref();

  return (req, res, next) => {
    // Allow test suites to bypass rate limiting when NODE_ENV === 'test'
    if (process.env.NODE_ENV === 'test') return next();
    const key = req.ip || req.connection?.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    if (entry.count > max) {
      return res.status(429).json({ success: false, message });
    }
    return next();
  };
};

module.exports = { createRateLimiter };
