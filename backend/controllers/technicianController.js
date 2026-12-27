// Independent Technician Controller — Discovery, Onboarding, Verification, Availability & Location
const User = require('../../database/models/User');
const TechnicianProfile = require('../../database/models/TechnicianProfile');
const Review = require('../../database/models/Review');
const Booking = require('../../database/models/Booking');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');
const { createNotification } = require('../utils/notifications');

// GET /api/technicians — Public / Customer discovery (ONLY Verified & Active technicians)
const discoverTechnicians = asyncHandler(async (req, res) => {
  const filter = { verificationStatus: 'Verified', isAvailable: true };

  if (req.query.city) {
    const rx = new RegExp(String(req.query.city).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ city: rx }, { serviceAreas: rx }, { 'workspaceAddress.city': rx }];
  }
  if (req.query.brand) {
    filter.supportedBrands = new RegExp(String(req.query.brand).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (req.query.specialty) {
    filter.specialties = new RegExp(String(req.query.specialty).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (req.query.minRating) {
    filter.ratingAvg = { $gte: Number(req.query.minRating) || 0 };
  }
  if (req.query.maxPrice) {
    filter.serviceFee = { $lte: Number(req.query.maxPrice) || 999999 };
  }
  if (req.query.timeSlot) {
    filter.timeSlots = String(req.query.timeSlot);
  }

  let profiles = await TechnicianProfile.find(filter)
    .populate('user', 'name email phone isActive')
    .sort({ ratingAvg: -1, completedJobs: -1 });

  // Ensure linked user is active
  profiles = profiles.filter((p) => p.user && p.user.isActive !== false);

  // Exclude busy technicians if appointmentDate + timeSlot provided
  if (req.query.appointmentDate && req.query.timeSlot) {
    const busyBookings = await Booking.find({
      appointmentDate: String(req.query.appointmentDate),
      timeSlot: String(req.query.timeSlot),
      status: { $nin: ['Booking Completed', 'Booking Cancelled', 'Technician Rejected', 'Repair Not Possible'] },
      technician: { $ne: null },
    }).select('technician');
    const busySet = new Set(busyBookings.map((b) => String(b.technician)));
    profiles = profiles.filter((p) => !busySet.has(String(p.user._id)));
  }

  return res.status(200).json({
    success: true,
    count: profiles.length,
    data: { technicians: profiles },
  });
});

// GET /api/technicians/admin/all — ADMIN ONLY: view all technicians including Pending/Rejected/Suspended + docs
const listAllTechniciansAdmin = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.verificationStatus) filter.verificationStatus = req.query.verificationStatus;

  const profiles = await TechnicianProfile.find(filter)
    .select('+verificationDocuments')
    .populate('user', 'name email phone isActive createdAt')
    .sort({ createdAt: -1 });

  return res.status(200).json({
    success: true,
    count: profiles.length,
    data: { technicians: profiles },
  });
});

// GET /api/technicians/me — Technician gets own profile + verification docs
const getMyProfile = asyncHandler(async (req, res) => {
  let profile = await TechnicianProfile.findOne({ user: req.user._id })
    .select('+verificationDocuments')
    .populate('user', 'name email phone address isActive');
  if (!profile) {
    profile = await TechnicianProfile.create({ user: req.user._id });
    profile = await TechnicianProfile.findById(profile._id)
      .select('+verificationDocuments')
      .populate('user', 'name email phone address isActive');
  }
  return res.status(200).json({ success: true, data: { profile } });
});

// PUT /api/technicians/me — Technician updates own onboarding profile, workspace, coverage & schedule
const updateMyProfile = asyncHandler(async (req, res) => {
  const body = req.body || {};
  let profile = await TechnicianProfile.findOne({ user: req.user._id }).select('+verificationDocuments');
  if (!profile) profile = new TechnicianProfile({ user: req.user._id });

  const fields = ['bio', 'profilePhoto', 'city', 'isAvailable'];
  for (const f of fields) {
    if (body[f] !== undefined) profile[f] = body[f];
  }
  if (body.experienceYears !== undefined) profile.experienceYears = Math.max(0, Number(body.experienceYears) || 0);
  if (body.serviceFee !== undefined) profile.serviceFee = Math.max(0, Number(body.serviceFee) || 0);
  if (body.serviceRadiusKm !== undefined) profile.serviceRadiusKm = Math.min(100, Math.max(1, Number(body.serviceRadiusKm) || 10));
  if (body.workingHours !== undefined) profile.workingHours = String(body.workingHours).trim();
  if (body.workspaceName !== undefined) profile.workspaceName = String(body.workspaceName).trim();
  if (body.serviceLocation && typeof body.serviceLocation === 'object') {
    const sLat = Number(body.serviceLocation.lat);
    const sLng = Number(body.serviceLocation.lng);
    if (!Number.isNaN(sLat) && !Number.isNaN(sLng)) {
      profile.serviceLocation = { lat: sLat, lng: sLng };
    }
  }
  if (Array.isArray(body.pincodesCovered)) profile.pincodesCovered = body.pincodesCovered.map(String).filter(Boolean);
  if (Array.isArray(body.specialties)) profile.specialties = body.specialties.map(String).filter(Boolean);
  if (Array.isArray(body.supportedBrands)) profile.supportedBrands = body.supportedBrands.map(String).filter(Boolean);
  if (Array.isArray(body.serviceAreas)) profile.serviceAreas = body.serviceAreas.map(String).filter(Boolean);
  if (Array.isArray(body.workingDays)) profile.workingDays = body.workingDays.filter((d) => TechnicianProfile.WORKING_DAYS.includes(d));
  if (Array.isArray(body.timeSlots)) profile.timeSlots = body.timeSlots.map(String).filter(Boolean);
  if (body.workspaceAddress && typeof body.workspaceAddress === 'object') {
    profile.workspaceAddress = {
      addressLine: String(body.workspaceAddress.addressLine || '').trim(),
      landmark: String(body.workspaceAddress.landmark || '').trim(),
      city: String(body.workspaceAddress.city || '').trim(),
      pincode: String(body.workspaceAddress.pincode || '').trim(),
    };
  }
  if (Array.isArray(body.verificationDocuments)) {
    profile.verificationDocuments = body.verificationDocuments
      .filter((d) => d && d.docType)
      .slice(0, 5)
      .map((d) => ({
        docType: String(d.docType).trim(),
        referenceId: String(d.referenceId || '').trim(),
        documentUrl: String(d.documentUrl || '').trim(),
        uploadedAt: new Date(),
      }));
  }

  await profile.save();
  return res.status(200).json({
    success: true,
    message: 'Technician profile updated',
    data: { profile },
  });
});

