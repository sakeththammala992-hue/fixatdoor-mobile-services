// Marketplace Booking Controller — Full 19-stage forward-only lifecycle,
// atomic technician acceptance, double-booking prevention, OTP collection & delivery,
// repair estimate approval, commission calculation, messaging & live operations.
const Booking = require('../../database/models/Booking');
const Device = require('../../database/models/Device');
const User = require('../../database/models/User');
const TechnicianProfile = require('../../database/models/TechnicianProfile');
const PlatformConfig = require('../../database/models/PlatformConfig');
const Message = require('../../database/models/Message');
const Invoice = require('../../database/models/Invoice');
const Wallet = require('../../database/models/Wallet');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { httpError } = require('../middleware/authMiddleware');
const {
  BOOKING_STAGES,
  EXCEPTION_STATES,
  validateMarketplaceTransition,
  generateOTP,
} = require('../utils/marketplaceLifecycle');
const {
  MAX_OTP_ATTEMPTS,
  createOtpPayload,
  verifyHashedOTP,
} = require('../utils/otpHelper');
const { creditTechnicianWalletForBooking, DEFAULT_COMMISSION_PERCENT } = require('../utils/walletService');
const { createNotification } = require('../utils/notifications');
const { haversineKm, findEligibleNearbyTechnicians } = require('../utils/geoMatching');
const { notifyAdmins } = require('../utils/autoAssignScheduler');

const getConfig = async () => {
  let cfg = await PlatformConfig.findOne({ key: 'default' });
  if (!cfg) cfg = await PlatformConfig.create({ key: 'default' });
  return cfg;
};

const isBookingVisibleToUser = (user, booking) => {
  if (!user || !booking) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'customer') return String(booking.customer?._id || booking.customer) === String(user._id);
  if (user.role === 'technician') {
    const techId = booking.technician?._id || booking.technician;
    if (techId && String(techId) === String(user._id)) return true;
    // Allow verified technicians to inspect open/unassigned REQUESTED jobs
    if (!techId && ['REQUESTED', 'Booking Requested'].includes(booking.status) && booking.assignmentStatus === 'WAITING_FOR_TECHNICIAN') {
      return true;
    }
  }
  return false;
};

/** Hide customer's precise address & phone from technicians who have NOT accepted/been assigned yet. */
const sanitizeOpenBookingForTech = (bookingObj, techProfile) => {
  const b = typeof bookingObj.toObject === 'function' ? bookingObj.toObject() : { ...bookingObj };
  const techLat = techProfile?.serviceLocation?.lat ?? techProfile?.currentLocation?.lat ?? null;
  const techLng = techProfile?.serviceLocation?.lng ?? techProfile?.currentLocation?.lng ?? null;
  const distanceKm = haversineKm(b.serviceAddress?.lat, b.serviceAddress?.lng, techLat, techLng);

  b.distanceKm = distanceKm;
  b.estimatedServiceFee = techProfile?.serviceFee ?? 199;
  b.serviceAddress = {
    area: b.serviceAddress?.area || '',
    city: b.serviceAddress?.city || '',
    pincode: b.serviceAddress?.pincode || '',
  };
  if (b.customer) {
    b.customer = { _id: b.customer._id || b.customer, name: 'Customer' };
  }
  return b;
};

const populateBooking = (q, includeOtpForCustomer = false) => {
  if (includeOtpForCustomer) q = q.select('+collectionDetails.otp +deliveryDetails.otp');
  return q
    .populate('customer', 'name email phone address')
    .populate('device')
    .populate('technician', 'name email phone')
    .populate('statusHistory.updatedBy', 'name role');
};

const pushHistory = (booking, newStatus, userId, notes = '', extra = {}) => {
  const prev = booking.status;
  booking.status = newStatus;
  booking.statusHistory.push({
    previousStatus: prev,
    newStatus,
    updatedBy: userId,
    updatedAt: new Date(),
    notes: String(notes || '').trim(),
    location: extra.location || { lat: null, lng: null },
    images: extra.images || [],
    notificationSent: Boolean(extra.notificationSent),
  });
};

// Helper: verify technician is verified, active, and free for the slot
const ensureTechAvailable = async (techUserId, appointmentDate, timeSlot, excludeBookingId = null) => {
  const profile = await TechnicianProfile.findOne({ user: techUserId }).populate('user', 'name isActive role');
  if (!profile || !profile.user || profile.user.role !== 'technician') {
    throw httpError(400, 'Selected technician does not exist');
  }
  if (profile.verificationStatus !== 'Verified' || profile.user.isActive === false || !profile.isAvailable) {
    throw httpError(400, 'Selected technician is not verified or currently unavailable');
  }
  const conflictFilter = {
    technician: techUserId,
    appointmentDate,
    timeSlot,
    status: { $nin: ['Booking Completed', 'Booking Cancelled', 'Technician Rejected', 'Repair Not Possible'] },
  };
  if (excludeBookingId) conflictFilter._id = { $ne: excludeBookingId };
  const conflict = await Booking.findOne(conflictFilter);
  if (conflict) {
    throw httpError(409, 'Selected technician already has a booking in that date and time slot');
  }
  return profile;
};

// Helper: auto-match best verified available technician by city/brand/specialty/rating
const findBestTechnician = async ({ city, brand, specialty, appointmentDate, timeSlot }) => {
  const filter = { verificationStatus: 'Verified', isAvailable: true };
  let candidates = await TechnicianProfile.find(filter)
    .populate('user', 'name isActive')
    .sort({ ratingAvg: -1, completedJobs: -1 });
  candidates = candidates.filter((c) => c.user && c.user.isActive !== false);

  const busy = await Booking.find({
    appointmentDate,
    timeSlot,
    status: { $nin: ['Booking Completed', 'Booking Cancelled', 'Technician Rejected', 'Repair Not Possible'] },
    technician: { $ne: null },
  }).select('technician');
  const busySet = new Set(busy.map((b) => String(b.technician)));
  candidates = candidates.filter((c) => !busySet.has(String(c.user._id)));
  if (!candidates.length) return null;

  // Score candidates
  candidates.sort((a, b) => {
    const score = (c) => {
      let s = (c.ratingAvg || 0) * 2;
      if (city && (c.city || '').toLowerCase() === city.toLowerCase()) s += 5;
      if (city && (c.serviceAreas || []).some((a) => a.toLowerCase().includes(city.toLowerCase()))) s += 4;
      if (brand && (c.supportedBrands || []).some((br) => br.toLowerCase() === brand.toLowerCase())) s += 4;
      if (specialty && (c.specialties || []).some((sp) => sp.toLowerCase().includes(specialty.toLowerCase()))) s += 5;
      return s;
    };
    return score(b) - score(a);
  });
  return candidates[0];
};

