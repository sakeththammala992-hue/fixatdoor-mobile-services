// Marketplace Controller — Platform Commission Config, Reviews/Ratings & Complaints/Disputes
const PlatformConfig = require('../../database/models/PlatformConfig');
const Review = require('../../database/models/Review');
const Complaint = require('../../database/models/Complaint');
const Booking = require('../../database/models/Booking');
const TechnicianProfile = require('../../database/models/TechnicianProfile');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');

// GET /api/marketplace/config — Public safe config (commission %, platform name, booking fee)
const getPlatformConfig = asyncHandler(async (req, res) => {
  let cfg = await PlatformConfig.findOne({ key: 'default' });
  if (!cfg) cfg = await PlatformConfig.create({ key: 'default' });
  return res.status(200).json({ success: true, data: { config: cfg } });
});

// PUT /api/marketplace/config — ADMIN ONLY: update commission rate & fees
const updatePlatformConfig = asyncHandler(async (req, res) => {
  const { commissionPercent, defaultBookingFee, supportEmail, supportPhone, platformName } = req.body || {};
  let cfg = await PlatformConfig.findOne({ key: 'default' });
  if (!cfg) cfg = new PlatformConfig({ key: 'default' });

  if (commissionPercent !== undefined) {
    const pct = Number(commissionPercent);
    if (Number.isNaN(pct) || pct < 0 || pct > 50) {
      throw httpError(400, 'Commission percentage must be between 0 and 50');
    }
    cfg.commissionPercent = pct;
  }
  if (defaultBookingFee !== undefined) cfg.defaultBookingFee = Math.max(0, Number(defaultBookingFee) || 0);
  if (supportEmail !== undefined) cfg.supportEmail = String(supportEmail).trim();
  if (supportPhone !== undefined) cfg.supportPhone = String(supportPhone).trim();
  if (platformName !== undefined && String(platformName).trim()) cfg.platformName = String(platformName).trim();
  cfg.updatedBy = req.user._id;
  await cfg.save();

  return res.status(200).json({ success: true, message: 'Platform settings updated', data: { config: cfg } });
});

// POST /api/marketplace/reviews — Customer rates technician ONLY after Delivered/Booking Completed
const createReview = asyncHandler(async (req, res) => {
  const { bookingId, rating, serviceQuality = 5, comment = '' } = req.body || {};
  if (!bookingId || !rating) throw httpError(400, 'bookingId and rating are required');

  const booking = await Booking.findById(bookingId);
  if (!booking) throw httpError(404, 'Booking not found');
  if (String(booking.customer) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. You can only review your own completed bookings');
  }
  if (!['Delivered', 'Booking Completed'].includes(booking.status)) {
    throw httpError(400, 'You can only review a booking after delivery is completed');
  }
  if (!booking.technician) throw httpError(400, 'No technician assigned to review');

  const existing = await Review.findOne({ booking: booking._id });
  if (existing) throw httpError(409, 'You have already reviewed this booking');

  const review = await Review.create({
    booking: booking._id,
    customer: req.user._id,
    technician: booking.technician,
    rating: Math.min(5, Math.max(1, Number(rating))),
    serviceQuality: Math.min(5, Math.max(1, Number(serviceQuality))),
    comment: String(comment).trim(),
  });

  // Update technician average rating
  const all = await Review.find({ technician: booking.technician }).select('rating');
  const avg = all.reduce((s, r) => s + r.rating, 0) / Math.max(1, all.length);
  await TechnicianProfile.findOneAndUpdate(
    { user: booking.technician },
    { ratingAvg: Math.round(avg * 10) / 10, ratingCount: all.length }
  );

  return res.status(201).json({ success: true, message: 'Thank you for your review!', data: { review } });
});

// POST /api/marketplace/complaints — Customer files a complaint/dispute
const createComplaint = asyncHandler(async (req, res) => {
  const { bookingId, subject, description, evidenceImages = [] } = req.body || {};
  if (!bookingId || !subject || !description) {
    throw httpError(400, 'bookingId, subject, and description are required');
  }
  const booking = await Booking.findById(bookingId);
  if (!booking) throw httpError(404, 'Booking not found');
  if (String(booking.customer) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. You can only file complaints for your own bookings');
  }

  const complaint = await Complaint.create({
    booking: booking._id,
    customer: req.user._id,
    technician: booking.technician || null,
    subject: String(subject).trim(),
    description: String(description).trim(),
    evidenceImages: Array.isArray(evidenceImages) ? evidenceImages.slice(0, 4) : [],
  });

  return res.status(201).json({ success: true, message: 'Complaint submitted for admin review', data: { complaint } });
});

// GET /api/marketplace/complaints — Admin sees all; Customer sees own
const getComplaints = asyncHandler(async (req, res) => {
  const filter = req.user.role === 'admin' ? {} : { customer: req.user._id };
  const complaints = await Complaint.find(filter)
    .populate('booking', 'bookingNumber status')
    .populate('customer', 'name email')
    .populate('technician', 'name email')
    .sort({ createdAt: -1 });
  return res.status(200).json({ success: true, count: complaints.length, data: { complaints } });
});

// PATCH /api/marketplace/complaints/:id — ADMIN ONLY: resolve dispute
const resolveComplaint = asyncHandler(async (req, res) => {
  const { status, resolutionNotes = '', refundAmount = 0 } = req.body || {};
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) throw httpError(404, 'Complaint not found');

  if (status && ['Open', 'Under Review', 'Resolved', 'Closed'].includes(status)) complaint.status = status;
  complaint.resolutionNotes = String(resolutionNotes).trim();
  complaint.refundAmount = Math.max(0, Number(refundAmount) || 0);
  if (['Resolved', 'Closed'].includes(complaint.status)) {
    complaint.resolvedBy = req.user._id;
    complaint.resolvedAt = new Date();
  }
  await complaint.save();
  return res.status(200).json({ success: true, message: 'Complaint updated', data: { complaint } });
});

module.exports = {
  getPlatformConfig,
  updatePlatformConfig,
  createReview,
  createComplaint,
  getComplaints,
  resolveComplaint,
};