// PATCH /api/technicians/me/location — Explicit opt-in location sharing for live collection/delivery
const updateMyLocation = asyncHandler(async (req, res) => {
  const { enabled, lat, lng } = req.body || {};
  const profile = await TechnicianProfile.findOne({ user: req.user._id });
  if (!profile) throw httpError(404, 'Technician profile not found');

  if (enabled !== undefined) profile.locationSharingEnabled = Boolean(enabled);
  if (profile.locationSharingEnabled && lat !== undefined && lng !== undefined) {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (Number.isNaN(nLat) || Number.isNaN(nLng)) throw httpError(400, 'Invalid coordinates');
    profile.currentLocation = { lat: nLat, lng: nLng, updatedAt: new Date() };
  } else if (!profile.locationSharingEnabled) {
    profile.currentLocation = { lat: null, lng: null, updatedAt: null };
  }

  await profile.save();
  return res.status(200).json({
    success: true,
    message: profile.locationSharingEnabled ? 'Location updated' : 'Location sharing disabled',
    data: { locationSharingEnabled: profile.locationSharingEnabled, currentLocation: profile.currentLocation },
  });
});

// GET /api/technicians/:id — Public profile + reviews (NO private verification documents!)
const getTechnicianPublicProfile = asyncHandler(async (req, res) => {
  const profile = await TechnicianProfile.findOne({
    $or: [{ _id: req.params.id }, { user: req.params.id }],
  }).populate('user', 'name email phone isActive');

  if (!profile || !profile.user) throw httpError(404, 'Technician not found');
  if (profile.verificationStatus !== 'Verified' && req.user?.role !== 'admin') {
    throw httpError(404, 'Technician is not verified');
  }

  const reviews = await Review.find({ technician: profile.user._id })
    .populate('customer', 'name')
    .sort({ createdAt: -1 })
    .limit(20);

  return res.status(200).json({
    success: true,
    data: { technician: profile, reviews },
  });
});

// PATCH /api/technicians/:id/verify — ADMIN ONLY: Approve / Reject / Suspend technician
const verifyTechnician = asyncHandler(async (req, res) => {
  const { status, notes } = req.body || {};
  if (!['Pending', 'Verified', 'Rejected', 'Suspended'].includes(status)) {
    throw httpError(400, 'Invalid verification status. Use Pending, Verified, Rejected, or Suspended.');
  }

  const profile = await TechnicianProfile.findById(req.params.id).populate('user', 'name email');
  if (!profile) throw httpError(404, 'Technician profile not found');

  profile.verificationStatus = status;
  if (notes !== undefined) profile.verificationNotes = String(notes).trim();
  if (status === 'Verified') {
    profile.verifiedAt = new Date();
    profile.verifiedBy = req.user._id;
    await User.findByIdAndUpdate(profile.user._id, { isActive: true });
  } else if (status === 'Suspended') {
    await User.findByIdAndUpdate(profile.user._id, { isActive: false });
  }
  await profile.save();

  await createNotification({
    recipient: profile.user._id,
    type: 'system',
    title: `Technician verification: ${status}`,
    message: notes
      ? `Your verification status is now ${status}. Note: ${String(notes).trim()}`
      : `Your technician account verification status has been updated to ${status}.`,
  });

  return res.status(200).json({
    success: true,
    message: `Technician ${status.toLowerCase()}`,
    data: { profile },
  });
});

module.exports = {
  discoverTechnicians,
  listAllTechniciansAdmin,
  getMyProfile,
  updateMyProfile,
  updateMyLocation,
  getTechnicianPublicProfile,
  verifyTechnician,
};