// POST /api/bookings — Customer submits repair request; broadcasts to nearby verified technicians
// with a 2-hour acceptance window (NO manual technician selection or immediate assignment).
const createBooking = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const {
    device: deviceId,
    serviceCategory,
    problemDescription,
    deviceCondition,
    additionalInstructions,
    deviceImages,
    serviceAddress,
    appointmentDate,
    timeSlot,
    serviceType,
  } = body;

  if (!deviceId || !serviceCategory || !problemDescription || !appointmentDate || !timeSlot) {
    throw httpError(400, 'device, serviceCategory, problemDescription, appointmentDate, and timeSlot are required');
  }
  if (!serviceAddress || !serviceAddress.contactName || !serviceAddress.phoneNumber || !serviceAddress.addressLine) {
    throw httpError(400, 'Complete service address (contactName, phoneNumber, addressLine) is required');
  }
  const lat = Number(serviceAddress.lat);
  const lng = Number(serviceAddress.lng);
  if (
    serviceAddress.lat === undefined || serviceAddress.lat === null || serviceAddress.lat === '' ||
    serviceAddress.lng === undefined || serviceAddress.lng === null || serviceAddress.lng === '' ||
    Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180
  ) {
    throw httpError(400, 'Please select your exact location on the map (valid latitude and longitude required)');
  }

  const deviceDoc = await Device.findById(deviceId);
  if (!deviceDoc) throw httpError(404, 'Device not found');
  if (req.user.role === 'customer') {
    const owns =
      String(deviceDoc.customer || '') === String(req.user._id) ||
      String(deviceDoc.createdBy || '') === String(req.user._id);
    if (!owns) throw httpError(403, 'Forbidden. You can only book repairs for your own devices');
  }

  // Prevent duplicate active customer booking for exact same device + slot
  const dup = await Booking.findOne({
    customer: req.user._id,
    device: deviceDoc._id,
    appointmentDate: String(appointmentDate),
    timeSlot: String(timeSlot),
    status: { $nin: ['Booking Cancelled', 'Booking Completed'] },
  });
  if (dup) {
    throw httpError(409, 'You already have an active booking for this device in the selected slot');
  }

  const cfg = await getConfig();
  const now = new Date();
  const deadline = new Date(now.getTime() + 2 * 60 * 60 * 1000); // Exactly 2 hours

  const booking = await Booking.create({
    customer: req.user._id,
    device: deviceDoc._id,
    technician: null,
    assignmentMode: 'nearby_broadcast',
    assignmentStatus: 'WAITING_FOR_TECHNICIAN',
    requestCreatedAt: now,
    autoAssignDeadline: deadline,
    serviceCategory: String(serviceCategory).trim(),
    problemDescription: String(problemDescription).trim(),
    deviceCondition: String(deviceCondition || '').trim(),
    additionalInstructions: String(additionalInstructions || '').trim(),
    deviceImages: Array.isArray(deviceImages) ? deviceImages.slice(0, 4) : [],
    serviceAddress: {
      contactName: String(serviceAddress.contactName).trim(),
      phoneNumber: String(serviceAddress.phoneNumber).trim(),
      addressLine: String(serviceAddress.addressLine).trim(),
      landmark: String(serviceAddress.landmark || '').trim(),
      area: String(serviceAddress.area || '').trim(),
      city: String(serviceAddress.city || '').trim(),
      pincode: String(serviceAddress.pincode || '').trim(),
      lat,
      lng,
    },
    appointmentDate: String(appointmentDate),
    timeSlot: String(timeSlot),
    serviceType: serviceType === 'Technician Visit' ? 'Technician Visit' : 'Doorstep Pickup & Delivery',
    status: 'REQUESTED',
    collectionDetails: {
      otp: generateOTP(),
      receiptNumber: `COL-${Date.now().toString(36).toUpperCase().slice(-6)}`,
    },
    deliveryDetails: {
      otp: generateOTP(),
    },
    payment: {
      bookingFee: cfg.defaultBookingFee || 0,
      commissionPercent: cfg.commissionPercent,
      invoiceNumber: `INV-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase().slice(-5)}`,
    },
    statusHistory: [
      {
        previousStatus: '',
        newStatus: 'REQUESTED',
        updatedBy: req.user._id,
        notes: 'Repair request submitted. Broadcasting to nearby verified technicians (2-hour window).',
        location: { lat, lng },
        notificationSent: true,
      },
    ],
  });

  // Broadcast to eligible nearby verified technicians (without exposing precise street address/phone)
  const eligible = await findEligibleNearbyTechnicians(booking, deviceDoc);
  if (eligible.length) {
    booking.notifiedTechnicians = eligible.map((c) => c.profile.user._id);
    await booking.save();

    await Promise.all(
      eligible.map((c) =>
        createNotification({
          recipient: c.profile.user._id,
          type: 'assignment',
          title: `New Repair Request (${booking.bookingNumber})`,
          message: `${deviceDoc.brand} ${deviceDoc.model} (${booking.serviceCategory}) · ${
            c.distanceKm !== null ? `~${c.distanceKm} km away` : serviceAddress.city || 'Nearby'
          } · Slot: ${appointmentDate} (${timeSlot})`,
        })
      )
    );
  }

  await createNotification({
    recipient: req.user._id,
    type: 'booking',
    title: `Repair Request Submitted (${booking.bookingNumber})`,
    message: 'Your repair request has been submitted. We are notifying nearby technicians. You will be notified as soon as a technician accepts your request.',
  });

  const populated = await populateBooking(Booking.findById(booking._id), true);
  return res.status(201).json({
    success: true,
    message: 'Your repair request has been submitted. We are notifying nearby technicians. You will be notified as soon as a technician accepts your request.',
    data: {
      booking: populated,
      notifiedTechniciansCount: eligible.length,
    },
  });
});

// GET /api/bookings — Role-scoped listing
const getBookings = asyncHandler(async (req, res) => {
  const filter = {};
  let techProfile = null;
  const isOpenScope = req.user.role === 'technician' && ['open', 'available'].includes(req.query.scope);

  if (req.user.role === 'customer') {
    filter.customer = req.user._id;
  } else if (req.user.role === 'technician') {
    if (isOpenScope) {
      techProfile = await TechnicianProfile.findOne({ user: req.user._id });
      if (!techProfile || techProfile.verificationStatus !== 'Verified' || !techProfile.isAvailable) {
        return res.status(200).json({ success: true, count: 0, data: { bookings: [] } });
      }
      filter.technician = null;
      filter.assignmentStatus = 'WAITING_FOR_TECHNICIAN';
      filter.status = { $in: ['REQUESTED', 'Booking Requested'] };
      filter['rejectedBy.technician'] = { $ne: req.user._id };
    } else {
      filter.technician = req.user._id;
    }
  } else {
    if (req.query.technician) filter.technician = req.query.technician;
    if (req.query.customer) filter.customer = req.query.customer;
  }

  if (req.query.status && !isOpenScope) filter.status = req.query.status;
  if (req.query.paymentStatus) filter['payment.status'] = req.query.paymentStatus;
  if (req.query.city) filter['serviceAddress.city'] = new RegExp(String(req.query.city).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (req.query.date) filter.appointmentDate = String(req.query.date);

  const includeOtp = req.user.role === 'customer' || req.user.role === 'admin';
  let bookings = await populateBooking(Booking.find(filter), includeOtp).sort({ createdAt: -1 }).limit(200);

  // Filter open requests by technician's coverage radius OR city/area/pincode & strip private details
  if (isOpenScope) {
    const techLat = techProfile.serviceLocation?.lat ?? techProfile.currentLocation?.lat ?? null;
    const techLng = techProfile.serviceLocation?.lng ?? techProfile.currentLocation?.lng ?? null;
    const radiusKm = Number(techProfile.serviceRadiusKm || 15);
    const techCity = String(techProfile.city || techProfile.workspaceAddress?.city || '').trim().toLowerCase();

    bookings = bookings
      .filter((b) => {
        const wasNotified = (b.notifiedTechnicians || []).some((id) => String(id) === String(req.user._id));
        if (wasNotified) return true;

        const dist = haversineKm(b.serviceAddress?.lat, b.serviceAddress?.lng, techLat, techLng);
        const bCity = String(b.serviceAddress?.city || '').trim().toLowerCase();
        const bArea = String(b.serviceAddress?.area || '').trim().toLowerCase();
        const bPin = String(b.serviceAddress?.pincode || '').trim();

        const cityMatch = Boolean(techCity && bCity && techCity === bCity);
        const areaMatch = Boolean(
          (bCity && (techProfile.serviceAreas || []).some((a) => a.toLowerCase().includes(bCity))) ||
          (bArea && (techProfile.serviceAreas || []).some((a) => a.toLowerCase().includes(bArea)))
        );
        const pinMatch = Boolean(bPin && (techProfile.pincodesCovered || []).includes(bPin));

        if (dist !== null) {
          return dist <= radiusKm || cityMatch || areaMatch || pinMatch;
        }
        if (techCity && bCity) {
          return cityMatch || areaMatch || pinMatch;
        }
        return true;
      })
      .map((b) => sanitizeOpenBookingForTech(b, techProfile));
  }

  return res.status(200).json({
    success: true,
    count: bookings.length,
    data: { bookings },
  });
});

// GET /api/bookings/:id
const getBookingById = asyncHandler(async (req, res) => {
  const includeOtp = req.user.role === 'customer' || req.user.role === 'admin';
  let booking = await populateBooking(Booking.findById(req.params.id), includeOtp);
  if (!booking) throw httpError(404, 'Booking not found');
  if (!isBookingVisibleToUser(req.user, booking)) {
    throw httpError(403, 'Forbidden. You do not have access to this booking');
  }

  // If technician is viewing an unaccepted open request, sanitize private address & contact info
  if (req.user.role === 'technician' && !booking.technician) {
    const prof = await TechnicianProfile.findOne({ user: req.user._id });
    booking = sanitizeOpenBookingForTech(booking, prof);
  }

  // Attach technician public info & live location ONLY if location sharing is explicitly enabled
  let technicianInfo = null;
  if (booking.technician) {
    const prof = await TechnicianProfile.findOne({ user: booking.technician._id || booking.technician })
      .populate('user', 'name phone');
    if (prof) {
      technicianInfo = {
        id: prof._id,
        name: prof.user?.name,
        phone: prof.user?.phone,
        profilePhoto: prof.profilePhoto,
        ratingAvg: prof.ratingAvg,
        ratingCount: prof.ratingCount,
        experienceYears: prof.experienceYears,
        workspaceCity: prof.workspaceAddress?.city || prof.city,
        verificationStatus: prof.verificationStatus,
        locationSharingEnabled: prof.locationSharingEnabled,
        currentLocation: prof.locationSharingEnabled ? prof.currentLocation : null,
      };
    }
  }

  return res.status(200).json({ success: true, data: { booking, technicianInfo } });
});

// POST /api/bookings/:id/accept — ATOMIC acceptance prevents 2 technicians grabbing the same booking
const acceptBooking = asyncHandler(async (req, res) => {
  const prof = await TechnicianProfile.findOne({ user: req.user._id });
  if (!prof || prof.verificationStatus !== 'Verified' || !prof.isAvailable) {
    throw httpError(403, 'Only verified, available technicians can accept repair requests');
  }

  const target = await Booking.findById(req.params.id);
  if (!target) throw httpError(404, 'Booking not found');

  // Check slot conflict
  await ensureTechAvailable(req.user._id, target.appointmentDate, target.timeSlot, target._id);

  const now = new Date();
  // Atomic conditional update: succeeds ONLY if still WAITING_FOR_TECHNICIAN & unassigned
  const updated = await Booking.findOneAndUpdate(
    {
      _id: target._id,
      assignmentStatus: 'WAITING_FOR_TECHNICIAN',
      technician: null,
      status: { $in: ['REQUESTED', 'Booking Requested'] },
    },
    {
      $set: {
        technician: req.user._id,
        status: 'Technician Accepted',
        assignmentStatus: 'ACCEPTED',
        acceptedAt: now,
        assignedAt: now,
        assignmentAcknowledged: true,
        assignmentAcknowledgedAt: now,
      },
      $push: {
        statusHistory: {
          previousStatus: target.status,
          newStatus: 'Technician Accepted',
          updatedBy: req.user._id,
          updatedAt: now,
          notes: 'Technician accepted nearby repair request',
          notificationSent: true,
        },
      },
    },
    { new: true }
  );

  if (!updated) {
    throw httpError(409, 'This repair request has already been accepted or assigned to another technician');
  }

  prof.acceptedJobs = (prof.acceptedJobs || 0) + 1;
  await prof.save();

  await Promise.all([
    createNotification({
      recipient: updated.customer,
      type: 'repair',
      title: `Technician Accepted (${updated.bookingNumber})`,
      message: `${req.user.name} accepted your repair request and will coordinate device collection.`,
    }),
    notifyAdmins({
      title: `Booking Accepted (${updated.bookingNumber})`,
      message: `${req.user.name} accepted nearby request ${updated.bookingNumber}.`,
    }),
  ]);

  const populated = await populateBooking(Booking.findById(updated._id), false);
  return res.status(200).json({ success: true, message: 'Repair request accepted', data: { booking: populated } });
});

// POST /api/bookings/:id/reject — Technician rejects open request OR assigned job without cancelling booking
const rejectBooking = asyncHandler(async (req, res) => {
  const { reason = '' } = req.body || {};
  const prof = await TechnicianProfile.findOne({ user: req.user._id });
  if (!prof || prof.verificationStatus !== 'Verified') {
    throw httpError(403, 'Only verified technicians can respond to requests');
  }

  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');

  const isAssignedToMe = booking.technician && String(booking.technician) === String(req.user._id);
  const isOpenRequest = !booking.technician && booking.assignmentStatus === 'WAITING_FOR_TECHNICIAN';

  if (!isAssignedToMe && !isOpenRequest) {
    throw httpError(403, 'Forbidden. This booking is assigned to another technician');
  }

  const alreadyRejected = (booking.rejectedBy || []).some(
    (r) => String(r.technician) === String(req.user._id)
  );
  if (!alreadyRejected) {
    booking.rejectedBy.push({
      technician: req.user._id,
      reason: String(reason || 'Declined by technician').trim(),
      rejectedAt: new Date(),
    });
  }

  if (isAssignedToMe) {
    // Return assigned job back to open request pool without cancelling customer's booking
    booking.technician = null;
    booking.assignmentStatus = 'WAITING_FOR_TECHNICIAN';
    booking.assignmentAcknowledged = false;
    pushHistory(
      booking,
      'REQUESTED',
      req.user._id,
      `Technician declined assignment${reason ? `: ${String(reason).trim()}` : ''}. Returned to nearby pool.`,
      { notificationSent: true }
    );
    await createNotification({
      recipient: booking.customer,
      type: 'system',
      title: `Re-notifying Nearby Technicians (${booking.bookingNumber})`,
      message: 'The previous technician could not proceed. Your request remains active for other nearby technicians.',
    });
  }

  await booking.save();
  await TechnicianProfile.findOneAndUpdate({ user: req.user._id }, { $inc: { rejectedJobs: 1 } });

  return res.status(200).json({
    success: true,
    message: 'Request declined. Booking remains open for other eligible technicians.',
    data: { bookingId: booking._id },
  });
});

// POST /api/bookings/:id/acknowledge — Technician acknowledges an AUTO_ASSIGNED job
const acknowledgeAssignment = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (String(booking.technician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. You can only acknowledge bookings assigned to you');
  }
  booking.assignmentAcknowledged = true;
  booking.assignmentAcknowledgedAt = new Date();
  booking.statusHistory.push({
    previousStatus: booking.status,
    newStatus: booking.status,
    updatedBy: req.user._id,
    updatedAt: new Date(),
    notes: 'Technician acknowledged auto-assigned job',
    notificationSent: true,
  });
  await booking.save();

  await createNotification({
    recipient: booking.customer,
    type: 'repair',
    title: `Assignment Acknowledged (${booking.bookingNumber})`,
    message: `${req.user.name} has acknowledged your repair assignment and will proceed with collection.`,
  });

  const populated = await populateBooking(Booking.findById(booking._id), false);
  return res.status(200).json({ success: true, message: 'Assignment acknowledged', data: { booking: populated } });
});

