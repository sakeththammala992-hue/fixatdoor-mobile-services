// FixAtDoor — Secure OTP Generation, HMAC-SHA256 Hashing, Expiration & Attempt Controls
const crypto = require('crypto');

const OTP_TTL_MINUTES = Number(process.env.OTP_TTL_MINUTES || 30);
const MAX_OTP_ATTEMPTS = Number(process.env.MAX_OTP_ATTEMPTS || 5);

const getOtpSecret = () => process.env.OTP_SECRET || process.env.JWT_SECRET || 'dev-otp-fallback-secret';

const generateSecureOTP = () => String(crypto.randomInt(100000, 1000000));

const hashOTP = (otp) =>
  crypto.createHmac('sha256', getOtpSecret()).update(String(otp).trim()).digest('hex');

const verifyHashedOTP = (candidateOtp, storedHash) => {
  if (!candidateOtp || !storedHash) return false;
  const candidateHash = hashOTP(candidateOtp);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(String(storedHash), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

const createOtpPayload = (ttlMinutes = OTP_TTL_MINUTES) => {
  const otp = generateSecureOTP();
  return {
    otp, // Only returned to customer/admin or notification channel; NEVER to technician
    otpHash: hashOTP(otp),
    otpExpiresAt: new Date(Date.now() + ttlMinutes * 60 * 1000),
    otpAttempts: 0,
    otpVerified: false,
  };
};

module.exports = {
  OTP_TTL_MINUTES,
  MAX_OTP_ATTEMPTS,
  generateSecureOTP,
  hashOTP,
  verifyHashedOTP,
  createOtpPayload,
};
