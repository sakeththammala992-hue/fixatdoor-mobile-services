// FixAtDoor — Nearby Technician Matching & Haversine Distance Utility
const TechnicianProfile = require('../../database/models/TechnicianProfile');
const Booking = require('../../database/models/Booking');

const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Returns distance in km (1 decimal) or null when either coordinate is missing. */
function haversineKm(lat1, lng1, lat2, lng2) {
  if (
    lat1 === null || lat1 === undefined ||
    lng1 === null || lng1 === undefined ||
    lat2 === null || lat2 === undefined ||
    lng2 === null || lng2 === undefined
  ) {
    return null;
  }
  const nLat1 = Number(lat1);
  const nLng1 = Number(lng1);
  const nLat2 = Number(lat2);
  const nLng2 = Number(lng2);
  if ([nLat1, nLng1, nLat2, nLng2].some((v) => Number.isNaN(v))) return null;

  const dLat = toRad(nLat2 - nLat1);
  const dLng = toRad(nLng2 - nLng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(nLat1)) * Math.cos(toRad(nLat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 10) / 10;
}

/**
 * Finds all verified, active, available technicians eligible for a booking,
 * sorted by:
 *   1. Distance (when coordinates are present)
 *   2. Skill + supported brand match
 *   3. Lower active workload
 *   4. Higher rating
 */
async function findEligibleNearbyTechnicians(booking, deviceDoc, { excludeTechIds = [] } = {}) {
  const excluded = new Set(excludeTechIds.filter(Boolean).map(String));

  let profiles = await TechnicianProfile.find({
    verificationStatus: 'Verified',
    isAvailable: true,
  }).populate('user', 'name email isActive role');

  profiles = profiles.filter(
    (p) => p.user && p.user.role === 'technician' && p.user.isActive !== false && !excluded.has(String(p.user._id))
  );

  if (!profiles.length) return [];

  // Exclude technicians who already have a booking in the exact same appointmentDate + timeSlot
  const busyBookings = await Booking.find({
    _id: { $ne: booking._id },
    appointmentDate: booking.appointmentDate,
    timeSlot: booking.timeSlot,
    status: {
      $nin: ['Booking Completed', 'Booking Cancelled', 'Technician Rejected', 'Repair Not Possible', 'No Technician Available'],
    },
    technician: { $ne: null },
  }).select('technician');

  const busySet = new Set(busyBookings.map((b) => String(b.technician)));
  profiles = profiles.filter((p) => !busySet.has(String(p.user._id)));

  if (!profiles.length) return [];

  // Active workload counts for all remaining candidates
  const activeWorkloadRows = await Booking.aggregate([
    {
      $match: {
        technician: { $in: profiles.map((p) => p.user._id) },
        status: {
          $nin: ['Booking Completed', 'Booking Cancelled', 'Technician Rejected', 'Repair Not Possible', 'Delivered'],
        },
      },
    },
    { $group: { _id: '$technician', count: { $sum: 1 } } },
  ]);
  const workloadMap = new Map(activeWorkloadRows.map((r) => [String(r._id), r.count]));

  const custLat = booking.serviceAddress?.lat;
  const custLng = booking.serviceAddress?.lng;
  const custCity = String(booking.serviceAddress?.city || '').trim().toLowerCase();
  const custPin = String(booking.serviceAddress?.pincode || '').trim();
  const brand = String(deviceDoc?.brand || '').trim().toLowerCase();
  const specialty = String(booking.serviceCategory || '').trim().toLowerCase();

  const candidates = [];

  for (const p of profiles) {
    const techLat = p.serviceLocation?.lat ?? p.currentLocation?.lat ?? null;
    const techLng = p.serviceLocation?.lng ?? p.currentLocation?.lng ?? null;
    const radiusKm = Number(p.serviceRadiusKm || 15);
    const distanceKm = haversineKm(custLat, custLng, techLat, techLng);

    const techCity = String(p.city || p.workspaceAddress?.city || '').trim().toLowerCase();
    const bArea = String(booking.serviceAddress?.area || '').trim().toLowerCase();
    const cityMatch = Boolean(techCity && custCity && techCity === custCity);
    const areaMatch = Boolean(
      (custCity && (p.serviceAreas || []).some((a) => a.toLowerCase().includes(custCity))) ||
      (bArea && (p.serviceAreas || []).some((a) => a.toLowerCase().includes(bArea)))
    );
    const pinMatch = Boolean(custPin && (p.pincodesCovered || []).includes(custPin));

    // Eligible if within coverage radius OR matching city / service area / pincode
    if (distanceKm !== null) {
      if (distanceKm > radiusKm && !cityMatch && !areaMatch && !pinMatch) continue;
    } else if (custCity && techCity) {
      if (!cityMatch && !areaMatch && !pinMatch) continue;
    }

    const activeWorkload = workloadMap.get(String(p.user._id)) || 0;
    const skillMatch = (p.specialties || []).some((s) => s.toLowerCase().includes(specialty) || specialty.includes(s.toLowerCase()));
    const brandMatch = (p.supportedBrands || []).some((b) => b.toLowerCase() === brand);

    candidates.push({
      profile: p,
      distanceKm,
      activeWorkload,
      skillMatch,
      brandMatch,
      rating: Number(p.ratingAvg || 0),
    });
  }

  candidates.sort((a, b) => {
    // 1. Closer distance first (nulls after numeric distances)
    if (a.distanceKm !== null && b.distanceKm !== null && a.distanceKm !== b.distanceKm) {
      return a.distanceKm - b.distanceKm;
    }
    if (a.distanceKm !== null && b.distanceKm === null) return -1;
    if (a.distanceKm === null && b.distanceKm !== null) return 1;

    // 2. Skill & brand match
    const aMatch = (a.skillMatch ? 2 : 0) + (a.brandMatch ? 1 : 0);
    const bMatch = (b.skillMatch ? 2 : 0) + (b.brandMatch ? 1 : 0);
    if (bMatch !== aMatch) return bMatch - aMatch;

    // 3. Lower workload
    if (a.activeWorkload !== b.activeWorkload) return a.activeWorkload - b.activeWorkload;

    // 4. Higher rating
    return b.rating - a.rating;
  });

  return candidates;
}

module.exports = { haversineKm, findEligibleNearbyTechnicians };