// POST /api/bookings/:id/assign — ADMIN ONLY: manual assign/reassign or auto-match
const assignBookingAdmin = asyncHandler(async (req, res) => {
  const { technicianId, autoMatch } = req.body || {};
  const booking = await Booking.findById(req.params.id).populate('device');
  if (!booking) throw httpError(404, 'Booking not found');

  let prof;
  if (autoMatch) {
    prof = await findBestTechnician({
      city: booking.serviceAddress?.city || '',
      brand: booking.device?.brand,
      specialty: booking.serviceCategory,
      appointmentDate: booking.appointmentDate,
      timeSlot: booking.timeSlot,
    });
    if (!prof) throw httpError(404, 'No verified available technician found for this slot');
  } else {
    if (!technicianId) throw httpError(400, 'technicianId or autoMatch=true is required');
    prof = await ensureTechAvailable(technicianId, booking.appointmentDate, booking.timeSlot, booking._id);
  }

  booking.technician = prof.user._id;
  booking.assignmentMode = autoMatch ? 'auto_match' : 'admin';
  pushHistory(booking, 'Technician Assigned', req.user._id, `Assigned to ${prof.user.name}`, { notificationSent: true });
  await booking.save();

  await createNotification({
    recipient: prof.user._id,
    type: 'assignment',
    title: `New Assignment (${booking.bookingNumber})`,
    message: `Admin assigned booking ${booking.bookingNumber} (${booking.device?.brand} ${booking.device?.model}) to you.`,
  });

  const populated = await populateBooking(Booking.findById(booking._id), true);
  return res.status(200).json({ success: true, message: 'Technician assigned', data: { booking: populated } });
});

// PATCH /api/bookings/:id/status — Forward-only status transition with strict RBAC
const updateBookingStatus = asyncHandler(async (req, res) => {
  if (req.user.role === 'customer') {
    throw httpError(403, 'Forbidden. Customers cannot update booking repair status');
  }

  const { status, notes, images, location, allowException } = req.body || {};
  if (!status) throw httpError(400, 'status is required');

  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');

  if (req.user.role === 'technician' && String(booking.technician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. Technicians can only update bookings assigned to them');
  }

  // Technicians MUST use OTP endpoints for Device Collected & Delivered
  if (req.user.role === 'technician' && ['Device Collected', 'DEVICE_COLLECTED'].includes(status)) {
    throw httpError(400, 'Use POST /api/bookings/:id/verify-collection with customer OTP to confirm collection');
  }
  if (req.user.role === 'technician' && ['Delivered', 'DELIVERED'].includes(status)) {
    throw httpError(400, 'Use POST /api/bookings/:id/verify-delivery with customer OTP to confirm delivery');
  }
  if (['Repair In Progress', 'REPAIRING'].includes(status) && booking.estimate?.status !== 'Approved' && req.user.role === 'technician') {
    throw httpError(400, 'Customer must approve the repair estimate before starting repair');
  }
  if (['Out For Delivery', 'OUT_FOR_DELIVERY', 'DELIVERY_OTP_PENDING'].includes(status) && booking.invoice && booking.payment?.status !== 'Paid') {
    throw httpError(400, 'Invoice payment must be Paid before marking Out For Delivery');
  }

  const isException = EXCEPTION_STATES.includes(status) || ['QUOTATION_REJECTED', 'CANCELLED'].includes(status);
  if (isException && (!notes || !String(notes).trim())) {
    throw httpError(400, 'A documented reason (notes) is required for exception states');
  }

  const check = validateMarketplaceTransition(booking.status, status, {
    allowException: Boolean(allowException) && isException,
    isAdmin: req.user.role === 'admin',
  });
  if (!check.valid) throw httpError(400, check.message);

  if (status === 'Received At Technician Workspace') booking.workspaceReceiptAt = new Date();
  if (status === 'Out For Delivery') booking.deliveryDetails.outForDeliveryAt = new Date();
  if (status === 'Quality Check') booking.qualityCheckPassed = true;
  if (status === 'Booking Completed' && booking.technician) {
    await TechnicianProfile.findOneAndUpdate({ user: booking.technician }, { $inc: { completedJobs: 1 } });
  }
  if (isException) booking.exceptionReason = String(notes).trim();

  pushHistory(booking, status, req.user._id, notes || '', {
    images: Array.isArray(images) ? images.slice(0, 4) : [],
    location: location && location.lat !== undefined ? { lat: Number(location.lat), lng: Number(location.lng) } : undefined,
    notificationSent: true,
  });
  await booking.save();

  await createNotification({
    recipient: booking.customer,
    type: 'repair',
    title: `Booking Update: ${status} (${booking.bookingNumber})`,
    message: notes ? `${status} — ${String(notes).trim()}` : `Your booking ${booking.bookingNumber} is now: ${status}.`,
  });

  const populated = await populateBooking(Booking.findById(booking._id), req.user.role === 'admin');
  return res.status(200).json({ success: true, message: `Status updated to ${status}`, data: { booking: populated } });
});

// POST /api/bookings/:id/generate-collection-otp — Generate/refresh hashed time-limited collection OTP
const generateCollectionOTP = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');

  const isTech = req.user.role === 'technician' && String(booking.technician) === String(req.user._id);
  const isCust = req.user.role === 'customer' && String(booking.customer) === String(req.user._id);
  if (req.user.role !== 'admin' && !isTech && !isCust) {
    throw httpError(403, 'Forbidden');
  }

  const payload = createOtpPayload();
  booking.collectionDetails.otp = payload.otp;
  booking.collectionDetails.otpHash = payload.otpHash;
  booking.collectionDetails.otpExpiresAt = payload.otpExpiresAt;
  booking.collectionDetails.otpAttempts = 0;
  booking.collectionDetails.otpVerified = false;
  await booking.save();

  await createNotification({
    recipient: booking.customer,
    type: 'repair',
    title: `Collection OTP (${booking.bookingNumber})`,
    message: `Your device collection OTP is ${payload.otp}. Share it only with the technician at pickup.`,
  });

  const responseData = { otpExpiresAt: payload.otpExpiresAt };
  if (req.user.role === 'customer' || req.user.role === 'admin') {
    responseData.otp = payload.otp;
  }
  return res.status(200).json({ success: true, message: 'Collection OTP generated', data: responseData });
});

// POST /api/bookings/:id/verify-collection — OTP verification for device collection
const verifyCollectionOTP = asyncHandler(async (req, res) => {
  const { otp, conditionNotes, photos } = req.body || {};
  if (!otp) throw httpError(400, 'Collection OTP is required');

  const booking = await Booking.findById(req.params.id).select('+collectionDetails.otp +collectionDetails.otpHash');
  if (!booking) throw httpError(404, 'Booking not found');
  if (req.user.role === 'technician' && String(booking.technician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. Only the assigned technician can verify collection');
  }
  if ((booking.collectionDetails?.otpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
    throw httpError(429, 'Maximum collection OTP verification attempts exceeded. Please generate a new OTP.');
  }
  if (booking.collectionDetails?.otpExpiresAt && new Date(booking.collectionDetails.otpExpiresAt).getTime() < Date.now()) {
    throw httpError(400, 'Collection OTP has expired. Please generate a new OTP.');
  }

  const hashMatch = booking.collectionDetails?.otpHash
    ? verifyHashedOTP(otp, booking.collectionDetails.otpHash)
    : false;
  const legacyMatch = !booking.collectionDetails?.otpHash && String(booking.collectionDetails?.otp) === String(otp).trim();

  if (!hashMatch && !legacyMatch) {
    booking.collectionDetails.otpAttempts = (booking.collectionDetails.otpAttempts || 0) + 1;
    await booking.save();
    throw httpError(400, 'Invalid collection OTP');
  }

  booking.collectionDetails.otpVerified = true;
  booking.collectionDetails.collectedAt = new Date();
  booking.collectionDetails.collectedBy = req.user._id;
  if (conditionNotes) booking.collectionDetails.conditionNotes = String(conditionNotes).trim();
  if (Array.isArray(photos)) booking.collectionDetails.photos = photos.slice(0, 4);
  pushHistory(booking, 'Device Collected', req.user._id, conditionNotes || 'Device collected & OTP verified', {
    images: Array.isArray(photos) ? photos.slice(0, 4) : [],
    notificationSent: true,
  });
  await booking.save();

  await createNotification({
    recipient: booking.customer,
    type: 'repair',
    title: `Device Collected (${booking.bookingNumber})`,
    message: `Your device has been collected (Receipt: ${booking.collectionDetails.receiptNumber}).`,
  });

  const populated = await populateBooking(Booking.findById(booking._id), false);
  return res.status(200).json({
    success: true,
    message: 'Device collection verified',
    data: { booking: populated, receiptNumber: booking.collectionDetails.receiptNumber },
  });
});

// POST /api/bookings/:id/estimate — Technician submits/revises diagnosis & repair quotation
const submitEstimate = asyncHandler(async (req, res) => {
  const {
    identifiedProblem = '',
    recommendedRepair = '',
    estimatedCompletionDate = '',
    serviceFee = 0,
    inspectionCharges = 0,
    partsCost,
    laborCost = 0,
    partsList = [],
    additionalCharges = [],
    taxRate = 0,
    notes = '',
  } = req.body || {};
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (req.user.role === 'technician' && String(booking.technician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. Only the assigned technician can submit an estimate');
  }

  const normalizedParts = Array.isArray(partsList)
    ? partsList.map((p) => ({
        name: String(p.name || 'Part').trim(),
        quantity: Math.max(1, Number(p.quantity || 1)),
        unitPrice: Math.max(0, Number(p.unitPrice || 0)),
      }))
    : [];
  const computedPartsCost =
    partsCost !== undefined
      ? Math.max(0, Number(partsCost))
      : normalizedParts.reduce((s, p) => s + p.quantity * p.unitPrice, 0);

  const normalizedAdditional = Array.isArray(additionalCharges)
    ? additionalCharges.map((a) => ({
        description: String(a.description || 'Additional charge').trim(),
        amount: Math.max(0, Number(a.amount || 0)),
      }))
    : [];
  const additionalTotal = normalizedAdditional.reduce((s, a) => s + a.amount, 0);

  const cleanServiceFee = Math.max(0, Number(serviceFee || 0));
  const cleanInspection = Math.max(0, Number(inspectionCharges || 0));
  const cleanLabor = Math.max(0, Number(laborCost || 0));
  const cleanTaxRate = Math.min(100, Math.max(0, Number(taxRate || 0)));

  const subtotal = cleanServiceFee + cleanInspection + computedPartsCost + cleanLabor + additionalTotal;
  const taxAmount = Math.round((subtotal * cleanTaxRate) / 100);
  const totalAmount = Math.max(0, subtotal + taxAmount);
  const wasApproved = booking.estimate?.status === 'Approved';
  const nextRevision = (booking.estimate?.revision || 0) + 1;

  booking.diagnosisDetails = {
    identifiedProblem: String(identifiedProblem).trim() || booking.diagnosisNotes || '',
    recommendedRepair: String(recommendedRepair).trim(),
    estimatedCompletionDate: String(estimatedCompletionDate).trim(),
    inspectionCharges: cleanInspection,
    additionalCharges: normalizedAdditional,
    taxRate: cleanTaxRate,
    taxAmount,
    submittedAt: new Date(),
  };
  if (identifiedProblem) booking.diagnosisNotes = String(identifiedProblem).trim();

  booking.estimate = {
    serviceFee: cleanServiceFee + cleanInspection,
    partsCost: computedPartsCost,
    laborCost: cleanLabor,
    totalAmount,
    partsList: normalizedParts,
    notes: String(notes).trim(),
    status: 'Pending', // Always resets to Pending so customer MUST re-approve any revision
    sentAt: new Date(),
    respondedAt: null,
    customerComment: '',
    revision: nextRevision,
  };

  // Mark prior pending/approved quotations as superseded
  booking.quotationHistory = (booking.quotationHistory || []).map((q) => {
    if (['Pending', 'Approved'].includes(q.status)) q.status = 'Superseded';
    return q;
  });
  booking.quotationHistory.push({
    version: nextRevision,
    identifiedProblem: booking.diagnosisDetails.identifiedProblem,
    recommendedRepair: booking.diagnosisDetails.recommendedRepair,
    partsList: normalizedParts,
    partsCost: computedPartsCost,
    laborCost: cleanLabor,
    serviceFee: cleanServiceFee,
    inspectionCharges: cleanInspection,
    additionalCharges: normalizedAdditional,
    taxRate: cleanTaxRate,
    taxAmount,
    totalAmount,
    estimatedCompletionDate: String(estimatedCompletionDate).trim(),
    notes: String(notes).trim(),
    status: 'Pending',
    sentAt: new Date(),
  });

  pushHistory(
    booking,
    'Customer Approval Pending',
    req.user._id,
    wasApproved ? `Revised estimate v${nextRevision} (₹${totalAmount}) submitted for re-approval` : `Estimate v${nextRevision} (₹${totalAmount}) sent to customer`,
    { notificationSent: true }
  );
  await booking.save();

  await createNotification({
    recipient: booking.customer,
    type: 'payment',
    title: `Repair Estimate Ready (${booking.bookingNumber})`,
    message: `Your technician submitted quotation v${nextRevision} of ₹${totalAmount}. Please review and approve to begin repair.`,
  });

  const populated = await populateBooking(Booking.findById(booking._id), true);
  return res.status(200).json({ success: true, message: 'Estimate sent for customer approval', data: { booking: populated } });
});

// POST /api/bookings/:id/estimate/respond — Customer approves or rejects estimate
const respondToEstimate = asyncHandler(async (req, res) => {
  const { decision, comment = '' } = req.body || {};
  if (!['approve', 'reject'].includes(decision)) {
    throw httpError(400, 'decision must be "approve" or "reject"');
  }

  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (String(booking.customer) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden. Only the booking customer can approve or reject the estimate');
  }
  if (booking.estimate?.status !== 'Pending') {
    throw httpError(400, 'There is no pending estimate awaiting approval');
  }

  const cfg = await getConfig();
  const latestQ = (booking.quotationHistory || []).find((q) => q.version === booking.estimate.revision);
  if (decision === 'approve') {
    booking.estimate.status = 'Approved';
    booking.estimate.respondedAt = new Date();
    booking.estimate.customerComment = String(comment).trim();
    if (latestQ) {
      latestQ.status = 'Approved';
      latestQ.respondedAt = new Date();
      latestQ.respondedBy = req.user._id;
      latestQ.customerComment = String(comment).trim();
    }
    const total = Number(booking.estimate.totalAmount || 0);
    const commPct = booking.payment?.commissionPercent ?? cfg.commissionPercent ?? DEFAULT_COMMISSION_PERCENT;
    const comm = Math.round((total * commPct) / 100);
    booking.payment.finalAmount = total;
    booking.payment.commissionPercent = commPct;
    booking.payment.platformCommission = comm;
    booking.payment.technicianEarning = Math.max(0, total - comm);
    pushHistory(booking, 'Repair Approved', req.user._id, `Customer approved estimate v${booking.estimate.revision} of ₹${total}`, { notificationSent: true });
  } else {
    booking.estimate.status = 'Rejected';
    booking.estimate.respondedAt = new Date();
    booking.estimate.customerComment = String(comment).trim();
    if (latestQ) {
      latestQ.status = 'Rejected';
      latestQ.respondedAt = new Date();
      latestQ.respondedBy = req.user._id;
      latestQ.customerComment = String(comment).trim();
    }
    booking.exceptionReason = String(comment || 'Customer rejected estimate').trim();
    pushHistory(booking, 'Customer Approval Rejected', req.user._id, booking.exceptionReason, { notificationSent: true });
  }
  await booking.save();

  if (booking.technician) {
    await createNotification({
      recipient: booking.technician,
      type: 'repair',
      title: `Estimate ${decision === 'approve' ? 'Approved' : 'Rejected'} (${booking.bookingNumber})`,
      message: decision === 'approve' ? 'Customer approved the repair estimate. You may start the repair.' : `Customer rejected the estimate. ${comment}`,
    });
  }

  const populated = await populateBooking(Booking.findById(booking._id), true);
  return res.status(200).json({ success: true, message: `Estimate ${decision}d`, data: { booking: populated } });
});

// POST /api/bookings/:id/schedule-delivery — Technician schedules delivery back to customer
const scheduleDelivery = asyncHandler(async (req, res) => {
  const { appointmentDate, timeSlot, notes = '' } = req.body || {};
  if (!appointmentDate || !timeSlot) throw httpError(400, 'appointmentDate and timeSlot are required');

  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (req.user.role === 'technician' && String(booking.technician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden');
  }

  booking.deliveryDetails.appointmentDate = String(appointmentDate);
  booking.deliveryDetails.timeSlot = String(timeSlot);
  booking.deliveryDetails.notes = String(notes).trim();
  pushHistory(booking, 'Delivery Scheduled', req.user._id, `Delivery scheduled for ${appointmentDate} (${timeSlot})`, { notificationSent: true });
  await booking.save();

  await createNotification({
    recipient: booking.customer,
    type: 'ready',
    title: `Delivery Scheduled (${booking.bookingNumber})`,
    message: `Your repaired device delivery is scheduled for ${appointmentDate} (${timeSlot}).`,
  });

  return res.status(200).json({ success: true, message: 'Delivery scheduled', data: { booking } });
});

// POST /api/bookings/:id/repair-log — Technician records structured repair work & quality check
const submitRepairWorkLog = asyncHandler(async (req, res) => {
  const {
    workPerformed = '',
    componentsInspected = [],
    componentsRepaired = [],
    componentsReplaced = [],
    partsUsed = [],
    beforePhotos = [],
    afterPhotos = [],
    qualityCheckPassed = false,
    qualityCheckNotes = '',
    markCompleted = false,
  } = req.body || {};

  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (req.user.role === 'technician' && String(booking.technician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden');
  }
  if (booking.estimate?.status !== 'Approved' && req.user.role === 'technician') {
    throw httpError(400, 'Customer must approve the repair quotation before logging repair work');
  }

  const now = new Date();
  booking.repairWorkLog = {
    workPerformed: String(workPerformed).trim(),
    componentsInspected: Array.isArray(componentsInspected) ? componentsInspected.map(String) : [],
    componentsRepaired: Array.isArray(componentsRepaired) ? componentsRepaired.map(String) : [],
    componentsReplaced: Array.isArray(componentsReplaced) ? componentsReplaced.map(String) : [],
    partsUsed: Array.isArray(partsUsed)
      ? partsUsed.map((p) => ({
          name: String(p.name || 'Part').trim(),
          description: String(p.description || '').trim(),
          quantity: Math.max(1, Number(p.quantity || 1)),
          unitPrice: Math.max(0, Number(p.unitPrice || 0)),
        }))
      : [],
    beforePhotos: Array.isArray(beforePhotos) ? beforePhotos.slice(0, 4) : [],
    afterPhotos: Array.isArray(afterPhotos) ? afterPhotos.slice(0, 4) : [],
    repairStartedAt: booking.repairWorkLog?.repairStartedAt || now,
    repairCompletedAt: markCompleted ? now : booking.repairWorkLog?.repairCompletedAt || null,
    qualityCheckPassed: Boolean(qualityCheckPassed),
    qualityCheckNotes: String(qualityCheckNotes).trim(),
    qualityCheckedAt: qualityCheckPassed ? now : null,
  };
  if (workPerformed) booking.repairNotes = String(workPerformed).trim();
  if (qualityCheckPassed) {
    booking.qualityCheckPassed = true;
    booking.qualityCheckNotes = String(qualityCheckNotes).trim();
  }

  if (markCompleted) {
    pushHistory(booking, qualityCheckPassed ? 'Quality Check' : 'Repair Completed', req.user._id, workPerformed || 'Repair work completed', {
      notificationSent: true,
    });
  }
  await booking.save();

  const populated = await populateBooking(Booking.findById(booking._id), true);
  return res.status(200).json({ success: true, message: 'Repair work log saved', data: { booking: populated } });
});

// POST /api/bookings/:id/invoice — Generate or update detailed final invoice (server-calculated totals)
const generateFinalInvoice = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id).populate('customer device technician');
  if (!booking) throw httpError(404, 'Booking not found');
  if (req.user.role === 'technician' && String(booking.technician?._id || booking.technician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden');
  }
  if (!booking.technician) {
    throw httpError(400, 'Booking must have an assigned technician before generating an invoice');
  }

  const existingInvoice = booking.invoice ? await Invoice.findById(booking.invoice) : await Invoice.findOne({ booking: booking._id });
  if (existingInvoice && (existingInvoice.locked || existingInvoice.paymentStatus === 'Paid' || booking.payment?.status === 'Paid')) {
    throw httpError(400, 'Invoice is locked after payment and cannot be modified');
  }

  const {
    partsUsed,
    labourCharges,
    inspectionCharges,
    additionalCharges,
    taxRate,
    discountAmount = 0,
  } = req.body || {};

  const workParts = booking.repairWorkLog?.partsUsed?.length
    ? booking.repairWorkLog.partsUsed
    : booking.estimate?.partsList || [];
  const finalParts = Array.isArray(partsUsed) && partsUsed.length > 0 ? partsUsed : workParts;

  const finalLabour =
    labourCharges !== undefined ? Math.max(0, Number(labourCharges)) : Number(booking.estimate?.laborCost || 0);
  const finalInspection =
    inspectionCharges !== undefined
      ? Math.max(0, Number(inspectionCharges))
      : Number(booking.diagnosisDetails?.inspectionCharges || booking.estimate?.serviceFee || 0);
  const finalAdditional =
    Array.isArray(additionalCharges) ? additionalCharges : booking.diagnosisDetails?.additionalCharges || [];
  const finalTaxRate =
    taxRate !== undefined ? Math.max(0, Number(taxRate)) : Number(booking.diagnosisDetails?.taxRate || 0);

  const invoicePayload = {
    booking: booking._id,
    bookingNumber: booking.bookingNumber,
    customer: booking.customer._id || booking.customer,
    technician: booking.technician._id || booking.technician,
    customerDetails: {
      name: booking.customer?.name || booking.serviceAddress?.contactName || '',
      email: booking.customer?.email || '',
      phone: booking.serviceAddress?.phoneNumber || booking.customer?.phone || '',
    },
    technicianDetails: {
      name: booking.technician?.name || '',
      email: booking.technician?.email || '',
      phone: booking.technician?.phone || '',
    },
    deviceDetails: {
      brand: booking.device?.brand || '',
      model: booking.device?.model || '',
      imeiMasked: booking.device?.imei ? `***${String(booking.device.imei).slice(-4)}` : '',
    },
    reportedProblem: booking.problemDescription || '',
    diagnosis: booking.diagnosisDetails?.identifiedProblem || booking.diagnosisNotes || '',
    workPerformed: booking.repairWorkLog?.workPerformed || booking.repairNotes || '',
    componentsInspected: booking.repairWorkLog?.componentsInspected || [],
    componentsRepaired: booking.repairWorkLog?.componentsRepaired || [],
    componentsReplaced: booking.repairWorkLog?.componentsReplaced || [],
    partsUsed: finalParts.map((p) => ({
      name: String(p.name || 'Part').trim(),
      description: String(p.description || '').trim(),
      quantity: Math.max(1, Number(p.quantity || 1)),
      unitPrice: Math.max(0, Number(p.unitPrice || 0)),
    })),
    labourCharges: finalLabour,
    inspectionCharges: finalInspection,
    additionalCharges: finalAdditional.map((a) => ({
      description: String(a.description || 'Service').trim(),
      amount: Math.max(0, Number(a.amount || 0)),
    })),
    taxRate: finalTaxRate,
    discountAmount: Math.max(0, Number(discountAmount || 0)),
  };

  let invoice;
  if (existingInvoice) {
    Object.assign(existingInvoice, invoicePayload);
    invoice = await existingInvoice.save();
  } else {
    invoice = await Invoice.create({
      ...invoicePayload,
      invoiceNumber: `INV-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
    });
  }

  const cfg = await getConfig();
  const commPct = booking.payment?.commissionPercent ?? cfg.commissionPercent ?? DEFAULT_COMMISSION_PERCENT;
  const serviceBase = Math.max(0, invoice.labourCharges + invoice.inspectionCharges + invoice.additionalTotal);
  const comm = Math.round((serviceBase * commPct) / 100);

  booking.invoice = invoice._id;
  booking.payment.invoiceNumber = invoice.invoiceNumber;
  booking.payment.finalAmount = invoice.totalAmount;
  booking.payment.commissionPercent = commPct;
  booking.payment.platformCommission = comm;
  booking.payment.technicianEarning = Math.max(0, invoice.partsTotal + (serviceBase - comm));

  if (!['Ready For Delivery', 'Delivery Scheduled', 'Out For Delivery', 'Delivered', 'Booking Completed', 'PAYMENT_PAID', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(booking.status)) {
    pushHistory(booking, 'Ready For Delivery', req.user._id, `Final invoice ${invoice.invoiceNumber} generated (₹${invoice.totalAmount})`, {
      notificationSent: true,
    });
  }
  await booking.save();

  await createNotification({
    recipient: booking.customer._id || booking.customer,
    type: 'payment',
    title: `Final Invoice Ready (${booking.bookingNumber})`,
    message: `Invoice ${invoice.invoiceNumber} for ₹${invoice.totalAmount} is ready. Please complete payment for delivery.`,
  });

  return res.status(200).json({ success: true, message: 'Final invoice generated', data: { invoice, booking } });
});

// GET /api/bookings/:id/invoice — Get detailed invoice
const getBookingInvoice = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (!isBookingVisibleToUser(req.user, booking)) {
    throw httpError(403, 'Forbidden');
  }
  const invoice = booking.invoice
    ? await Invoice.findById(booking.invoice)
    : await Invoice.findOne({ booking: booking._id });
  if (!invoice) throw httpError(404, 'Invoice not yet generated for this booking');
  return res.status(200).json({ success: true, data: { invoice } });
});

// POST /api/bookings/:id/generate-delivery-otp — Generate hashed time-limited delivery OTP (requires Paid payment)
const generateDeliveryOTP = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');

  const isTech = req.user.role === 'technician' && String(booking.technician) === String(req.user._id);
  if (req.user.role !== 'admin' && !isTech) {
    throw httpError(403, 'Forbidden');
  }
  if (booking.payment?.status !== 'Paid') {
    throw httpError(400, 'Payment must be verified and Paid before generating Delivery OTP');
  }

  const payload = createOtpPayload();
  booking.deliveryDetails.otp = payload.otp;
  booking.deliveryDetails.otpHash = payload.otpHash;
  booking.deliveryDetails.otpExpiresAt = payload.otpExpiresAt;
  booking.deliveryDetails.otpAttempts = 0;
  booking.deliveryDetails.otpVerified = false;
  await booking.save();

  await createNotification({
    recipient: booking.customer,
    type: 'ready',
    title: `Delivery OTP (${booking.bookingNumber})`,
    message: `Your delivery OTP is ${payload.otp}. Share it with the technician only after receiving your device.`,
  });

  const responseData = { otpExpiresAt: payload.otpExpiresAt };
  if (req.user.role === 'admin') responseData.otp = payload.otp;
  return res.status(200).json({ success: true, message: 'Delivery OTP generated', data: responseData });
});

// POST /api/bookings/:id/verify-delivery — OTP verification for final handover (requires Paid when invoice exists)
const verifyDeliveryOTP = asyncHandler(async (req, res) => {
  const { otp, notes = '' } = req.body || {};
  if (!otp) throw httpError(400, 'Delivery OTP is required');

  const booking = await Booking.findById(req.params.id).select('+deliveryDetails.otp +deliveryDetails.otpHash');
  if (!booking) throw httpError(404, 'Booking not found');
  if (req.user.role === 'technician' && String(booking.technician) !== String(req.user._id)) {
    throw httpError(403, 'Forbidden');
  }
  if (booking.invoice && booking.payment?.status !== 'Paid') {
    throw httpError(400, 'Payment must be verified and Paid before confirming delivery');
  }
  if ((booking.deliveryDetails?.otpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
    throw httpError(429, 'Maximum delivery OTP verification attempts exceeded. Please generate a new OTP.');
  }
  if (booking.deliveryDetails?.otpExpiresAt && new Date(booking.deliveryDetails.otpExpiresAt).getTime() < Date.now()) {
    throw httpError(400, 'Delivery OTP has expired. Please generate a new OTP.');
  }

  const hashMatch = booking.deliveryDetails?.otpHash
    ? verifyHashedOTP(otp, booking.deliveryDetails.otpHash)
    : false;
  const legacyMatch = !booking.deliveryDetails?.otpHash && String(booking.deliveryDetails?.otp) === String(otp).trim();

  if (!hashMatch && !legacyMatch) {
    booking.deliveryDetails.otpAttempts = (booking.deliveryDetails.otpAttempts || 0) + 1;
    await booking.save();
    throw httpError(400, 'Invalid delivery OTP');
  }

  booking.deliveryDetails.otpVerified = true;
  booking.deliveryDetails.deliveredAt = new Date();
  booking.deliveryDetails.deliveredBy = req.user._id;
  pushHistory(booking, 'Delivered', req.user._id, notes || 'Delivered & OTP verified', { notificationSent: true });
  await booking.save();

  // Credit technician wallet idempotently if invoice is paid
  if (booking.invoice && booking.payment?.status === 'Paid') {
    await creditTechnicianWalletForBooking({
      bookingId: booking._id,
      invoiceId: booking.invoice,
      bucket: 'available',
    });
    booking.payment.settlementStatus = 'Settled';
    booking.payment.settledAt = new Date();
    await booking.save();
  }

  await createNotification({
    recipient: booking.customer,
    type: 'delivered',
    title: `Device Delivered (${booking.bookingNumber})`,
    message: 'Your repaired phone has been delivered. Thank you for using FixAtDoor!',
  });

  return res.status(200).json({ success: true, message: 'Delivery verified', data: { booking } });
});

// POST /api/bookings/:id/payment — Admin records verified payment / settlement
const recordBookingPayment = asyncHandler(async (req, res) => {
  const { status, method, settlementStatus, finalAmount } = req.body || {};
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');

  if (finalAmount !== undefined) {
    const amt = Math.max(0, Number(finalAmount));
    const pct = booking.payment?.commissionPercent ?? 10;
    const comm = Math.round((amt * pct) / 100);
    booking.payment.finalAmount = amt;
    booking.payment.platformCommission = comm;
    booking.payment.technicianEarning = Math.max(0, amt - comm);
  }
  if (status && ['Pending', 'Partial', 'Paid', 'Refunded', 'Failed'].includes(status)) {
    booking.payment.status = status;
    if (status === 'Paid' && !booking.payment.paidAt) booking.payment.paidAt = new Date();
  }
  if (method && ['Unpaid', 'Cash', 'UPI', 'Card', 'Bank Transfer', 'Online'].includes(method)) {
    booking.payment.method = method;
  }
  if (settlementStatus && ['Pending', 'Settled'].includes(settlementStatus)) {
    booking.payment.settlementStatus = settlementStatus;
    if (settlementStatus === 'Settled') booking.payment.settledAt = new Date();
  }

  await booking.save();
  return res.status(200).json({ success: true, message: 'Payment updated', data: { booking } });
});

// POST /api/bookings/:id/cancel — Customer or Admin cancels before repair completes
const cancelBooking = asyncHandler(async (req, res) => {
  const { reason = 'Cancelled by user' } = req.body || {};
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');

  const isOwner = String(booking.customer) === String(req.user._id);
  if (req.user.role !== 'admin' && !isOwner) {
    throw httpError(403, 'Forbidden');
  }
  if (['Delivered', 'Booking Completed'].includes(booking.status)) {
    throw httpError(400, 'Completed or delivered bookings cannot be cancelled');
  }

  booking.exceptionReason = String(reason).trim();
  pushHistory(booking, 'Booking Cancelled', req.user._id, booking.exceptionReason, { notificationSent: true });
  await booking.save();

  return res.status(200).json({ success: true, message: 'Booking cancelled', data: { booking } });
});

// GET/POST /api/bookings/:id/messages — Secure in-app messaging
const getBookingMessages = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (!isBookingVisibleToUser(req.user, booking)) throw httpError(403, 'Forbidden');

  const messages = await Message.find({ booking: booking._id })
    .populate('sender', 'name role')
    .sort({ createdAt: 1 });
  return res.status(200).json({ success: true, data: { messages } });
});

const postBookingMessage = asyncHandler(async (req, res) => {
  const { text } = req.body || {};
  if (!text || !String(text).trim()) throw httpError(400, 'Message text is required');
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (!isBookingVisibleToUser(req.user, booking)) throw httpError(403, 'Forbidden');

  const msg = await Message.create({
    booking: booking._id,
    sender: req.user._id,
    senderRole: req.user.role,
    text: String(text).trim(),
    readBy: [req.user._id],
  });

  const recipient = req.user.role === 'customer' ? booking.technician : booking.customer;
  if (recipient) {
    await createNotification({
      recipient,
      type: 'system',
      title: `New message (${booking.bookingNumber})`,
      message: `${req.user.name}: ${String(text).trim().slice(0, 120)}`,
    });
  }

  const populated = await Message.findById(msg._id).populate('sender', 'name role');
  return res.status(201).json({ success: true, data: { message: populated } });
});

// GET /api/bookings/stats/overview — Admin / Technician / Customer marketplace analytics
const getMarketplaceStats = asyncHandler(async (req, res) => {
  const role = req.user.role;
  const filter = {};
  if (role === 'customer') filter.customer = req.user._id;
  if (role === 'technician') filter.technician = req.user._id;

  const bookings = await Booking.find(filter).select('status payment estimate technician createdAt');

  const count = (statuses) => bookings.filter((b) => statuses.includes(b.status)).length;
  const stats = {
    totalBookings: bookings.length,
    unassignedBookings: bookings.filter((b) => !b.technician && ['REQUESTED', 'Booking Requested'].includes(b.status)).length,
    activeBookings: bookings.filter((b) => !['Booking Completed', 'Booking Cancelled', 'Technician Rejected', 'Repair Not Possible'].includes(b.status)).length,
    onCollectionTrip: count(['Technician On The Way']),
    devicesCollected: count(['Device Collected']),
    atWorkspace: count(['Received At Technician Workspace', 'Diagnosis In Progress', 'Estimate Sent To Customer', 'Customer Approval Pending', 'Repair Approved', 'Repair In Progress', 'Repair Completed', 'Quality Check', 'Ready For Delivery']),
    repairsInProgress: count(['Repair In Progress']),
    pendingApprovals: count(['Customer Approval Pending', 'Estimate Sent To Customer']),
    deliveriesPending: count(['Ready For Delivery', 'Delivery Scheduled', 'Out For Delivery']),
    completedBookings: count(['Booking Completed', 'Delivered']),
    cancelledBookings: count(['Booking Cancelled']),
  };

  if (role === 'admin') {
    const [totalCustomers, totalTechnicians, verifiedTechnicians, pendingVerification] = await Promise.all([
      User.countDocuments({ role: 'customer' }),
      TechnicianProfile.countDocuments({}),
      TechnicianProfile.countDocuments({ verificationStatus: 'Verified' }),
      TechnicianProfile.countDocuments({ verificationStatus: 'Pending' }),
    ]);
    stats.totalCustomers = totalCustomers;
    stats.totalTechnicians = totalTechnicians;
    stats.verifiedTechnicians = verifiedTechnicians;
    stats.pendingVerification = pendingVerification;
    stats.totalPlatformRevenue = bookings.reduce((s, b) => s + (b.payment?.status === 'Paid' ? Number(b.payment.finalAmount || 0) : 0), 0);
    stats.totalCommission = bookings.reduce((s, b) => s + (b.payment?.status === 'Paid' ? Number(b.payment.platformCommission || 0) : 0), 0);
    stats.totalTechnicianEarnings = bookings.reduce((s, b) => s + (b.payment?.status === 'Paid' ? Number(b.payment.technicianEarning || 0) : 0), 0);
  } else if (role === 'technician') {
    stats.totalEarnings = bookings.reduce((s, b) => s + (b.payment?.status === 'Paid' ? Number(b.payment.technicianEarning || 0) : 0), 0);
    stats.pendingSettlements = bookings.reduce((s, b) => s + (b.payment?.status === 'Paid' && b.payment?.settlementStatus === 'Pending' ? Number(b.payment.technicianEarning || 0) : 0), 0);
    stats.platformCommissionTotal = bookings.reduce((s, b) => s + (b.payment?.status === 'Paid' ? Number(b.payment.platformCommission || 0) : 0), 0);
  }

  return res.status(200).json({ success: true, data: { stats, stages: BOOKING_STAGES } });
});

// GET /api/bookings/stats/analytics — Real-data Admin SaaS analytics (daily | weekly | monthly)
const getAdminAnalytics = asyncHandler(async (req, res) => {
  const range = ['daily', 'weekly', 'monthly'].includes(req.query.range) ? req.query.range : 'daily';
  const now = new Date();

  const [customers, techProfiles, bookings, wallets] = await Promise.all([
    User.find({ role: 'customer' }).select('createdAt'),
    TechnicianProfile.find({})
      .populate('user', 'name email')
      .select('user verificationStatus ratingAvg completedJobs createdAt'),
    Booking.find({}).select('status technician payment createdAt'),
    Wallet.find({}).select('technician availableBalance pendingBalance totalEarnings completedJobs'),
  ]);

  const calcGrowth = (current, previous) => {
    if (previous === 0 && current === 0) {
      return { pct: null, direction: 'flat', label: 'No prior period data' };
    }
    if (previous === 0 && current > 0) {
      return { pct: null, direction: 'up', label: `+${current} vs 0 prior` };
    }
    const pct = Math.round(((current - previous) / previous) * 1000) / 10;
    return {
      pct,
      direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat',
      label: `${pct > 0 ? '+' : ''}${pct}% vs prior period`,
    };
  };

  // 7-day rolling window vs previous 7 days for KPI cards
  const dayMs = 24 * 60 * 60 * 1000;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const curStart = new Date(startOfToday.getTime() - 6 * dayMs);
  const prevStart = new Date(startOfToday.getTime() - 13 * dayMs);

  const inCur = (d) => d && new Date(d) >= curStart;
  const inPrev = (d) => d && new Date(d) >= prevStart && new Date(d) < curStart;

  const isUnassigned = (b) => !b.technician && ['REQUESTED', 'Booking Requested'].includes(b.status);
  const workspaceStatuses = new Set([
    'Received At Technician Workspace',
    'Diagnosis In Progress',
    'DIAGNOSING',
    'Estimate Sent To Customer',
    'QUOTATION_SENT',
    'Customer Approval Pending',
    'WAITING_FOR_CUSTOMER_APPROVAL',
    'Repair Approved',
    'REPAIR_APPROVED',
    'Repair In Progress',
    'REPAIRING',
    'Repair Completed',
    'REPAIR_COMPLETED',
    'Quality Check',
    'QUALITY_CHECK',
    'Ready For Delivery',
    'FINAL_INVOICE_READY',
  ]);
  const completedStatuses = new Set(['Booking Completed', 'Delivered', 'DELIVERED']);
  const cancelledStatuses = new Set(['Booking Cancelled', 'CANCELLED', 'Technician Rejected', 'Repair Not Possible']);

  // Build 7 daily buckets for KPI sparklines
  const sparkDays = Array.from({ length: 7 }, (_, i) => {
    const start = new Date(curStart.getTime() + i * dayMs);
    const end = new Date(start.getTime() + dayMs);
    const label = start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    return { start, end, label };
  });

  const inDay = (d, b) => d && new Date(d) >= b.start && new Date(d) < b.end;
  const paidBookings = bookings.filter((b) => b.payment?.status === 'Paid');

  const kpi = {
    customers: {
      total: customers.length,
      growth: calcGrowth(
        customers.filter((c) => inCur(c.createdAt)).length,
        customers.filter((c) => inPrev(c.createdAt)).length
      ),
      series: sparkDays.map((d) => ({
        label: d.label,
        value: customers.filter((c) => new Date(c.createdAt) < d.end).length,
      })),
    },
    technicians: {
      verified: techProfiles.filter((t) => t.verificationStatus === 'Verified').length,
      pending: techProfiles.filter((t) => t.verificationStatus === 'Pending').length,
      total: techProfiles.length,
      growth: calcGrowth(
        techProfiles.filter((t) => t.verificationStatus === 'Verified' && inCur(t.createdAt)).length,
        techProfiles.filter((t) => t.verificationStatus === 'Verified' && inPrev(t.createdAt)).length
      ),
      series: sparkDays.map((d) => ({
        label: d.label,
        value: techProfiles.filter((t) => t.verificationStatus === 'Verified' && new Date(t.createdAt) < d.end).length,
      })),
    },
    unassigned: {
      current: bookings.filter(isUnassigned).length,
      growth: calcGrowth(
        bookings.filter((b) => isUnassigned(b) && inCur(b.createdAt)).length,
        bookings.filter((b) => isUnassigned(b) && inPrev(b.createdAt)).length
      ),
      series: sparkDays.map((d) => ({
        label: d.label,
        value: bookings.filter((b) => isUnassigned(b) && inDay(b.createdAt, d)).length,
      })),
    },
    workspaces: {
      active: bookings.filter((b) => workspaceStatuses.has(b.status)).length,
      completed: bookings.filter((b) => completedStatuses.has(b.status)).length,
      growth: calcGrowth(
        bookings.filter((b) => workspaceStatuses.has(b.status) && inCur(b.createdAt)).length,
        bookings.filter((b) => workspaceStatuses.has(b.status) && inPrev(b.createdAt)).length
      ),
      series: sparkDays.map((d) => ({
        label: d.label,
        value: bookings.filter((b) => workspaceStatuses.has(b.status) && inDay(b.createdAt, d)).length,
      })),
    },
    revenue: {
      total: paidBookings.reduce((s, b) => s + Number(b.payment?.finalAmount || 0), 0),
      commission: paidBookings.reduce((s, b) => s + Number(b.payment?.platformCommission || 0), 0),
      growth: calcGrowth(
        paidBookings.filter((b) => inCur(b.payment?.paidAt || b.createdAt)).reduce((s, b) => s + Number(b.payment?.finalAmount || 0), 0),
        paidBookings.filter((b) => inPrev(b.payment?.paidAt || b.createdAt)).reduce((s, b) => s + Number(b.payment?.finalAmount || 0), 0)
      ),
      series: sparkDays.map((d) => ({
        label: d.label,
        value: paidBookings
          .filter((b) => inDay(b.payment?.paidAt || b.createdAt, d))
          .reduce((s, b) => s + Number(b.payment?.finalAmount || 0), 0),
      })),
    },
    payouts: {
      total: paidBookings.reduce((s, b) => s + Number(b.payment?.technicianEarning || 0), 0),
      availableWallet: wallets.reduce((s, w) => s + Number(w.availableBalance || 0), 0),
      pendingWallet: wallets.reduce((s, w) => s + Number(w.pendingBalance || 0), 0),
      growth: calcGrowth(
        paidBookings.filter((b) => inCur(b.payment?.paidAt || b.createdAt)).reduce((s, b) => s + Number(b.payment?.technicianEarning || 0), 0),
        paidBookings.filter((b) => inPrev(b.payment?.paidAt || b.createdAt)).reduce((s, b) => s + Number(b.payment?.technicianEarning || 0), 0)
      ),
      series: sparkDays.map((d) => ({
        label: d.label,
        value: paidBookings
          .filter((b) => inDay(b.payment?.paidAt || b.createdAt, d))
          .reduce((s, b) => s + Number(b.payment?.technicianEarning || 0), 0),
      })),
    },
  };

  // Main Analytics Chart Buckets (daily = 7 days, weekly = 8 weeks, monthly = 6 months)
  const buckets = [];
  if (range === 'daily') {
    for (let i = 6; i >= 0; i--) {
      const start = new Date(startOfToday.getTime() - i * dayMs);
      const end = new Date(start.getTime() + dayMs);
      buckets.push({
        start,
        end,
        label: start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      });
    }
  } else if (range === 'weekly') {
    for (let i = 7; i >= 0; i--) {
      const end = new Date(startOfToday.getTime() - (i - 1) * 7 * dayMs);
      const start = new Date(end.getTime() - 7 * dayMs);
      buckets.push({
        start,
        end,
        label: `Wk ${start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`,
      });
    }
  } else {
    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      buckets.push({
        start,
        end,
        label: start.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
      });
    }
  }

  const revenueSeries = buckets.map((bkt) => {
    const matchingPaid = paidBookings.filter((b) => {
      const dt = new Date(b.payment?.paidAt || b.createdAt);
      return dt >= bkt.start && dt < bkt.end;
    });
    return {
      label: bkt.label,
      revenue: matchingPaid.reduce((s, b) => s + Number(b.payment?.finalAmount || 0), 0),
      commission: matchingPaid.reduce((s, b) => s + Number(b.payment?.platformCommission || 0), 0),
      technicianEarnings: matchingPaid.reduce((s, b) => s + Number(b.payment?.technicianEarning || 0), 0),
    };
  });

  const bookingSeries = buckets.map((bkt) => {
    const matching = bookings.filter((b) => {
      const dt = new Date(b.createdAt);
      return dt >= bkt.start && dt < bkt.end;
    });
    return {
      label: bkt.label,
      total: matching.length,
      completed: matching.filter((b) => completedStatuses.has(b.status)).length,
      pending: matching.filter((b) => isUnassigned(b)).length,
      assigned: matching.filter((b) => b.technician && !completedStatuses.has(b.status) && !cancelledStatuses.has(b.status)).length,
      cancelled: matching.filter((b) => cancelledStatuses.has(b.status)).length,
    };
  });

  const walletByTech = new Map(wallets.map((w) => [String(w.technician), w]));
  const technicianPerformance = techProfiles
    .filter((t) => t.user)
    .map((t) => {
      const techId = String(t.user._id || t.user);
      const techBookings = bookings.filter((b) => String(b.technician) === techId);
      const completedRepairs = techBookings.filter((b) => completedStatuses.has(b.status)).length;
      const activeRepairs = techBookings.filter((b) => !completedStatuses.has(b.status) && !cancelledStatuses.has(b.status)).length;
      const wallet = walletByTech.get(techId);
      const paidEarnings = techBookings
        .filter((b) => b.payment?.status === 'Paid')
        .reduce((s, b) => s + Number(b.payment?.technicianEarning || 0), 0);
      return {
        technicianId: techId,
        name: t.user.name || 'Technician',
        verificationStatus: t.verificationStatus,
        completedRepairs: Math.max(completedRepairs, Number(t.completedJobs || 0)),
        activeRepairs,
        totalEarnings: Math.max(Number(wallet?.totalEarnings || 0), paidEarnings),
        rating: Number(t.ratingAvg || 0),
      };
    })
    .sort((a, b) => b.totalEarnings - a.totalEarnings || b.completedRepairs - a.completedRepairs)
    .slice(0, 6);

  return res.status(200).json({
    success: true,
    data: {
      range,
      hasData: bookings.length > 0 || customers.length > 0,
      kpi,
      revenueSeries,
      bookingSeries,
      technicianPerformance,
    },
  });
});

module.exports = {
  createBooking,
  getBookings,
  getBookingById,
  acceptBooking,
  rejectBooking,
  acknowledgeAssignment,
  assignBookingAdmin,
  updateBookingStatus,
  generateCollectionOTP,
  verifyCollectionOTP,
  submitEstimate,
  respondToEstimate,
  submitRepairWorkLog,
  generateFinalInvoice,
  getBookingInvoice,
  scheduleDelivery,
  generateDeliveryOTP,
  verifyDeliveryOTP,
  recordBookingPayment,
  cancelBooking,
  getBookingMessages,
  postBookingMessage,
  getMarketplaceStats,
  getAdminAnalytics,
};
